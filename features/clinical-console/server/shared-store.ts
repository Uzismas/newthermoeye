import { isDurableStorageConfigured, PersistenceError } from "./persistence";

type Command = [name: string, ...args: (string | number)[]];

/** Vercel runs several instances, so cases live in one Redis there; approved local demo storage wins when set. */
export function isSharedStoreConfigured() {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) && !isDurableStorageConfigured();
}

/** Runs the commands as one transaction (Upstash Redis REST API). Throws unless every command succeeded. */
export async function runSharedStore(...commands: Command[]) {
  const response = await fetch(`${process.env.KV_REST_API_URL}/multi-exec`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  const replies = await response?.json().catch(() => null) as { result?: unknown; error?: string }[] | null | undefined;
  if (!response?.ok || !Array.isArray(replies) || replies.length !== commands.length || replies.some((reply) => reply.error)) {
    throw new PersistenceError("STORAGE_WRITE_FAILED", `Shared case storage did not confirm the request (HTTP ${response?.status ?? "none"}). Try again.`);
  }
  return replies.map((reply) => reply.result);
}
