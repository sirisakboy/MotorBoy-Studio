"use strict";

const { selectSandbox, SANDBOX_IDS } = require("./router");

const HEALTH_MAX_AGE_MS = 60_000;
const STORAGE_MAX_AGE_MS = 5 * 60_000;
const FUTURE_CLOCK_SKEW_MS = 5_000;

function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateHealth(report, now = Date.now()) {
  if (!report || !["ready", "healthy"].includes(report.status) ||
      typeof report.checkedAt !== "string") {
    return { valid: false, reason: "executor_health_unavailable" };
  }
  const checkedAt = Date.parse(report.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now + FUTURE_CLOCK_SKEW_MS || now - checkedAt > HEALTH_MAX_AGE_MS) {
    return { valid: false, reason: "executor_health_stale" };
  }
  return { valid: true };
}

function normalizeStorageReport(report, now = Date.now()) {
  if (!report || report.status !== "ready" ||
      typeof report.provider !== "string" || !report.provider.trim() ||
      typeof report.volumeId !== "string" || !report.volumeId.trim() ||
      !["persistent", "ephemeral"].includes(report.storageClass) ||
      !["fixed", "unbounded"].includes(report.capacityMode) ||
      !finiteNonNegative(report.usedBytes) ||
      (report.capacityMode === "fixed" &&
        (!finiteNonNegative(report.capacityBytes) || report.capacityBytes <= 0 ||
          report.usedBytes > report.capacityBytes)) ||
      (report.capacityMode === "unbounded" &&
        report.capacityBytes !== null && report.capacityBytes !== undefined) ||
      typeof report.measuredAt !== "string") {
    return { valid: false, reason: "storage_capacity_unavailable" };
  }

  const measuredAt = Date.parse(report.measuredAt);
  if (!Number.isFinite(measuredAt) || measuredAt > now + FUTURE_CLOCK_SKEW_MS ||
      now - measuredAt > STORAGE_MAX_AGE_MS) {
    return { valid: false, reason: "storage_capacity_stale" };
  }

  return {
    valid: true,
    storage: Object.freeze({
      provider: report.provider,
      volumeId: report.volumeId,
      storageClass: report.storageClass,
      capacityMode: report.capacityMode,
      capacityBytes: report.capacityMode === "fixed" ? report.capacityBytes : null,
      usedBytes: report.usedBytes,
      availableBytes: report.capacityMode === "fixed" ? report.capacityBytes - report.usedBytes : null,
      measuredAt: new Date(measuredAt).toISOString()
    })
  };
}

