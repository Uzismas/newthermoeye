export const aiBackendUrl = () => (process.env.THERMOEYE_LOCAL_INFERENCE_URL?.trim() || "http://127.0.0.1:8000").replace(/\/$/, "");

// A sleeping free Render instance answers 429 (wake-up limit) or 502/503/504 (still booting) before it can serve.
const WAKING = new Set([429, 502, 503, 504]);

/** Fetch from the AI backend and keep trying while it wakes up, within one time budget. A refused connection throws at once. */
export async function fetchAiBackend(path: string, init: RequestInit, budgetMs: number, retryMs = 4000): Promise<Response> {
  const deadline = Date.now() + budgetMs;
  for (;;) {
    const response = await fetch(`${aiBackendUrl()}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
    if (!WAKING.has(response.status) || Date.now() + retryMs >= deadline) return response;
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, retryMs));
  }
}
