// Two web servers, one shared store, as on Vercel: a case saved on one must exist on the other.
// The store is a small stand-in for the Upstash Redis REST API (POST /multi-exec).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { startInferenceFixture, fixturePng, caseFromFixtureAnalysis } from "./integration-fixture.mjs";

const hashes = {}, lists = {};
const run = {
  HGETALL: (key) => Object.entries(hashes[key] ?? {}).flat(),
  HSET: (key, field, value) => { (hashes[key] ??= {})[field] = value; return 1; },
  HSETNX: (key, field, value) => (hashes[key] ??= {})[field] !== undefined ? 0 : (hashes[key][field] = value, 1),
  HDEL: (key, field) => { const had = hashes[key]?.[field] !== undefined; delete hashes[key]?.[field]; return had ? 1 : 0; },
  LPUSH: (key, value) => (lists[key] ??= []).unshift(value),
  LRANGE: (key, from, to) => (lists[key] ?? []).slice(from, Number(to) + 1),
};
let broken = ""; // "http": the service is down; "command": HTTP 200, but Redis refused every command
const store = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  if (broken === "http" || request.url !== "/multi-exec" || request.headers.authorization !== "Bearer test-token") return response.writeHead(broken ? 500 : 401).end("{}");
  if (broken) return response.end(JSON.stringify(JSON.parse(body).map(() => ({ error: "ERR refused" }))));
  response.end(JSON.stringify(JSON.parse(body).map(([name, ...args]) => ({ result: run[name](...args) }))));
});
await new Promise((resolve) => store.listen(0, "127.0.0.1", resolve));

const fixture = await startInferenceFixture();
const env = { ...fixture.env, KV_REST_API_URL: `http://127.0.0.1:${store.address().port}`, KV_REST_API_TOKEN: "test-token", THERMOEYE_ANALYSIS_SIGNING_KEY: "shared-store-test-key", THERMOEYE_DEMO_STORAGE_DIR: "" };
const ports = [3031, 3032];
const servers = ports.map((port) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], { stdio: "ignore", env }));
let cookie = "";
const call = (server, path, body, method = body ? "POST" : "GET") => fetch(`http://127.0.0.1:${ports[server]}${path}`, {
  method, headers: { cookie, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) }, body: body instanceof FormData ? body : body && JSON.stringify(body),
});
const A = 0, B = 1;

try {
  for (const server of [A, B]) for (let i = 0; ; i++) {
    if (await call(server, "/login").then((r) => r.ok).catch(() => false)) break;
    assert.ok(i < 100, "server did not start");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const login = await call(A, "/api/session", { email: "doctor@thermoeye.demo", password: "pilot-access" });
  cookie = login.headers.get("set-cookie").split(";")[0];

  const save = async (server, id) => {
    const form = new FormData();
    form.append("image", new Blob([fixturePng], { type: "image/png" }), "first-octa.png");
    const { analysis, analysisReceipt } = await (await call(server, "/api/analyze", form)).json();
    return call(server, "/api/uploads/queue", { caseRecord: caseFromFixtureAnalysis(id, { ...analysis, receiptForTest: analysisReceipt }) });
  };
  const saved = await save(A, "TE-SHARED-1");
  assert.equal(saved.status, 201);
  assert.equal((await call(B, "/api/cases/TE-SHARED-1/report/preview")).status, 200, "a case saved on A is found on B");
  assert.equal((await save(B, "TE-SHARED-1")).status, 409, "B cannot overwrite a case saved on A");
  assert.equal((await saved.json()).storage.durable, true, "the save says it will last");
  const race = await Promise.all([save(A, "TE-SHARED-RACE"), save(B, "TE-SHARED-RACE")]);
  assert.deepEqual(race.map((response) => response.status).sort(), [201, 409], "one id saved on both at once is stored once");
  assert.equal((await call(A, "/api/cases/TE-SHARED-RACE/actions", { action: "delete_scan" })).status, 200);
  assert.equal((await save(B, "TE-SHARED-2")).status, 201);

  const review = { decision: "Approved for release", followUpWindow: "Routine", note: "Reviewed on the second server." };
  assert.equal((await call(B, "/api/cases/TE-SHARED-1/review", review)).status, 200);
  const pdf = await call(A, "/api/cases/TE-SHARED-1/report/download", {});
  assert.equal(pdf.status, 200, "an approval given on B releases the PDF on A");
  assert.equal((await call(A, "/api/cases/TE-SHARED-2/actions", { action: "second_review" })).status, 200);

  const state = await (await call(B, "/api/console-state")).json();
  assert.deepEqual(state.cases.slice(0, 2).map((item) => item.id), ["TE-SHARED-2", "TE-SHARED-1"], "newest first");
  assert.equal(state.reviews["TE-SHARED-1"].decision, "Approved for release");
  assert.equal(state.actionStates["TE-SHARED-2"].secondReviewRequested, true);
  assert.ok(state.auditEvents[0].message.includes("Second review requested for TE-SHARED-2"), "one audit log for both servers");
  assert.ok(state.auditEvents.some((event) => event.message.includes("Research PDF downloaded for TE-SHARED-1")));

  const synthetic = state.cases.at(-1).id;
  for (const id of ["TE-SHARED-1", synthetic]) {
    assert.equal((await call(A, `/api/cases/${id}/actions`, { action: "delete_scan" })).status, 200);
    assert.equal((await call(B, `/api/cases/${id}/report/preview`)).status, 404, `${id} deleted on A is gone on B`);
  }
  assert.ok(!JSON.stringify(hashes).includes("Reviewed on the second server."), "deleting a case deletes its review");
  assert.equal((await save(B, "TE-SHARED-1")).status, 201, "a deleted id can be used again");

  const events = (await (await call(A, "/api/console-state")).json()).auditEvents.length;
  await fetch(`http://127.0.0.1:${ports[A]}/api/session`, { method: "DELETE" });
  assert.equal((await (await call(A, "/api/console-state")).json()).auditEvents.length, events, "signing out without a session writes nothing");

  for (broken of ["http", "command"]) {
    const failed = await save(A, "TE-SHARED-3");
    assert.equal(failed.status, 503, `${broken}: a save that did not reach the store is never reported as saved`);
    assert.match((await failed.json()).message, /storage/i);
    assert.equal((await call(A, "/api/session", { email: "doctor@thermoeye.demo", password: "pilot-access" })).status, 200, `${broken}: a store outage must not lock people out`);
    const signOut = await call(A, "/api/session", undefined, "DELETE");
    assert.match(signOut.headers.get("set-cookie") ?? "", /Max-Age=0/i, `${broken}: signing out still clears the cookie`);
  }
  console.log("Shared store flow passed: two servers share cases, reviews, actions, deletions and one audit log.");
} finally {
  for (const server of servers) server.kill();
  store.close();
  await fixture.close();
}
