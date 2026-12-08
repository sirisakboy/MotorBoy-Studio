"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandboxDispatcher, normalizeStorageReport } = require("../core/sandbox/dispatcher");

const policy = {
  sandboxes: {
    browserLocal: { enabled: true },
    cloudflareDynamicWorkers: { enabled: false },
    cloudflareContainers: {
      enabled: true,
      entitlementStatus: "verified"
    },
    githubCodespaces: { enabled: false }
  }
};

const quotaState = {
  containers: { verified: true, fresh: true, available: true }
};

function job(overrides = {}) {
  return {
    id: "job-001",
    idempotencyKey: "idem-001",
    tool: { id: "project-build", requiresLinux: true },
    payload: { revision: "abc123" },
    ...overrides
  };
}

function adapter(overrides = {}) {
  const calls = { submitted: 0, storage: 0, health: 0 };
  return {
    calls,
    health: async () => {
      calls.health += 1;
      return { status: "ready", checkedAt: new Date().toISOString() };
    },
    getStorageStatus: async () => {
      calls.storage += 1;
      return {
        status: "ready",
        provider: "test-platform",
        volumeId: "volume-1",
        storageClass: "persistent",
        capacityMode: "fixed",
        capacityBytes: 1000,
        usedBytes: 250,
        measuredAt: new Date().toISOString()
      };
    },
    submit: async (request) => {
      calls.submitted += 1;
      return { accepted: true, jobId: request.jobId, status: "queued" };
    },
    getJobStatus: async (jobId) => ({ jobId, status: "running" }),
    ...overrides
  };
}

function dispatcher(instance, readQuotaState) {
  return createSandboxDispatcher({
    policy,
    adapterRegistry: { "cloudflare-containers": instance },
    readQuotaState: readQuotaState || (async () => quotaState)
  });
}

test("storage capacity is taken from the deployed platform report", () => {
  const result = normalizeStorageReport({
    status: "ready",
    provider: "platform-a",
    volumeId: "disk-a",
    storageClass: "persistent",
    capacityMode: "fixed",
    capacityBytes: 8 * 1024 ** 3,
    usedBytes: 3 * 1024 ** 3,
    measuredAt: new Date().toISOString()
  });
  assert.equal(result.valid, true);
  assert.equal(result.storage.capacityBytes, 8 * 1024 ** 3);
  assert.equal(result.storage.availableBytes, 5 * 1024 ** 3);
});

test("missing or invalid storage capacity fails closed", () => {
  const result = normalizeStorageReport({
    status: "ready",
    provider: "platform-a",
    volumeId: "disk-a",
    storageClass: "persistent",
    capacityMode: "fixed",
    usedBytes: 3,
    measuredAt: new Date().toISOString()
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "storage_capacity_unavailable");
});

test("dispatcher rejects jobs when no executor is registered", async () => {
  const result = await dispatcher(null).dispatch(job());
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "sandbox_executor_not_registered");
});

test("dispatcher requires a fresh healthy executor before queue submission", async () => {
  const instance = adapter({
    health: async () => ({ status: "offline", checkedAt: new Date().toISOString() })
  });
  const result = await dispatcher(instance).dispatch(job());
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "executor_health_unavailable");
  assert.equal(instance.calls.submitted, 0);
});

test("persistent jobs require persistent storage", async () => {
  const instance = adapter({
    getStorageStatus: async () => ({
      status: "ready",
      provider: "platform-a",
      volumeId: "ephemeral-1",
      storageClass: "ephemeral",
      capacityMode: "fixed",
      capacityBytes: 1000,
      usedBytes: 10,
      measuredAt: new Date().toISOString()
    })
  });
  const result = await dispatcher(instance).dispatch(job({
    tool: { id: "workspace", requiresLinux: true, requiresPersistentStorage: true }
  }));
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "persistent_storage_required");
  assert.equal(instance.calls.submitted, 0);
});

test("persistent jobs are queued with platform-reported capacity", async () => {
  const instance = adapter();
  const result = await dispatcher(instance).dispatch(job({
    tool: { id: "workspace", requiresLinux: true, requiresPersistentStorage: true, minimumStorageBytes: 500 }
  }));
  assert.equal(result.accepted, true);
  assert.equal(result.status, "queued");
  assert.equal(result.storage.capacityBytes, 1000);
  assert.equal(result.storage.availableBytes, 750);
  assert.equal(instance.calls.submitted, 1);
});

test("storage minimum cannot exceed platform-reported available capacity", async () => {
  const instance = adapter();
  const result = await dispatcher(instance).dispatch(job({
    tool: { id: "workspace", requiresLinux: true, requiresPersistentStorage: true, minimumStorageBytes: 751 }
  }));
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "storage_capacity_insufficient");
  assert.equal(instance.calls.submitted, 0);
});

test("job status is retrieved from the same registered executor", async () => {
  const instance = adapter();
  const result = await dispatcher(instance).getJobStatus("cloudflare-containers", "job-001");
  assert.deepEqual(result, {
    available: true,
    sandbox: "cloudflare-containers",
    jobId: "job-001",
    status: "running"
  });
});

test("quota telemetry errors fail closed without executor submission", async () => {
  const instance = adapter();
  const result = await dispatcher(instance, async () => { throw new Error("telemetry unavailable"); }).dispatch(job());
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "quota_state_unavailable");
  assert.equal(instance.calls.submitted, 0);
});

test("executor cannot override normalized job status metadata", async () => {
  const instance = adapter({
    getJobStatus: async (jobId) => ({
      jobId,
      status: "running",
      available: false,
      sandbox: "untrusted-provider"
    })
  });
  const result = await dispatcher(instance).getJobStatus("cloudflare-containers", "job-001");
  assert.deepEqual(result, {
    available: true,
    sandbox: "cloudflare-containers",
    jobId: "job-001",
    status: "running"
  });
});

test("browser-local tools are not accepted as server-side jobs", async () => {
  const instance = adapter();
  const result = await dispatcher(instance).dispatch(job({
    tool: { id: "client-only-tool" }
  }));
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "browser_local_execution_is_client_side");
  assert.equal(instance.calls.submitted, 0);
});

test("unbounded object storage is represented without inventing a capacity", async () => {
  const instance = adapter({
    getStorageStatus: async () => ({
      status: "ready",
      provider: "cloudflare-r2",
      volumeId: "bucket-main",
      storageClass: "persistent",
      capacityMode: "unbounded",
      capacityBytes: null,
      usedBytes: 2 * 1024 ** 3,
      measuredAt: new Date().toISOString()
    })
  });
  const result = await dispatcher(instance).dispatch(job({
    tool: { id: "workspace-files", requiresLinux: true, requiresPersistentStorage: true }
  }));
  assert.equal(result.accepted, true);
  assert.equal(result.storage.capacityMode, "unbounded");
  assert.equal(result.storage.capacityBytes, null);
  assert.equal(result.storage.availableBytes, null);
  assert.equal(result.storage.usedBytes, 2 * 1024 ** 3);
});
