import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { normalizeCaseRecord } from "../clinical-analysis";
import { canReleaseResearchReport, metadataOnlyCase } from "../case-state";
import { cases, initialAuditEvents } from "../mock-data";
import type { AuditEvent, CaseActionState, CaseRecord, ReviewDecision, ReviewRecord, SessionUser } from "../types";
import {
  getDurableSnapshot,
  loadDurableState,
  persistApprovedCase,
  persistState,
  restoreBackup,
  type PersistedSnapshot,
  removeApprovedCase,
} from "./persistence";
import { isSharedStoreConfigured, runSharedStore } from "./shared-store";

export type ConsoleState = {
  auditEvents: AuditEvent[];
  cases: CaseRecord[];
  reviews: Record<string, ReviewRecord>;
  actionStates: Record<string, CaseActionState>;
  sessionUser: SessionUser;
  schemaVersion: string;
  durableCaseIds: string[];
};

type ApiErrorCode = "BAD_REQUEST" | "CONFLICT" | "FORBIDDEN" | "NOT_FOUND" | "UNAUTHORIZED";

export const sessionCookieName = "thermoeye_mock_session";
// shortcut: production without THERMOEYE_SESSION_TOKEN derives a stable token from the demo credentials
// (stable so separate serverless route bundles agree); set the env var to a random secret for a real deployment.
export const sessionCookieValue =
  process.env.THERMOEYE_SESSION_TOKEN ??
  (process.env.NODE_ENV === "production"
    ? createHash("sha256")
        .update(`thermoeye-session:${process.env.THERMOEYE_DEMO_EMAIL ?? ""}:${process.env.THERMOEYE_DEMO_PASSWORD ?? "pilot-access"}`)
        .digest("hex")
    : "pilot-doctor");

export const sessionUser: SessionUser = {
  name: "Dr. Kritsadapa S.",
  role: "Doctor",
  hospital: "Sirindhorn Memory Clinic",
};

const globalStore = globalThis as typeof globalThis & {
  thermoeyeConsoleState?: ConsoleState;
};

const schemaVersion = "octa-analysis-v3-local-private";

// Three hashes keyed by case id, and one audit list, newest first.
const shared = { cases: "thermoeye:cases", reviews: "thermoeye:reviews", actions: "thermoeye:actions", audit: "thermoeye:audit" };

export async function getConsoleState(): Promise<ConsoleState> {
  if (!isSharedStoreConfigured()) return getLocalState();
  // shortcut: every request loads every case (about 5 KB each), split into one read per case beyond roughly 1,000 cases.
  const [savedCases, reviews, actionStates, auditEvents] = await runSharedStore(
    ["HGETALL", shared.cases], ["HGETALL", shared.reviews], ["HGETALL", shared.actions], ["LRANGE", shared.audit, 0, 199],
  );
  // null marks a deleted synthetic fixture.
  const saved = parseHash<CaseRecord | null>(savedCases);
  const analyzedAt = (item: CaseRecord) => item.analysisMetrics?.visionResult?.timestamp ?? "";
  return {
    auditEvents: (auditEvents as string[]).map((event) => JSON.parse(event) as AuditEvent),
    cases: [
      ...Object.values(saved).filter((item) => item !== null).map(normalizeCaseRecord).sort((a, b) => analyzedAt(b).localeCompare(analyzedAt(a))),
      ...cases.filter((item) => !(item.id in saved)).map(metadataOnlyCase),
    ],
    reviews: parseHash<ReviewRecord>(reviews),
    actionStates: parseHash<CaseActionState>(actionStates),
    sessionUser,
    schemaVersion,
    durableCaseIds: [],
  };
}

/** HGETALL arrives as [field, value, field, value, ...]. */
function parseHash<T>(reply: unknown): Record<string, T> {
  const flat = reply as string[];
  return Object.fromEntries(flat.flatMap((field, i) => i % 2 ? [] : [[field, JSON.parse(flat[i + 1]) as T]]));
}

