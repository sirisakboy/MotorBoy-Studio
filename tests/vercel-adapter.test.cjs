const test = require("node:test");
const assert = require("node:assert/strict");
const { createVercelSandboxAdapter } = require("../core/sandbox/vercel-adapter");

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

const zeroUsage = () => ({
  activeCpuSeconds: 0,
  memoryGbHours: 0,
  creations: 0,
  dataTransferGb: 0,
  snapshotStorageGb: 0,
  driveStorageGb: 0,
  driveReadsGb: 0,
  driveWritesGb: 0
});

function dependencies(overrides = {}) {
  const calls = {
    created: 0, ran: 0, stopped: 0, recorded: 0, released: 0,
    acquired: 0, command: null, options: null, usageRecord: null
  };
  const deps = {
    isEnabled: () => true,
    readQuotaSnapshot: async () => snapshot,
    readUsage: async () => zeroUsage(),
    recordUsage: async (entry) => { calls.recorded += 1; calls.usageRecord = entry; },
    acquireLease: async () => { calls.acquired += 1; return { leaseId: "test-lease" }; },
    releaseLease: async () => { calls.released += 1; },
    createSandbox: async (options) => {
      calls.created += 1;
      calls.options = options;
      return {
        activeCpuUsageMs: 1000,
        networkTransfer: { ingress: 10, egress: 20 },
        runCommand: async (command) => {
          calls.ran += 1;
          calls.command = command;
          return { exitCode: 0, stdout: async () => "v24.0.0", stderr: async () => "" };
        },
        stop: async () => { calls.stopped += 1; }
      };
    },
    ...overrides
  };
  return { deps, calls };
}

test("adapter is disabled unless explicitly enabled", async () => {
  const { deps, calls } = dependencies({ isEnabled: () => false });
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.deepEqual(result, { ok: false, reason: "vercel_sandbox_disabled" });
  assert.equal(calls.created, 0);
  assert.equal(calls.acquired, 0);
});

test("adapter rejects arbitrary commands before acquiring a lease", async () => {
  const { deps, calls } = dependencies();
  const result = await createVercelSandboxAdapter(deps).run("shell");
  assert.equal(result.reason, "job_not_allowlisted");
  assert.equal(calls.created, 0);
  assert.equal(calls.acquired, 0);
});

test("adapter releases lease when quota snapshot is unverified", async () => {
  const { deps, calls } = dependencies({ readQuotaSnapshot: async () => ({ status: "unverified" }) });
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.reason, "quota_snapshot_unverified");
  assert.equal(calls.created, 0);
  assert.equal(calls.released, 1);
  assert.equal(calls.recorded, 0);
});

test("adapter releases lease and does not create a VM when any usage dimension is missing", async () => {
  const { deps, calls } = dependencies({ readUsage: async () => ({ activeCpuSeconds: 0 }) });
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.reason, "quota_usage_missing_or_invalid");
  assert.equal(calls.created, 0);
  assert.equal(calls.released, 1);
});

test("adapter does not create a VM when the distributed lease is unavailable", async () => {
  const { deps, calls } = dependencies({ acquireLease: async () => null });
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.reason, "sandbox_busy");
  assert.equal(calls.created, 0);
  assert.equal(calls.released, 0);
});

test("adapter runs a fixed command with bounded VM settings, records usage, and releases lease", async () => {
  const { deps, calls } = dependencies();
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.ok, true);
  assert.equal(result.stdout, "v24.0.0");
  assert.equal(calls.created, 1);
  assert.equal(calls.ran, 1);
  assert.equal(calls.stopped, 1);
  assert.equal(calls.recorded, 1);
  assert.equal(calls.acquired, 1);
  assert.equal(calls.released, 1);
  assert.deepEqual(calls.options.resources, { vcpus: 1 });
  assert.equal(calls.options.timeout, 600000);
  assert.equal(calls.options.networkPolicy, "deny-all");
  assert.equal(calls.options.persistent, false);
  assert.deepEqual(calls.command, {
    cmd: "node",
    args: ["--version"],
    cwd: "/vercel/sandbox",
    timeoutMs: 600000
  });
  assert.equal(calls.usageRecord.estimated.memoryGbHours, 1 / 3);
  assert.equal(typeof calls.usageRecord.idempotencyKey, "string");
  assert.ok(calls.usageRecord.idempotencyKey.length > 0);
});

test("adapter retains lease until TTL when stopping the VM fails", async () => {
  const { deps, calls } = dependencies({
    createSandbox: async () => ({
      runCommand: async () => ({ exitCode: 0, stdout: async () => "", stderr: async () => "" }),
      stop: async () => { calls.stopped += 1; throw new Error("stop failed"); }
    })
  });
  await assert.rejects(() => createVercelSandboxAdapter(deps).run("node-version"), /stop failed/);
  assert.equal(calls.stopped, 1);
  assert.equal(calls.recorded, 1);
  assert.equal(calls.usageRecord.stopFailed, true);
  assert.equal(calls.released, 0);
});

test("adapter retains lease until TTL when usage accounting fails", async () => {
  const { deps, calls } = dependencies({
    recordUsage: async () => { throw new Error("usage store unavailable"); }
  });
  await assert.rejects(() => createVercelSandboxAdapter(deps).run("node-version"), /usage store unavailable/);
  assert.equal(calls.stopped, 1);
  assert.equal(calls.released, 0);
});

test("adapter records usage and stops VM after command failure", async () => {
  const { deps, calls } = dependencies({
    createSandbox: async () => ({
      runCommand: async () => ({ exitCode: 2, stdout: async () => "", stderr: async () => "failed" }),
      stop: async () => { calls.stopped += 1; }
    })
  });
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "command_failed");
  assert.equal(calls.stopped, 1);
  assert.equal(calls.recorded, 1);
  assert.equal(calls.released, 1);
});

test("adapter blocks snapshots older than the 24-hour policy window", async () => {
  const staleSnapshot = {
    ...snapshot,
    verifiedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
  };
  const { deps, calls } = dependencies({ readQuotaSnapshot: async () => staleSnapshot });
  const result = await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.reason, "quota_snapshot_stale");
  assert.equal(calls.created, 0);
  assert.equal(calls.released, 1);
});
