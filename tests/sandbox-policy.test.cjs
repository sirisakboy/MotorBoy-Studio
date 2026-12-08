const test = require("node:test");
const assert = require("node:assert/strict");
const quota = require("../core/sandbox/quota-policy");
const { selectSandbox } = require("../core/sandbox/router");

const snapshot = {
  status: "verified",
  verifiedAt: "2026-12-01T00:00:00.000Z",
  limits: {
    activeCpuSeconds: 18000,
    memoryGbHours: 420,
    creations: 5000,
    dataTransferGb: 20,
    snapshotStorageGb: 15
  }
};

test("quota caps at 90 percent and preserves a 10 percent reserve", () => {
  const result = quota.calculateCaps(snapshot, 90);
  assert.equal(result.valid, true);
  assert.equal(result.reservePercent, 10);
  assert.equal(result.caps.activeCpuSeconds, 16200);
  assert.equal(result.caps.memoryGbHours, 378);
  assert.equal(result.caps.creations, 4500);
  assert.equal(result.caps.dataTransferGb, 18);
  assert.equal(result.caps.snapshotStorageGb, 13.5);
});

test("quota guard fails closed when provider quota is unverified", () => {
  assert.deepEqual(quota.evaluateQuota({ snapshot: { status: "unverified" }, usage: {}, requested: {} }), {
    allowed: false,
    reason: "quota_snapshot_unverified"
  });
});

test("quota guard blocks stale snapshots", () => {
  const result = quota.evaluateQuota({
    snapshot,
    usage: {},
    requested: {},
    now: Date.parse("2027-02-01T00:00:00.000Z"),
    maxAgeDays: 35
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "quota_snapshot_stale");
});

test("quota guard blocks requests that cross the 90 percent cap", () => {
  const result = quota.evaluateQuota({
    snapshot,
    usage: { activeCpuSeconds: 16000 },
    requested: { activeCpuSeconds: 201 }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "quota_limit_would_be_exceeded");
  assert.equal(result.resource, "activeCpuSeconds");
});

test("quota guard allows work that remains within the cap", () => {
  const result = quota.evaluateQuota({
    snapshot,
    usage: { activeCpuSeconds: 100 },
    requested: { activeCpuSeconds: 200 }
  });
  assert.equal(result.allowed, true);
});

test("router keeps ordinary tools on the existing sandbox", () => {
  assert.deepEqual(selectSandbox({ requiresLinux: false }, { vercelSandbox: { enabled: false } }), {
    allowed: true,
    sandbox: "browser-local",
    reason: "existing_sandbox_default"
  });
});

test("router never silently downgrades Linux-required jobs", () => {
  const result = selectSandbox({ requiresLinux: true }, { vercelSandbox: { enabled: false } });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "vercel_sandbox_disabled");
});

test("router requires fresh verified quota before Linux jobs", () => {
  const result = selectSandbox(
    { requiresLinux: true },
    { vercelSandbox: { enabled: true } },
    { verified: true, fresh: false, available: true }
  );
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "verified_fresh_quota_required");
});
