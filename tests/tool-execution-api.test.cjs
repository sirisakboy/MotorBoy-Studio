"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const executeHandler = require("../api/tools/execute");
const { resetRateLimits } = require("../core/agent/http");

function req(method, { body, headers = {} } = {}) {
  return { method, body, headers };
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

test.afterEach(() => resetRateLimits());

test("public tool endpoint rejects methods and tools outside the browser execution allowlist", async () => {
  const method = res();
  await executeHandler(req("GET"), method);
  assert.equal(method.statusCode, 405);
  assert.equal(method.headers.allow, "POST");

  const unknown = res();
  await executeHandler(req("POST", {
    headers: { "content-type": "application/json" },
    body: { tool: "shell_exec", arguments: { command: "whoami" } }
  }), unknown);
  assert.equal(unknown.statusCode, 400);
  assert.equal(unknown.body.error, "tool_not_publicly_executable");

  const missingType = res();
  await executeHandler(req("POST", { body: undefined }), missingType);
  assert.equal(missingType.statusCode, 415);
});

test("public tool endpoint executes JavaScript and TypeScript with bounded results", async () => {
  const jsResponse = res();
  await executeHandler(req("POST", {
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.8" },
    body: { tool: "javascript_execute", arguments: { source: "console.log('ok'); 6 * 7;" } }
  }), jsResponse);
  assert.equal(jsResponse.statusCode, 200);
  assert.equal(jsResponse.body.ok, true);
  assert.equal(jsResponse.body.result.result, 42);
  assert.deepEqual(jsResponse.body.result.logs, ["ok"]);
  assert.match(jsResponse.body.requestId, /^[0-9a-f-]{36}$/);

  const tsResponse = res();
  await executeHandler(req("POST", {
    headers: { "content-type": "application/json" },
    body: { tool: "typescript_execute", arguments: { source: "const n: number = 42; n;" } }
  }), tsResponse);
  assert.equal(tsResponse.statusCode, 200);
  assert.equal(tsResponse.body.ok, true);
  assert.equal(tsResponse.body.result.result, 42);
});

test("public tool endpoint returns code errors without claiming success", async () => {
  const failure = res();
  await executeHandler(req("POST", {
    headers: { "content-type": "application/json" },
    body: { tool: "javascript_execute", arguments: { source: "while (true) {}" } }
  }), failure);
  assert.equal(failure.statusCode, 200);
  assert.equal(failure.body.ok, false);
  assert.equal(failure.body.result.error, "execution_limit_exceeded");
  assert.equal(failure.headers["cache-control"], "no-store, max-age=0");
});
