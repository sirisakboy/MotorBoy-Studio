"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readIp, applyIntegrationRateLimit } = require("../core/integrations/rate-limit");

test("readIp trusts platform headers before client-supplied forwarding headers", () => {
  const req = {
    headers: {
      "x-real-ip": "203.0.113.9",
      "x-vercel-forwarded-for": "203.0.113.10",
      "x-forwarded-for": "198.51.100.66"
    }
  };
  assert.equal(readIp(req, {}), "203.0.113.9");
});

test("spoofed x-forwarded-for is ignored unless TRUST_FORWARDED_FOR is enabled", () => {
  const req = { headers: { "x-forwarded-for": "198.51.100.66" }, ip: "10.0.0.4" };
  assert.equal(readIp(req, {}), "10.0.0.4");
  assert.equal(readIp(req, { TRUST_FORWARDED_FOR: "true" }), "198.51.100.66");
});

test("applyIntegrationRateLimit returns ok=false after the per-IP budget", () => {
  const store = new Map();
  const req = { headers: { "x-real-ip": "203.0.113.20" } };
  const auth = { fingerprint: "anon", rateLimitPerMinute: 2 };
  let last;
  for (let i = 0; i < 3; i += 1) {
    last = applyIntegrationRateLimit(req, auth, { store, env: {} });
  }
  assert.equal(last.ok, false);
  assert.equal(last.remaining, 0);
});
