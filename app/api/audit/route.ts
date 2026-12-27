import { NextResponse } from "next/server";
import { addAudit, apiError, getConsoleState, noStoreHeaders, requireConsoleSession } from "@/features/clinical-console/server/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sessionError = requireConsoleSession(request);
  if (sessionError) return sessionError;

  const body = (await request.json().catch(() => null)) as { message?: unknown } | null;

  const state = await getConsoleState();
  // The one event the browser reports itself; the server logs everything else, so nobody can write their own entries.
  const message = state.cases.map((item) => `Report preview opened for ${item.id}`).find((allowed) => allowed === body?.message);
  if (!message) return apiError("BAD_REQUEST", "Audit message is invalid.", 400);

  const event = await addAudit(state, message);

  return NextResponse.json({ event, auditEvents: state.auditEvents }, { headers: noStoreHeaders() });
}
