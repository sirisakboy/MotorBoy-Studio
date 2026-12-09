"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const runHandler = require("../api/agent/run");
const statusHandler = require("../api/agent/status");
const jobsHandler = require("../api/agent/jobs");
const workerHandler = require("../api/agent/worker");
const { resetRateLimits } = require("../core/agent/http");

const API_TOKEN = "test-api-token-123456789012345678901234567890";
const WORKER_TOKEN = "test-worker-secret-123456789012345678901234";
const JOB_ID = "fbcd9d63-216c-46c1-a308-9b922f63b8ea";
const LEASE_ID = "2347a7a6-b4e9-4e41-b6c5-dbdb09a74da0";
const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

function resetEnv(overrides = {}) {
  for (const key of Object.keys(process.env)) {
    if (/^(AI_PROVIDER_|SUPABASE_|MOTORBOY_|VERCEL_OIDC|CRON_SECRET)/.test(key)) delete process.env[key];
  }
  Object.assign(process.env, overrides);
  resetRateLimits();
}

function restore() {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, originalEnv);
  globalThis.fetch = originalFetch;
  resetRateLimits();
}

function req(method, { token = API_TOKEN, body, headers = {}, url = "/api/agent/jobs" } = {}) {
  return {
    method,
    url,
    body,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers
    }
  };
}

function res() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

const baseEnv = {
  MOTORBOY_AGENT_API_TOKEN: API_TOKEN,
  MOTORBOY_AGENT_WORKER_SECRET: WORKER_TOKEN,
  SUPABASE_URL: "https://project-ref.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key"
};

test.afterEach(restore);

test("synchronous run endpoint requires auth and a configured provider", async () => {
  resetEnv({});
  const unconfigured = res();
  await runHandler(req("POST", { token: null, body: { messages: [{ role: "user", content: "hello" }] } }), unconfigured);
  assert.equal(unconfigured.statusCode, 503);
  assert.equal(unconfigured.body.error, "agent_auth_not_configured");

  resetEnv({ MOTORBOY_AGENT_API_TOKEN: API_TOKEN });
  const unauthenticated = res();
  await runHandler(req("POST", { token: null, body: { messages: [{ role: "user", content: "hello" }] } }), unauthenticated);
  assert.equal(unauthenticated.statusCode, 401);

  const missingProvider = res();
  await runHandler(req("POST", { body: { messages: [{ role: "user", content: "hello" }] } }), missingProvider);
  assert.equal(missingProvider.statusCode, 503);
  assert.equal(missingProvider.body.error, "provider_not_configured");
});

test("agent status returns tool metadata but no secrets or host execution", async () => {
  resetEnv({ ...baseEnv, AI_PROVIDER_AUTH_MODE: "vercel-oidc", AI_PROVIDER_MODEL: "openai/gpt-5-mini" });
  const response = res();
  await statusHandler(req("GET", { headers: { "x-vercel-oidc-token": "oidc-test-token" } }), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.provider.configured, true);
  assert.equal(response.body.provider.authMode, "vercel-oidc");
  assert.equal(response.body.provider.model, "openai/gpt-5-mini");
  assert.deepEqual(response.body.execution.activeSandboxes, ["browser-local"]);
  assert.deepEqual(response.body.execution.isolatedCodeRuntimes, ["quickjs-wasm"]);
  assert.equal(response.body.execution.arbitraryShell, false);
  assert.equal(JSON.stringify(response.body).includes("oidc-test-token"), false);
});

test("durable job creation validates input and stores sanitized work", async () => {
  resetEnv(baseEnv);
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/rpc/enqueue_agent_job")) {
      return json({
        id: JOB_ID,
        status: "awaiting_approval",
        requires_approval: true,
        tool_names: ["json_validate"]
      });
    }
    return json(1);
  };
  const response = res();
  await jobsHandler(req("POST", {
    body: {
      idempotencyKey: "job-00000001",
      messages: [{ role: "user", content: "validate this", extra: "discard me" }],
      toolNames: ["json_validate", "json_validate"],
      requiresApproval: true,
      maxAttempts: 2
    }
  }), response);
  assert.equal(response.statusCode, 202);
  assert.equal(response.body.ok, true);
  const payload = JSON.parse(calls[0].init.body);
  assert.deepEqual(payload.p_request, {
    messages: [{ role: "user", content: "validate this" }],
    toolNames: ["json_validate"]
  });
  assert.equal(payload.p_requires_approval, true);
  assert.equal(payload.p_max_attempts, 2);
});

test("durable job creation rejects unknown tools before storage", async () => {
  resetEnv(baseEnv);
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return json({}); };
  const response = res();
  await jobsHandler(req("POST", {
    body: {
      messages: [{ role: "user", content: "run shell" }],
      toolNames: ["shell_exec"]
    }
  }), response);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error, "tool_selection_invalid");
  assert.equal(calls, 0);
});

