"use strict";

const RESOURCE_KEYS = Object.freeze([
  "activeCpuSeconds",
  "memoryGbHours",
  "creations",
  "dataTransferGb",
  "snapshotStorageGb",
  "driveStorageGb",
  "driveReadsGb",
  "driveWritesGb"
]);

function requiredMethod(target, method, label) {
  if (!target || typeof target[method] !== "function") {
    throw new TypeError(label + " must implement " + method + "()");
  }
}

function toFiniteNonNegative(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

function toIsoTimestamp(value, fallback) {
  const date = value === undefined || value === null ? new Date(fallback) :
    typeof value === "number" ? new Date(value) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("usage timestamps must be valid");
  return date.toISOString();
}

function normalizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") throw new TypeError("quota snapshot is required");
  if (snapshot.status !== "verified") throw new TypeError("only verified quota snapshots may be stored");
  if (!snapshot.verifiedAt || !Number.isFinite(Date.parse(snapshot.verifiedAt))) {
    throw new TypeError("verifiedAt must be a valid timestamp");
  }
  if (typeof snapshot.sourceUrl !== "string" || !/^https:\/\//i.test(snapshot.sourceUrl)) {
    throw new TypeError("sourceUrl must be HTTPS");
  }
  if (!Number.isFinite(Date.parse(snapshot.periodStart)) ||
      !Number.isFinite(Date.parse(snapshot.periodEnd)) ||
      Date.parse(snapshot.periodEnd) <= Date.parse(snapshot.periodStart)) {
    throw new TypeError("quota period is invalid");
  }
  const limits = {};
  for (const key of RESOURCE_KEYS) {
    const value = snapshot.limits && snapshot.limits[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      throw new TypeError("missing or invalid quota limit: " + key);
    }
    limits[key] = value;
  }
  return { ...snapshot, limits };
}

function createD1SandboxStore(db, options = {}) {
  requiredMethod(db, "prepare", "D1 binding");
  const now = options.now || (() => new Date().toISOString());
  const uuid = options.uuid || (() => crypto.randomUUID());

  async function saveQuotaSnapshot(input) {
    const snapshot = normalizeSnapshot(input);
    const id = uuid();
    await db.prepare(
      "INSERT INTO sandbox_quota_snapshots (id, status, verified_at, source_url, period_start, period_end, limits_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      id,
      snapshot.status,
      snapshot.verifiedAt,
      snapshot.sourceUrl,
      snapshot.periodStart,
      snapshot.periodEnd,
      JSON.stringify(snapshot.limits),
      now()
    ).run();
    return { id, ...snapshot };
  }

  async function readQuotaSnapshot() {
    const row = await db.prepare(
      "SELECT status, verified_at, source_url, period_start, period_end, limits_json FROM sandbox_quota_snapshots ORDER BY created_at DESC LIMIT 1"
    ).first();
    if (!row) return { status: "unverified" };
    let limits;
    try {
      limits = JSON.parse(row.limits_json);
    } catch {
      return { status: "unverified" };
    }
    return {
      status: row.status,
      verifiedAt: row.verified_at,
      sourceUrl: row.source_url,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      limits
    };
  }

  async function recordUsage(entry) {
    if (!entry || typeof entry.idempotencyKey !== "string" || !entry.idempotencyKey.trim()) {
      throw new TypeError("usage idempotencyKey is required");
    }
    if (typeof entry.jobId !== "string" || !entry.jobId.trim()) {
      throw new TypeError("usage jobId is required");
    }
    const values = {};
    for (const key of RESOURCE_KEYS) {
      const estimated = toFiniteNonNegative(entry.estimated && entry.estimated[key]);
      const actual = entry.actual && entry.actual[key];
      values[key] = typeof actual === "number" && Number.isFinite(actual) && actual >= 0
        ? Math.max(estimated, actual)
        : estimated;
    }
    await db.prepare(
      "INSERT INTO sandbox_usage_records (id, idempotency_key, job_id, started_at, finished_at, active_cpu_seconds, memory_gb_hours, creations, data_transfer_gb, snapshot_storage_gb, drive_storage_gb, drive_reads_gb, drive_writes_gb, stop_failed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(
      uuid(),
      entry.idempotencyKey,
      entry.jobId,
      toIsoTimestamp(entry.startedAt, now()),
      toIsoTimestamp(entry.finishedAt, now()),
      values.activeCpuSeconds,
      values.memoryGbHours,
      values.creations,
      values.dataTransferGb,
      values.snapshotStorageGb,
      values.driveStorageGb,
      values.driveReadsGb,
      values.driveWritesGb,
      entry.stopFailed === true ? 1 : 0,
      now()
    ).run();
    return { recorded: true, idempotencyKey: entry.idempotencyKey, values };
  }

  async function readUsage(period = {}) {
    const start = period.periodStart;
    const end = period.periodEnd;
    if (!start || !end || !Number.isFinite(Date.parse(start)) ||
        !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
      throw new TypeError("valid periodStart and periodEnd are required");
    }
    const monthly = await db.prepare(
      "SELECT COALESCE(SUM(active_cpu_seconds), 0) AS active_cpu_seconds, COALESCE(SUM(memory_gb_hours), 0) AS memory_gb_hours, COALESCE(SUM(creations), 0) AS creations, COALESCE(SUM(data_transfer_gb), 0) AS data_transfer_gb, COALESCE(SUM(drive_reads_gb), 0) AS drive_reads_gb, COALESCE(SUM(drive_writes_gb), 0) AS drive_writes_gb FROM sandbox_usage_records WHERE started_at >= ? AND started_at < ?"
    ).bind(start, end).first();
    const lifetime = await db.prepare(
      "SELECT COALESCE(SUM(snapshot_storage_gb), 0) AS snapshot_storage_gb, COALESCE(SUM(drive_storage_gb), 0) AS drive_storage_gb FROM sandbox_usage_records"
    ).first();
    return {
      activeCpuSeconds: Number(monthly.active_cpu_seconds) || 0,
      memoryGbHours: Number(monthly.memory_gb_hours) || 0,
      creations: Number(monthly.creations) || 0,
      dataTransferGb: Number(monthly.data_transfer_gb) || 0,
      snapshotStorageGb: Number(lifetime.snapshot_storage_gb) || 0,
      driveStorageGb: Number(lifetime.drive_storage_gb) || 0,
      driveReadsGb: Number(monthly.drive_reads_gb) || 0,
      driveWritesGb: Number(monthly.drive_writes_gb) || 0
    };
  }

  return Object.freeze({ saveQuotaSnapshot, readQuotaSnapshot, recordUsage, readUsage });
}

