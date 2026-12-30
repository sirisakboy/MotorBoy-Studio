const test = require("node:test");
const assert = require("node:assert/strict");
const quota = require("../core/sandbox/quota-policy");
const { selectSandbox } = require("../core/sandbox/router");

const snapshot = {
  status: "verified",
  verifiedAt: new Date(Date.now() - 60_000).toISOString(),
  sourceUrl: "https://vercel.com/docs/sandbox/pricing",
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2026-12-31T00:00:00.000Z",
  limits: {
    activeCpuSeconds: 18000,
    memoryGbHours: 420,
    creations: 5000,
    dataTransferGb: 20,
    snapshotStorageGb: 15,
    driveStorageGb: 15,
    driveReadsGb: 30,
    driveWritesGb: 30
  }
};

const zeroUsage = () => Object.fromEntries(quota.RESOURCE_KEYS.map(key => [key, 0]));
const zeroRequest = () => Object.fromEntries(quota.RESOURCE_KEYS.map(key => [key, 0]));

test("quota caps at 90 percent and preserves a 10 percent reserve for every quota dimension", () => {
  const result = quota.calculateCaps(snapshot, 90);
  assert.equal(result.valid, true);
  assert.equal(result.reservePercent, 10);
  assert.equal(result.caps.activeCpuSeconds, 16200);
  assert.equal(result.caps.memoryGbHours, 378);
  assert.equal(result.caps.creations, 4500);
  assert.equal(result.caps.dataTransferGb, 18);
  assert.equal(result.caps.snapshotStorageGb, 13.5);
  assert.equal(result.caps.driveStorageGb, 13.5);
  assert.equal(result.caps.driveReadsGb, 27);
  assert.equal(result.caps.driveWritesGb, 27);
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
    usage: zeroUsage(),
    requested: zeroRequest(),
    now: Date.parse(snapshot.verifiedAt) + 36 * 24 * 60 * 60 * 1000,
    maxAgeDays: 35
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "quota_snapshot_stale");
});

test("quota guard blocks requests that cross the 90 percent cap", () => {
  const usage = zeroUsage();
  const requested = zeroRequest();
  usage.activeCpuSeconds = 16000;
  requested.activeCpuSeconds = 201;
  const result = quota.evaluateQuota({ snapshot, usage, requested });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "quota_limit_reached_or_would_be_exceeded");
  assert.equal(result.resource, "activeCpuSeconds");
});

test("quota guard blocks exactly at the 90 percent cap", () => {
  const usage = zeroUsage();
  usage.activeCpuSeconds = 16200;
  const result = quota.evaluateQuota({ snapshot, usage, requested: zeroRequest() });
  assert.equal(result.allowed, false);
  assert.equal(result.resource, "activeCpuSeconds");
});

test("quota guard independently blocks lifetime drive storage usage", () => {
  const usage = zeroUsage();
  const requested = zeroRequest();
  usage.driveStorageGb = 13.4;
  requested.driveStorageGb = 0.1;
  const result = quota.evaluateQuota({ snapshot, usage, requested });
  assert.equal(result.allowed, false);
  assert.equal(result.resource, "driveStorageGb");
});

test("quota guard fails closed when any usage dimension is missing", () => {
  const usage = zeroUsage();
  delete usage.driveReadsGb;
  const result = quota.evaluateQuota({ snapshot, usage, requested: zeroRequest() });
  assert.deepEqual(result, {
    allowed: false,
    reason: "quota_usage_missing_or_invalid",
    resource: "driveReadsGb"
  });
});

test("quota guard rejects malformed usage and request estimates", () => {
  const usage = zeroUsage();
  usage.memoryGbHours = Number.NaN;
  assert.equal(quota.evaluateQuota({ snapshot, usage, requested: zeroRequest() }).allowed, false);
  const validUsage = zeroUsage();
  const requested = zeroRequest();
  requested.creations = -1;
  assert.equal(quota.evaluateQuota({ snapshot, usage: validUsage, requested }).allowed, false);
});

test("quota guard allows work that remains strictly below every cap", () => {
  const usage = zeroUsage();
  const requested = zeroRequest();
  usage.activeCpuSeconds = 100;
  requested.activeCpuSeconds = 200;
  const result = quota.evaluateQuota({ snapshot, usage, requested });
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

test("quota guard rejects future-dated snapshots", () => {
  const future = { ...snapshot, verifiedAt: new Date(Date.now() + 60_000).toISOString() };
  const result = quota.evaluateQuota({
    snapshot: future,
    usage: zeroUsage(),
    requested: zeroRequest(),
    now: Date.now()
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "quota_snapshot_stale");
});