function getLocalState(): ConsoleState {
  globalStore.thermoeyeConsoleState ??= {
    auditEvents: [...initialAuditEvents],
    cases: cases.map(metadataOnlyCase),
    reviews: {},
    actionStates: {},
    sessionUser,
    schemaVersion,
    durableCaseIds: [],
  };

  if (globalStore.thermoeyeConsoleState.durableCaseIds.length === 0 && globalStore.thermoeyeConsoleState.schemaVersion === schemaVersion) {
    const restored = loadDurableState();
    const restoredIds = new Set(restored.durableCaseIds);
    globalStore.thermoeyeConsoleState.cases = [
      ...restored.cases,
      ...globalStore.thermoeyeConsoleState.cases.filter((item) => !restoredIds.has(item.id)),
    ];
    globalStore.thermoeyeConsoleState.reviews = { ...globalStore.thermoeyeConsoleState.reviews, ...restored.reviews };
    globalStore.thermoeyeConsoleState.actionStates = { ...globalStore.thermoeyeConsoleState.actionStates, ...restored.actionStates };
    globalStore.thermoeyeConsoleState.auditEvents = [...restored.auditEvents, ...globalStore.thermoeyeConsoleState.auditEvents];
    globalStore.thermoeyeConsoleState.durableCaseIds = restored.durableCaseIds;
  }

  migrateConsoleState(globalStore.thermoeyeConsoleState);
  return globalStore.thermoeyeConsoleState;
}

/** Logs the event and, given a caseId, saves that case's review and action state, or its deletion, with it. */
export async function addAudit(state: ConsoleState, message: string, caseId?: string): Promise<AuditEvent> {
  const event = {
    // Bangkok, because the server clock is UTC and would log the wrong day before 07:00.
    time: new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }),
    message,
  };

  state.auditEvents = [event, ...state.auditEvents];
  if (!isSharedStoreConfigured()) {
    persistCurrentState();
    return event;
  }

  const commands: Parameters<typeof runSharedStore> = [["LPUSH", shared.audit, JSON.stringify(event)]];
  if (caseId) {
    for (const [key, value] of [[shared.reviews, state.reviews[caseId]], [shared.actions, state.actionStates[caseId]]] as const) {
      commands.push(value ? ["HSET", key, caseId, JSON.stringify(value)] : ["HDEL", key, caseId]);
    }
    if (!state.cases.some((item) => item.id === caseId)) {
      commands.push(cases.some((item) => item.id === caseId) ? ["HSET", shared.cases, caseId, "null"] : ["HDEL", shared.cases, caseId]);
    }
  }
  await runSharedStore(...commands);
  return event;
}

export async function insertCase(state: ConsoleState, caseRecord: CaseRecord, options?: { approvedDemo?: { source: Buffer; sourceMime: string; mask?: Buffer; maskMime?: string } }): Promise<CaseRecord | null> {
  if (state.cases.some((item) => item.id === caseRecord.id)) return null;
  const normalizedCase = metadataOnlyCase(caseRecord);
  if (options?.approvedDemo) {
    const snapshot = loadDurableSnapshot();
    const record = persistApprovedCase({
      caseRecord: normalizedCase,
      source: options.approvedDemo.source,
      sourceMime: options.approvedDemo.sourceMime,
      mask: options.approvedDemo.mask,
      maskMime: options.approvedDemo.maskMime,
      auditEvents: state.auditEvents,
      existing: snapshot,
    });
    state.durableCaseIds = [...new Set([...state.durableCaseIds, normalizedCase.id])];
    state.cases = [normalizedCase, ...state.cases];
    void record;
    return normalizedCase;
  }
  if (isSharedStoreConfigured()) {
    // HSETNX: another instance may have saved this id since the state was read.
    const [added] = await runSharedStore(["HSETNX", shared.cases, normalizedCase.id, JSON.stringify(normalizedCase)]);
    if (added !== 1) return null;
  }
  state.cases = [normalizedCase, ...state.cases];
  return normalizedCase;
}

export function persistCurrentState() {
  const state = getLocalState();
  persistState({ cases: state.cases, reviews: state.reviews, actionStates: state.actionStates, durableCaseIds: state.durableCaseIds, auditEvents: state.auditEvents });
}

