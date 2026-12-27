import { NextRequest, NextResponse } from "next/server";
import { fetchAiBackend } from "@/features/clinical-console/server/ai-backend";
import { noStoreHeaders, requireConsoleSession } from "@/features/clinical-console/server/store";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Wakes the AI backend and reports whether its model is loaded. The console calls this as soon as it opens. */
export async function GET(req: NextRequest) {
  const sessionError = requireConsoleSession(req);
  if (sessionError) return sessionError;
  let ready = false;
  try { ready = (await fetchAiBackend("/readiness", {}, 50_000)).ok; } catch { /* unreachable: reported as not ready */ }
  return NextResponse.json({ ready }, { headers: noStoreHeaders() });
}
