"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const executeHandler = require("../api/tools/execute");
const { resetRateLimits } = require("../core/agent/http");

const LONG_TOKEN = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd";

function req(headers = {}, body = { tool: "javascript_execute", arguments: { source: "1 + 1" } }) {
  return { method: "POST", headers: { "content-type": "application/json", ...headers }, body };
}
function res() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

test.afterEach(() => {
  delete process.env.MOTORBOY_AGENT_API_TOKEN;
  resetRateLimits();
});

test("execution endpoint stays open when no credential token is configured", async () => {
  delete process.env.MOTORBOY_AGENT_API_TOKEN;
  const response = res();
  await executeHandler(req(), response);
  assert.equal(response.statusCode, 200);
});

test("execution endpoint rejects anonymous requests once the token is configured", async () => {
  process.env.MOTORBOY_AGENT_API_TOKEN = LONG_TOKEN;
  const response = res();
  await executeHandler(req(), response);
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.error, "quota_credential_required");
});

test("execution endpoint accepts a valid Bearer token when configured", async () => {
  process.env.MOTORBOY_AGENT_API_TOKEN = LONG_TOKEN;
  const response = res();
  await executeHandler(req({ authorization: `Bearer ${LONG_TOKEN}` }), response);
  assert.equal(response.statusCode, 200);
});
