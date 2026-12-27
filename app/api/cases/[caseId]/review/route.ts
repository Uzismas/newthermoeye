import { NextResponse } from "next/server";
import {
  addAudit,
  apiError,
  getConsoleState,
  isSafeCaseId,
  noStoreHeaders,
  requireConsoleSession,
  validateReviewInput,
} from "@/features/clinical-console/server/store";
import { canReleaseResearchReport, defaultCaseReview } from "@/features/clinical-console/case-state";

export const dynamic = "force-dynamic";

type CaseRouteContext = {
  params: Promise<{
    caseId: string;
  }>;
};

export async function GET(request: Request, context: CaseRouteContext) {
  const sessionError = requireConsoleSession(request);
  if (sessionError) return sessionError;

  const { caseId } = await context.params;
  if (!isSafeCaseId(caseId)) {
    return apiError("BAD_REQUEST", "Case id is invalid.", 400);
  }

  const state = await getConsoleState();
  const caseRecord = state.cases.find((item) => item.id === caseId);

  if (!caseRecord) {
    return apiError("NOT_FOUND", "Case was not found.", 404);
  }

  return NextResponse.json({
    review: state.reviews[caseId] ?? defaultCaseReview(caseRecord, state.sessionUser.name),
  }, { headers: noStoreHeaders() });
}

export async function POST(request: Request, context: CaseRouteContext) {
  const sessionError = requireConsoleSession(request);
  if (sessionError) return sessionError;

  const { caseId } = await context.params;
  if (!isSafeCaseId(caseId)) {
    return apiError("BAD_REQUEST", "Case id is invalid.", 400);
  }

  const state = await getConsoleState();
  const caseRecord = state.cases.find((item) => item.id === caseId);

  if (!caseRecord) {
    return apiError("NOT_FOUND", "Case was not found.", 404);
  }

  const result = validateReviewInput(await request.json().catch(() => null));

  if (!result.ok) {
    return apiError("BAD_REQUEST", result.message, 400);
  }

  if (!canReleaseResearchReport(caseRecord) && result.review.decision === "Approved for release") {
    return apiError("FORBIDDEN", "Blocked or unavailable analysis cannot be approved for research report release.", 403);
  }

  state.reviews[caseId] = result.review;
  await addAudit(state, `${result.review.decision} for ${caseId} by ${result.review.reviewer}`, caseId);

  return NextResponse.json({
    review: result.review,
    auditEvents: state.auditEvents,
  }, { headers: noStoreHeaders() });
}
