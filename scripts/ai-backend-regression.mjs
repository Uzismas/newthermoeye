// The AI backend may be asleep (429, 502, 503) for up to a minute; the web app must wait for it instead of failing.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fetchAiBackend } from "../features/clinical-console/server/ai-backend.ts";

const replies = [];
let calls = 0;
const server = createServer((request, response) => { request.resume(); calls += 1; const status = replies.length > 1 ? replies.shift() : replies[0]; if (status !== "hang") response.writeHead(status).end("{}"); });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.THERMOEYE_LOCAL_INFERENCE_URL = `http://127.0.0.1:${server.address().port}/`;
const run = async (statuses, budgetMs) => { replies.splice(0, replies.length, ...statuses); calls = 0; return (await fetchAiBackend("/readiness", {}, budgetMs, 10)).status; };

assert.equal(await run([429, 503, 502, 200], 5000), 200, "keeps trying while the backend wakes up");
assert.equal(calls, 4);
assert.equal(await run([422], 5000), 422, "a real answer is returned at once");
assert.equal(calls, 1);
const started = Date.now();
assert.equal(await run([429], 200), 429, "gives up inside the time budget");
assert.ok(Date.now() - started < 1000);
assert.equal(await run([429, "hang"], 300), 429, "when time runs out during a retry, the last answer is kept");
const body = new FormData();
body.append("image", new Blob(["scan"]), "a.png");
replies.splice(0, replies.length, 503, 200);
assert.equal((await fetchAiBackend("/octa/analyze", { method: "POST", body }, 5000, 10)).status, 200, "an upload can be sent again");
await new Promise((resolve) => server.close(resolve));
await assert.rejects(fetchAiBackend("/readiness", {}, 5000, 10), "a refused connection fails at once instead of waiting");
console.log("AI backend wake-up regression passed.");
