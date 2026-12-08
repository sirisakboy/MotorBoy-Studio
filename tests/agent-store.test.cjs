"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readStoreConfig, createAgentStore } = require("../core/agent/store");
const {
  authorizeWorkerRequest,
  requestOidcToken,
  consumeRateLimit,
  resetRateLimits
} = require("../core/agent/http");

const TOKEN = "test-worker-secret-123456789012345678901234";
const env = {
  SUPABASE_URL: "https://project-ref.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key"
};

function response(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

test("store config is fail-closed and validates its HTTPS endpoint", () => {
  const missing = readStoreConfig({});
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missing, ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  const invalid = readStoreConfig({ ...env, SUPABASE_URL: "http://project-ref.supabase.co" });
  assert.equal(invalid.configured, false);
  assert.ok(invalid.missing.includes("SUPABASE_URL_INVALID"));
  assert.equal(readStoreConfig(env).configured, true);
});

test("store sends service-role RPC calls and maps queue rows", async () => {
  const calls = [];
  const store = createAgentStore({
    env,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return response({
        id: "fbcd9d63-216c-46c1-a308-9b922f63b8ea",
        status: "queued",
        attempts: 0
      });
    }
  });
  const result = await store.enqueue({
    idempotencyKey: "job-00000001",
    request: { messages: [{ role: "user", content: "hello" }], toolNames: [] },
    requestedBy: "operator:test",
    toolNames: [],
    requiresApproval: false,
    maxAttempts: 3
  });
  assert.equal(result.ok, true);
  assert.equal(result.job.status, "queued");
  assert.equal(calls[0].url, "https://project-ref.supabase.co/rest/v1/rpc/enqueue_agent_job");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer service-role-test-key");
  assert.equal(calls[0].init.redirect, "manual");
  const payload = JSON.parse(calls[0].init.body);
  assert.equal(payload.p_idempotency_key, "job-00000001");
});

test("store claim, complete, fail, and events use the intended RPCs", async () => {
  const paths = [];
  const store = createAgentStore({
    env,
    fetchImpl: async (url) => {
      paths.push(new URL(url).pathname);
      if (url.endsWith("/rpc/claim_agent_jobs")) return response([{ id: "fbcd9d63-216c-46c1-a308-9b922f63b8ea", status: "running" }]);
      if (url.endsWith("/rpc/append_agent_job_event")) return response(7);
      return response({ id: "fbcd9d63-216c-46c1-a308-9b922f63b8ea", status: "succeeded" });
    }
  });
  const claim = await store.claim("worker-test", { limit: 1, leaseSeconds: 60 });
  assert.equal(claim.jobs.length, 1);
  assert.equal((await store.appendEvent(claim.jobs[0].id, "agent_run", { ok: true })).eventId, 7);
  assert.equal((await store.complete(claim.jobs[0].id, "2347a7a6-b4e9-4e41-b6c5-dbdb09a74da0", { ok: true })).ok, true);
  assert.equal((await store.fail(claim.jobs[0].id, "2347a7a6-b4e9-4e41-b6c5-dbdb09a74da0", "x", false)).ok, true);
  assert.deepEqual(paths, [
    "/rest/v1/rpc/claim_agent_jobs",
    "/rest/v1/rpc/append_agent_job_event",
    "/rest/v1/rpc/complete_agent_job",
    "/rest/v1/rpc/fail_agent_job"
  ]);
});

test("store rejects invalid job ids before calling the network", async () => {
  let calls = 0;
  const store = createAgentStore({ env, fetchImpl: async () => { calls += 1; return response([]); } });
  assert.equal((await store.getJob("not-a-uuid")).reason, "job_id_invalid");
  assert.equal((await store.getEvents("../admin")).reason, "job_id_invalid");
  assert.equal(calls, 0);
});

test("store sanitizes upstream failures", async () => {
  const store = createAgentStore({
    env,
    fetchImpl: async () => new Response("upstream secret", { status: 500 })
  });
  assert.deepEqual(await store.claim("worker"), { ok: false, reason: "store_http_error", status: 500 });
});

test("worker auth is disabled without a secret and uses timing-safe bearer checks", () => {
  const req = { headers: { authorization: `Bearer ${TOKEN}` } };
  assert.equal(authorizeWorkerRequest(req, {}).status, 503);
  assert.equal(authorizeWorkerRequest(req, { MOTORBOY_AGENT_WORKER_SECRET: "short" }).status, 503);
  assert.equal(authorizeWorkerRequest(req, { MOTORBOY_AGENT_WORKER_SECRET: TOKEN }).ok, true);
  assert.equal(authorizeWorkerRequest({ headers: {} }, { MOTORBOY_AGENT_WORKER_SECRET: TOKEN }).status, 401);
  assert.equal(authorizeWorkerRequest(req, { CRON_SECRET: TOKEN }).ok, true);
});

test("OIDC token extraction uses only the dedicated platform header", () => {
  assert.equal(requestOidcToken({ headers: { "x-vercel-oidc-token": "header-token" } }), "header-token");
  assert.equal(requestOidcToken({ headers: { authorization: "Bearer user-token" } }), "");
});

test("rate limiter blocks after its bounded window count", () => {
  resetRateLimits();
  const now = Date.now();
  assert.equal(consumeRateLimit("test", now, 2, 1000).allowed, true);
  assert.equal(consumeRateLimit("test", now, 2, 1000).allowed, true);
  const blocked = consumeRateLimit("test", now, 2, 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(consumeRateLimit("test", now + 1001, 2, 1000).allowed, true);
  resetRateLimits();
});
