"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { quotaGate, configuredToken } = require("../core/integrations/quota-gate");

function fakeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

function run(middleware, req) {
  const res = fakeRes();
  let nextCalled = false;
  const result = middleware(req, res, () => { nextCalled = true; });
  return { res, nextCalled, result };
}

const LONG_TOKEN = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd";

test("quota gate stays open when MOTORBOY_AGENT_API_TOKEN is not configured", () => {
  const { res, nextCalled } = run(quotaGate({ env: {} }), { headers: {} });
  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
});

test("quota gate rejects anonymous requests when a token is configured", () => {
  const { res, nextCalled } = run(quotaGate({ env: { MOTORBOY_AGENT_API_TOKEN: LONG_TOKEN } }), { headers: {} });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "quota_credential_required");
});

test("quota gate accepts a valid Bearer token", () => {
  const { res, nextCalled } = run(
    quotaGate({ env: { MOTORBOY_AGENT_API_TOKEN: LONG_TOKEN } }),
    { headers: { authorization: `Bearer ${LONG_TOKEN}` } }
  );
  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
});

test("quota gate rejects a wrong Bearer token", () => {
  const { res, nextCalled } = run(
    quotaGate({ env: { MOTORBOY_AGENT_API_TOKEN: LONG_TOKEN } }),
    { headers: { authorization: "Bearer wrong-token-00000000000000000000000000000000" } }
  );
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test("configuredToken ignores short or empty secrets", () => {
  assert.equal(configuredToken({ MOTORBOY_AGENT_API_TOKEN: "short" }), "");
  assert.equal(configuredToken({ MOTORBOY_AGENT_API_TOKEN: "   " }), "");
  assert.equal(configuredToken({ MOTORBOY_AGENT_API_TOKEN: LONG_TOKEN }), LONG_TOKEN);
});