function createDurableLeaseClient(namespace, options = {}) {
  requiredMethod(namespace, "getByName", "Durable Object namespace");
  const objectName = options.objectName || "motorboy-vercel-sandbox";
  const uuid = options.uuid || (() => crypto.randomUUID());
  const stub = namespace.getByName(objectName);

  return Object.freeze({
    async acquireLease({ resource, ttlSeconds }) {
      if (typeof resource !== "string" || !resource || !Number.isInteger(ttlSeconds) || ttlSeconds < 1) {
        throw new TypeError("resource and positive ttlSeconds are required");
      }
      const leaseId = uuid();
      const acquired = await stub.acquireLease({ leaseId, resource, ttlSeconds });
      return acquired ? { leaseId, resource } : null;
    },
    async releaseLease(lease) {
      if (!lease || typeof lease.leaseId !== "string") throw new TypeError("valid lease is required");
      return stub.releaseLease({ leaseId: lease.leaseId });
    }
  });
}

function createCloudflareSandboxDependencies(env, options = {}) {
  if (!env || !env.SANDBOX_DB || !env.SANDBOX_LEASES) {
    throw new TypeError("SANDBOX_DB and SANDBOX_LEASES bindings are required");
  }
  const store = createD1SandboxStore(env.SANDBOX_DB, options);
  const leases = createDurableLeaseClient(env.SANDBOX_LEASES, options);
  return Object.freeze({
    readQuotaSnapshot: store.readQuotaSnapshot,
    saveQuotaSnapshot: store.saveQuotaSnapshot,
    recordUsage: store.recordUsage,
    readUsage: async () => {
      const snapshot = await store.readQuotaSnapshot();
      if (!snapshot.periodStart || !snapshot.periodEnd) return {};
      return store.readUsage({ periodStart: snapshot.periodStart, periodEnd: snapshot.periodEnd });
    },
    acquireLease: leases.acquireLease,
    releaseLease: leases.releaseLease
  });
}

module.exports = {
  RESOURCE_KEYS,
  normalizeSnapshot,
  toIsoTimestamp,
  createD1SandboxStore,
  createDurableLeaseClient,
  createCloudflareSandboxDependencies
};
