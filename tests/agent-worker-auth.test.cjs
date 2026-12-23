"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { authorizeWorkerRequest } = require("../core/agent/http");

const SECRET = "cron-shared-secret-0123456789abcdef0123456789ab";

function request(headers = {}) {
  return { headers };
}

test("worker auth returns 503 when no secret is configured", () => {
  const result = authorizeWorkerRequest(request(), {});
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.reason, "worker_auth_not_configured");
});

test("worker auth accepts a valid Bearer shared secret", () => {
  const result = authorizeWorkerRequest(
    request({ authorization: `Bearer ${SECRET}` }),
    { CRON_SECRET: SECRET }
  );
  assert.equal(result.ok, true);
  assert.equal(result.actor, "agent-worker");
});

test("worker auth rejects an invalid Bearer secret", () => {
  const result = authorizeWorkerRequest(
    request({ authorization: "Bearer wrong-value-0000000000000000000000000000000000" }),
    { CRON_SECRET: SECRET }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.reason, "worker_auth_invalid");
});

test("Vercel cron header alone cannot authorize a worker run", () => {
  const result = authorizeWorkerRequest(
    request({ "x-vercel-cron": "1" }),
    { CRON_SECRET: SECRET }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.reason, "worker_auth_required");
});

test("Vercel cron header plus matching shared-secret header authorizes the run", () => {
  const result = authorizeWorkerRequest(
    request({ "x-vercel-cron": "1", "x-cron-shared-secret": SECRET }),
    { CRON_SECRET: SECRET }
  );
  assert.equal(result.ok, true);
  assert.equal(result.actor, "platform-cron");
});

test("cron header with a wrong shared secret stays unauthorized", () => {
  const result = authorizeWorkerRequest(
    request({ "x-vercel-cron": "true", "x-cron-shared-secret": "wrong-000000000000000000000000000000000000" }),
    { CRON_SECRET: SECRET }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
});