test("durable job status and approval are protected and redact leases", async () => {
  resetEnv(baseEnv);
  const paths = [];
  globalThis.fetch = async (url) => {
    paths.push(new URL(url).pathname);
    if (url.includes("/rest/v1/agent_job_events")) return json([{ id: 1, kind: "agent_run" }]);
    if (url.includes("/rest/v1/agent_jobs?")) {
      return json([{ id: JOB_ID, status: "running", lease_id: LEASE_ID, lease_expires_at: "soon" }]);
    }
    if (url.endsWith("/rpc/approve_agent_job")) {
      return json({ id: JOB_ID, status: "queued", approved_at: new Date().toISOString() });
    }
    return json(1);
  };
  const statusResponse = res();
  await jobsHandler(req("GET", { url: `/api/agent/jobs?id=${JOB_ID}` }), statusResponse);
  assert.equal(statusResponse.statusCode, 200);
  assert.equal(statusResponse.body.events.length, 1);
  assert.equal("lease_id" in statusResponse.body.job, false);

  const approvalResponse = res();
  await jobsHandler(req("PATCH", { body: { id: JOB_ID, action: "approve" } }), approvalResponse);
  assert.equal(approvalResponse.statusCode, 200);
  assert.equal(approvalResponse.body.job.status, "queued");
  assert.ok(paths.includes("/rest/v1/rpc/approve_agent_job"));
});

test("worker claims a job, executes a tool, stores the result, and reports status", async () => {
  resetEnv({
    ...baseEnv,
    AI_PROVIDER_AUTH_MODE: "vercel-oidc",
    AI_PROVIDER_MODEL: "openai/gpt-5-mini"
  });
  const calls = [];
  const rpcPayloads = {};
  let modelCalls = 0;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes("ai-gateway.vercel.sh")) {
      modelCalls += 1;
      if (modelCalls === 1) {
        return json({
          choices: [{
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: "",
              tool_calls: [{
                id: "call-json",
                type: "function",
                function: { name: "json_validate", arguments: "{\"source\":\"{\\\"ok\\\":true}\"}" }
              }]
            }
          }],
          usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 }
        });
      }
      return json({
        choices: [{
          finish_reason: "stop",
          message: { role: "assistant", content: "JSON ถูกต้อง" }
        }],
        usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 }
      });
    }
    if (url.endsWith("/rpc/claim_agent_jobs")) {
      return json([{
        id: JOB_ID,
        lease_id: LEASE_ID,
        status: "running",
        attempts: 1,
        request: { messages: [{ role: "user", content: "ตรวจ JSON" }], toolNames: ["json_validate"] },
        tool_names: ["json_validate"]
      }]);
    }
    if (url.endsWith("/rpc/append_agent_job_event")) {
      rpcPayloads.event = JSON.parse(init.body);
      return json(1);
    }
    if (url.endsWith("/rpc/complete_agent_job")) {
      rpcPayloads.complete = JSON.parse(init.body);
      return json({ id: JOB_ID, status: "succeeded" });
    }
    if (url.endsWith("/rpc/record_agent_audit")) return json(1);
    throw new Error(`unexpected URL ${url}`);
  };

  const response = res();
  await workerHandler(req("POST", {
    token: WORKER_TOKEN,
    headers: { "x-vercel-oidc-token": "oidc-test-token" }
  }), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.ok, true);
  assert.equal(response.body.processed, 1);
  assert.equal(response.body.job.status, "succeeded");
  assert.equal(modelCalls, 2);
  assert.equal(rpcPayloads.event.p_data.trace[0].tool, "json_validate");
  assert.deepEqual(rpcPayloads.event.p_data.trace[0].result, { ok: true, valid: true });
  assert.equal(rpcPayloads.complete.p_result.message.content, "JSON ถูกต้อง");
  assert.equal(rpcPayloads.complete.p_job_id, JOB_ID);
  assert.equal(rpcPayloads.complete.p_lease_id, LEASE_ID);
  const gatewayCalls = calls.filter((call) => call.url.includes("ai-gateway.vercel.sh"));
  assert.ok(gatewayCalls.every((call) => call.init.headers.Authorization === "Bearer oidc-test-token"));
});

test("worker returns idle when the durable queue has no eligible job", async () => {
  resetEnv(baseEnv);
  globalThis.fetch = async () => json([]);
  const response = res();
  await workerHandler(req("GET", { token: WORKER_TOKEN }), response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    ok: true,
    requestId: response.body.requestId,
    processed: 0,
    status: "idle"
  });
});

test("worker rejects missing or invalid scheduler credentials", async () => {
  resetEnv(baseEnv);
  const missing = res();
  await workerHandler(req("POST", { token: null }), missing);
  assert.equal(missing.statusCode, 401);
  const invalid = res();
  await workerHandler(req("POST", { token: "wrong-token-123456789012345678901234" }), invalid);
  assert.equal(invalid.statusCode, 401);
});
