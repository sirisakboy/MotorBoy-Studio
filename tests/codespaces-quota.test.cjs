"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateCodespacesQuota } = require("../core/sandbox/codespaces-quota");

const NOW = Date.parse("2026-12-09T00:00:00.000Z");
const snapshot = () => ({
  status: "verified",
  provider: "github-codespaces",
  plan: "github-free-personal",
  accountScope: "personal",
  accountOwnerVerified: true,
  sourceUrl: "https://github.com/settings/billing",
  verifiedAt: "2026-12-08T23:00:00.000Z",
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2027-01-01T00:00:00.000Z",
  limits: { computeCoreHours: 120, storageGbMonth: 15 },
  usage: { computeCoreHours: 10, storageGbMonth: 2 }
});

function evaluate(input = {}) {
  return evaluateCodespacesQuota({
    snapshot: snapshot(),
    now: NOW,
    ...input
  });
}

test("accepts a fresh verified personal Free account below both 90 percent caps", () => {
  assert.equal(evaluate().allowed, true);
});

test("returns independent 90 percent caps in native units", () => {
  assert.deepEqual(evaluate().caps, {
    computeCoreHours: 108,
    storageGbMonth: 13.5
  });
});

test("blocks organization-owned Codespaces", () => {
  const value = snapshot();
  value.accountScope = "organization";
  assert.equal(evaluate({ snapshot: value }).reason, "codespaces_personal_free_account_required");
});

test("blocks unverified account ownership", () => {
  const value = snapshot();
  value.accountOwnerVerified = false;
  assert.equal(evaluate({ snapshot: value }).allowed, false);
});

test("blocks stale or future-dated snapshots", () => {
  const stale = snapshot();
  stale.verifiedAt = "2026-12-07T00:00:00.000Z";
  assert.equal(evaluate({ snapshot: stale }).reason, "codespaces_snapshot_stale");
  const future = snapshot();
  future.verifiedAt = "2026-12-10T00:00:00.000Z";
  assert.equal(evaluate({ snapshot: future }).reason, "codespaces_snapshot_stale");
});

test("blocks snapshots outside the active billing cycle", () => {
  const value = snapshot();
  value.periodEnd = "2026-12-08T00:00:00.000Z";
  assert.equal(evaluate({ snapshot: value }).reason, "codespaces_billing_cycle_invalid_or_inactive");
});

test("blocks if either compute or storage reaches its cap", () => {
  const compute = snapshot();
  compute.usage.computeCoreHours = 108;
  assert.equal(evaluate({ snapshot: compute }).resource, "computeCoreHours");
  const storage = snapshot();
  storage.usage.storageGbMonth = 13.5;
  assert.equal(evaluate({ snapshot: storage }).resource, "storageGbMonth");
});

test("includes requested work before approving either resource", () => {
  const value = snapshot();
  value.usage.computeCoreHours = 107;
  assert.equal(evaluate({
    snapshot: value,
    requested: { computeCoreHours: 1 }
  }).allowed, false);
});

test("rejects altered published plan limits and missing usage dimensions", () => {
  const altered = snapshot();
  altered.limits.computeCoreHours = 180;
  assert.equal(evaluate({ snapshot: altered }).reason, "codespaces_reference_limit_mismatch");
  const missing = snapshot();
  delete missing.usage.storageGbMonth;
  assert.equal(evaluate({ snapshot: missing }).reason, "codespaces_usage_missing_or_invalid");
});

test("rejects unsafe cap overrides and negative estimates", () => {
  assert.equal(evaluate({ limitPercent: 95 }).reason, "codespaces_unsafe_limit_percent");
  assert.equal(evaluate({ requested: { storageGbMonth: -1 } }).allowed, false);
});