export function resetApprovedCase(caseId: string) {
  const state = getLocalState();
  const removed = removeApprovedCase(caseId, state.auditEvents);
  if (!removed) return false;
  state.cases = state.cases.filter((item) => item.id !== caseId);
  delete state.reviews[caseId];
  delete state.actionStates[caseId];
  state.durableCaseIds = state.durableCaseIds.filter((item) => item !== caseId);
  return true;
}

export function restoreApprovedBackup() {
  const restored = restoreBackup();
  const state = getLocalState();
  const restoredIds = new Set(restored.durableCaseIds);
  state.cases = [...restored.cases, ...state.cases.filter((item) => !restoredIds.has(item.id))];
  state.reviews = { ...state.reviews, ...restored.reviews };
  state.actionStates = { ...state.actionStates, ...restored.actionStates };
  state.durableCaseIds = [...new Set([...state.durableCaseIds, ...restored.durableCaseIds])];
  state.auditEvents = restored.auditEvents;
  return restored;
}

export function loadDurableSnapshot(): PersistedSnapshot | null {
  return getDurableSnapshot();
}

export function validateReviewInput(input: unknown): { ok: true; review: ReviewRecord } | { ok: false; message: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, message: "Review payload is required." };
  }

  const record = input as Record<string, unknown>;
  const decision = record.decision;
  const followUpWindow = record.followUpWindow;
  const note = record.note;

  if (!isReviewDecision(decision)) {
    return { ok: false, message: "Review decision is invalid." };
  }

  if (!isFollowUpWindow(followUpWindow)) {
    return { ok: false, message: "Follow-up window is invalid." };
  }

  if (typeof note !== "string" || note.trim().length < 8 || note.length > 600) {
    return { ok: false, message: "Clinical note must be 8-600 characters." };
  }

  return {
    ok: true,
    review: {
      decision,
      followUpWindow,
      note: note.trim(),
      reviewer: sessionUser.name,
      // Keep persisted review metadata ASCII-stable so the bundled PDF writer
      // cannot silently corrupt locale-specific (for example Thai) month names.
      updatedAt: new Date().toISOString(),
    },
  };
}

export function apiError(code: ApiErrorCode, message: string, status = 400) {
  return NextResponse.json({ code, message }, { status, headers: noStoreHeaders() });
}

export function noStoreHeaders(init?: HeadersInit) {
  return {
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    ...init,
  };
}

export function requireConsoleSession(request: Request) {
  const cookies = request.headers.get("cookie") ?? "";
  const hasValidSession = cookies
    .split(";")
    .map((cookie) => cookie.trim())
    .includes(`${sessionCookieName}=${sessionCookieValue}`);

  return hasValidSession
    ? null
    : apiError("UNAUTHORIZED", "Clinical console session is not active.", 401);
}

export function isSafeCaseId(value: string) {
  return /^[A-Z0-9-]{4,64}$/.test(value);
}

function isReviewDecision(value: unknown): value is ReviewDecision {
  return (
    value === "Pending review" ||
    value === "Approved for release" ||
    value === "Follow-up required" ||
    value === "Rescan requested"
  );
}

function isFollowUpWindow(value: unknown): value is ReviewRecord["followUpWindow"] {
  return value === "Routine" || value === "30 days" || value === "90 days" || value === "Rescan first";
}

function migrateConsoleState(state: ConsoleState) {
  if (state.schemaVersion === schemaVersion) {
    state.actionStates ??= {};
    return;
  }

  const normalizedCases = state.cases.map(metadataOnlyCase);
  const existingIds = new Set(normalizedCases.map((caseRecord) => caseRecord.id));

  state.cases = [
    ...normalizedCases,
    ...cases.filter((caseRecord) => !existingIds.has(caseRecord.id)).map(normalizeCaseRecord),
  ];
  state.reviews ??= {};
  state.actionStates ??= {};
  // Preserve unrelated reviews and actions; revoke only unsafe legacy release approval.
  for (const caseRecord of state.cases) {
    const review = state.reviews[caseRecord.id];
    if (review?.decision === "Approved for release" && !canReleaseResearchReport(caseRecord)) {
      state.reviews[caseRecord.id] = { ...review, decision: "Pending review", updatedAt: "Approval revoked during analysis contract migration" };
    }
  }
  state.schemaVersion = schemaVersion;
}
