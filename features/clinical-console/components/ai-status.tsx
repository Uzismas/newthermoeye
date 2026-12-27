"use client";

import { useEffect, useState } from "react";

export type AiStatus = "waking" | "ready" | "offline";
const LABEL: Record<AiStatus, string> = { waking: "Waking up the AI, up to 1 minute", ready: "AI ready", offline: "AI not reachable, retrying" };

/** Wakes the AI server when the console opens and keeps it awake while the tab is visible (it sleeps after 15 idle minutes). */
export function useAiStatus(enabled: boolean): AiStatus {
  const [status, setStatus] = useState<AiStatus>("waking");
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let timer = 0;
    const check = async () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const ready = await fetch("/api/ai-status", { cache: "no-store" }).then(async (r) => r.ok && (await r.json()).ready === true).catch(() => false);
      if (!current) return;
      setStatus(ready ? "ready" : "offline");
      window.clearTimeout(timer);
      timer = window.setTimeout(check, ready ? 10 * 60_000 : 30_000);
    };
    void check();
    document.addEventListener("visibilitychange", check);
    return () => { current = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", check); };
  }, [enabled]);
  return status;
}

export function AiStatusPill({ status }: { status: AiStatus }) {
  return <span className="ai-pill" data-status={status} role="status"><i aria-hidden="true" />{LABEL[status]}</span>;
}
