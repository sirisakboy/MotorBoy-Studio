const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeSnapshot,
  createD1SandboxStore,
  createDurableLeaseClient,
  createCloudflareSandboxDependencies
} = require("../core/sandbox/cloudflare-store");

const snapshot = {
  status: "verified",
  verifiedAt: "2026-12-09T00:00:00.000Z",
  sourceUrl: "https://dash.cloudflare.com/",
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2027-01-01T00:00:00.000Z",
  limits: {
    activeCpuSeconds: 1000,
    memoryGbHours: 100,
    creations: 100,
    dataTransferGb: 10,
    snapshotStorageGb: 5,
    driveStorageGb: 5,
    driveReadsGb: 10,
    driveWritesGb: 10
  }
};

function fakeD1() {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() { calls.push({ kind: "run", sql, args }); return { success: true }; },
            async first() {
              calls.push({ kind: "first", sql, args });
              if (sql.includes("FROM sandbox_quota_snapshots")) {
                return {
                  status: "verified",
                  verified_at: snapshot.verifiedAt,
                  source_url: snapshot.sourceUrl,
                  period_start: snapshot.periodStart,
                  period_end: snapshot.periodEnd,
                  limits_json: JSON.stringify(snapshot.limits)
                };
              }
              if (sql.includes("snapshot_storage_gb")) {
                return { snapshot_storage_gb: 1.5, drive_storage_gb: 2.5 };
              }
              return {
                active_cpu_seconds: 20,
                memory_gb_hours: 2,
                creations: 3,
                data_transfer_gb: 0.5,
                drive_reads_gb: 4,
                drive_writes_gb: 5
              };
            }
          };
        }
      };
    }
  };
  return { db, calls };
}

test("normalizes a fully verified quota snapshot", () => {
  assert.deepEqual(normalizeSnapshot(snapshot).limits, snapshot.limits);
});

test("rejects unverified or incomplete quota snapshots", () => {
  assert.throws(() => normalizeSnapshot({ ...snapshot, status: "unverified" }), /only verified/);
  assert.throws(() => normalizeSnapshot({ ...snapshot, limits: {} }), /missing or invalid quota limit/);
  assert.throws(() => normalizeSnapshot({ ...snapshot, sourceUrl: "http://example.com" }), /HTTPS/);
});

test("D1 store persists and reads the verified quota snapshot", async () => {
  const { db, calls } = fakeD1();
  const store = createD1SandboxStore(db, {
    now: () => "2026-12-09T01:00:00.000Z",
    uuid: () => "snapshot-1"
  });
  const saved = await store.saveQuotaSnapshot(snapshot);
  assert.equal(saved.id, "snapshot-1");
  assert.equal(calls[0].kind, "run");
  assert.match(calls[0].sql, /INSERT INTO sandbox_quota_snapshots/);
  const read = await store.readQuotaSnapshot();
  assert.equal(read.status, "verified");
  assert.deepEqual(read.limits, snapshot.limits);
});

test("D1 usage records are idempotent and never understate measured usage", async () => {
  const { db, calls } = fakeD1();
  const store = createD1SandboxStore(db, {
    now: () => "2026-12-09T01:00:00.000Z",
    uuid: () => "usage-1"
  });
  const result = await store.recordUsage({
    idempotencyKey: "job-123-attempt-1",
    jobId: "node-version",
    startedAt: "2026-12-09T00:00:00.000Z",
    finishedAt: "2026-12-09T00:01:00.000Z",
    estimated: { activeCpuSeconds: 60, creations: 1, dataTransferGb: 0.01 },
    actual: { activeCpuSeconds: 25, dataTransferGb: 0.02 }
  });
  assert.equal(result.recorded, true);
  assert.match(calls[0].sql, /ON CONFLICT\(idempotency_key\) DO NOTHING/);
  assert.equal(calls[0].args[5], 60);
  assert.equal(calls[0].args[7], 1);
  assert.equal(calls[0].args[8], 0.02);
});

test("D1 usage aggregation separates monthly and lifetime dimensions", async () => {
  const { db, calls } = fakeD1();
  const store = createD1SandboxStore(db);
  const usage = await store.readUsage({
    periodStart: "2026-12-01T00:00:00.000Z",
    periodEnd: "2027-01-01T00:00:00.000Z"
  });
  assert.deepEqual(usage, {
    activeCpuSeconds: 20,
    memoryGbHours: 2,
    creations: 3,
    dataTransferGb: 0.5,
    snapshotStorageGb: 1.5,
    driveStorageGb: 2.5,
    driveReadsGb: 4,
    driveWritesGb: 5
  });
  assert.equal(calls.length, 2);
});

test("Durable Object lease client delegates atomic acquire and matching release", async () => {
  const calls = [];
  const stub = {
    async acquireLease(value) { calls.push(["acquire", value]); return true; },
    async releaseLease(value) { calls.push(["release", value]); return true; }
  };
  const client = createDurableLeaseClient({ getByName: (name) => {
    assert.equal(name, "motorboy-vercel-sandbox");
    return stub;
  } }, { uuid: () => "lease-1" });
  const lease = await client.acquireLease({ resource: "vercel-sandbox", ttlSeconds: 2700 });
  assert.deepEqual(lease, { leaseId: "lease-1", resource: "vercel-sandbox" });
  assert.equal(await client.releaseLease(lease), true);
  assert.deepEqual(calls, [
    ["acquire", { leaseId: "lease-1", resource: "vercel-sandbox", ttlSeconds: 2700 }],
    ["release", { leaseId: "lease-1" }]
  ]);
});

test("Cloudflare dependency factory requires dedicated D1 and Durable Object bindings", () => {
  assert.throws(() => createCloudflareSandboxDependencies({}), /SANDBOX_DB and SANDBOX_LEASES/);
});