function createSandboxDispatcher({
  policy,
  adapterRegistry,
  readQuotaState = async () => ({}),
  now = () => Date.now()
} = {}) {
  if (!policy || typeof policy !== "object") throw new TypeError("sandbox policy is required");
  if (!adapterRegistry || typeof adapterRegistry !== "object") {
    throw new TypeError("sandbox adapter registry is required");
  }
  if (typeof readQuotaState !== "function" || typeof now !== "function") {
    throw new TypeError("dispatcher dependencies are invalid");
  }

  async function dispatch(job) {
    if (!job || typeof job !== "object" ||
        typeof job.id !== "string" || !job.id.trim() ||
        typeof job.idempotencyKey !== "string" || !job.idempotencyKey.trim() ||
        !job.tool || typeof job.tool !== "object" ||
        typeof job.tool.id !== "string" || !job.tool.id.trim()) {
      return { accepted: false, reason: "job_contract_invalid" };
    }

    let quotaState;
    try {
      quotaState = await readQuotaState(job);
    } catch {
      return { accepted: false, reason: "quota_state_unavailable" };
    }
    let decision;
    try {
      decision = selectSandbox(job.tool, policy, quotaState);
    } catch {
      return { accepted: false, reason: "sandbox_selection_failed" };
    }
    if (!decision.allowed) {
      return { accepted: false, reason: decision.reason, quotaReason: decision.quotaReason };
    }
    if (decision.sandbox === SANDBOX_IDS.LOCAL) {
      return { accepted: false, sandbox: decision.sandbox, reason: "browser_local_execution_is_client_side" };
    }

    const adapter = adapterRegistry[decision.sandbox];
    if (!adapter || typeof adapter.health !== "function" ||
        typeof adapter.submit !== "function" ||
        typeof adapter.getJobStatus !== "function") {
      return {
        accepted: false,
        sandbox: decision.sandbox,
        reason: "sandbox_executor_not_registered"
      };
    }

    const checkedAt = now();
    let health;
    try {
      health = validateHealth(await adapter.health(), checkedAt);
    } catch {
      return { accepted: false, sandbox: decision.sandbox, reason: "executor_health_check_failed" };
    }
    if (!health.valid) {
      return { accepted: false, sandbox: decision.sandbox, reason: health.reason };
    }

    const minimumStorageBytes = job.tool.minimumStorageBytes === undefined ? 0 : job.tool.minimumStorageBytes;
    if (!finiteNonNegative(minimumStorageBytes)) {
      return { accepted: false, sandbox: decision.sandbox, reason: "storage_requirement_invalid" };
    }

    let storage = null;
    if (job.tool.requiresPersistentStorage === true || typeof adapter.getStorageStatus === "function") {
      if (typeof adapter.getStorageStatus !== "function") {
        return { accepted: false, sandbox: decision.sandbox, reason: "persistent_storage_adapter_missing" };
      }
      let storageResult;
      try {
        storageResult = normalizeStorageReport(await adapter.getStorageStatus(), now());
      } catch {
        return { accepted: false, sandbox: decision.sandbox, reason: "storage_status_check_failed" };
      }
      if (!storageResult.valid) {
        return { accepted: false, sandbox: decision.sandbox, reason: storageResult.reason };
      }
      storage = storageResult.storage;
      if (job.tool.requiresPersistentStorage === true && storage.storageClass !== "persistent") {
        return { accepted: false, sandbox: decision.sandbox, reason: "persistent_storage_required" };
      }
      if (storage.capacityMode === "fixed" && storage.availableBytes < minimumStorageBytes) {
        return { accepted: false, sandbox: decision.sandbox, reason: "storage_capacity_insufficient" };
      }
    }

    let result;
    try {
      result = await adapter.submit({
        jobId: job.id,
        idempotencyKey: job.idempotencyKey,
        toolId: job.tool.id,
        payload: job.payload === undefined ? null : job.payload,
        requirements: {
          requiresPersistentStorage: job.tool.requiresPersistentStorage === true,
          minimumStorageBytes,
          storageCapacityMode: storage ? storage.capacityMode : "unknown"
        }
      }, { sandbox: decision.sandbox, storage });
    } catch {
      return { accepted: false, sandbox: decision.sandbox, reason: "executor_submission_failed" };
    }

    if (!result || result.accepted !== true ||
        result.jobId !== job.id ||
        !["queued", "running"].includes(result.status)) {
      return { accepted: false, sandbox: decision.sandbox, reason: "executor_submission_contract_invalid" };
    }

    return {
      accepted: true,
      sandbox: decision.sandbox,
      jobId: result.jobId,
      status: result.status,
      storage
    };
  }

  async function getJobStatus(sandboxId, jobId) {
    if (typeof sandboxId !== "string" || typeof jobId !== "string" || !jobId.trim()) {
      return { available: false, reason: "job_lookup_invalid" };
    }
    const adapter = adapterRegistry[sandboxId];
    if (!adapter || typeof adapter.getJobStatus !== "function") {
      return { available: false, reason: "sandbox_executor_not_registered" };
    }
    try {
      const result = await adapter.getJobStatus(jobId);
      if (!result || result.jobId !== jobId ||
          !["queued", "running", "succeeded", "failed", "cancelled", "unknown"].includes(result.status)) {
        return { available: false, reason: "executor_job_status_invalid" };
      }
      return { available: true, sandbox: sandboxId, jobId: result.jobId, status: result.status };
    } catch {
      return { available: false, reason: "executor_job_status_unavailable" };
    }
  }

  return Object.freeze({ dispatch, getJobStatus });
}

module.exports = {
  HEALTH_MAX_AGE_MS,
  STORAGE_MAX_AGE_MS,
  FUTURE_CLOCK_SKEW_MS,
  validateHealth,
  normalizeStorageReport,
  createSandboxDispatcher
};
