import { NextResponse } from "next/server";
import { decoratePrivateCase } from "@/features/clinical-console/server/persistence";
import { getConsoleState, noStoreHeaders, requireConsoleSession } from "@/features/clinical-console/server/store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sessionError = requireConsoleSession(request);
  if (sessionError) return sessionError;

  const state = await getConsoleState();

  return NextResponse.json({
    auditEvents: state.auditEvents,
    cases: state.cases.map(decoratePrivateCase),
    reviews: state.reviews,
    actionStates: state.actionStates,
  }, { headers: noStoreHeaders() });
}
