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

function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.status !== "verified" || !snapshot.limits) {
    return { valid: false, reason: "quota_snapshot_unverified" };
  }
  if (!snapshot.verifiedAt || !Number.isFinite(Date.parse(snapshot.verifiedAt))) {
    return { valid: false, reason: "quota_snapshot_missing_timestamp" };
  }
  if (typeof snapshot.sourceUrl !== "string" || !/^https:\/\//i.test(snapshot.sourceUrl)) {
    return { valid: false, reason: "quota_snapshot_source_missing" };
  }
  const periodStart = Date.parse(snapshot.periodStart);
  const periodEnd = Date.parse(snapshot.periodEnd);
  if (!Number.isFinite(periodStart) || !Number.isFinite(periodEnd) || periodEnd <= periodStart) {
    return { valid: false, reason: "quota_snapshot_period_invalid" };
  }
  for (const key of RESOURCE_KEYS) {
    if (!finiteNonNegative(snapshot.limits[key]) || snapshot.limits[key] === 0) {
      return { valid: false, reason: "quota_limit_missing_or_invalid", resource: key };
    }
  }
  return { valid: true };
}

function isSnapshotStale(snapshot, now = Date.now(), maxAgeDays = 35) {
  if (!snapshot || !snapshot.verifiedAt) return true;
  const verifiedAt = Date.parse(snapshot.verifiedAt);
  if (!Number.isFinite(verifiedAt)) return true;
  return now - verifiedAt > maxAgeDays * 86400000;
}

function calculateCaps(snapshot, limitPercent = 90) {
  const validation = validateSnapshot(snapshot);
  if (!validation.valid) return { ...validation, caps: null };
  if (!finiteNonNegative(limitPercent) || limitPercent <= 0 || limitPercent > 90) {
    return { valid: false, reason: "unsafe_limit_percent", caps: null };
  }
  const factor = limitPercent / 100;
  const caps = {};
  for (const key of RESOURCE_KEYS) caps[key] = snapshot.limits[key] * factor;
  return { valid: true, limitPercent, reservePercent: 100 - limitPercent, caps };
}

function evaluateQuota({ snapshot, usage, requested, now = Date.now(), maxAgeDays = 35, limitPercent = 90 }) {
  const validation = validateSnapshot(snapshot);
  if (!validation.valid) return { allowed: false, reason: validation.reason };
  if (isSnapshotStale(snapshot, now, maxAgeDays)) {
    return { allowed: false, reason: "quota_snapshot_stale" };
  }
  const calculated = calculateCaps(snapshot, limitPercent);
  if (!calculated.valid) return { allowed: false, reason: calculated.reason };

  for (const key of RESOURCE_KEYS) {
    const current = usage && usage[key] !== undefined ? usage[key] : 0;
    const next = requested && requested[key] !== undefined ? requested[key] : 0;
    if (!finiteNonNegative(current) || !finiteNonNegative(next)) {
      return { allowed: false, reason: "invalid_usage_estimate", resource: key };
    }
    if (current + next > calculated.caps[key]) {
      return { allowed: false, reason: "quota_limit_would_be_exceeded", resource: key, cap: calculated.caps[key] };
    }
  }
  return { allowed: true, caps: calculated.caps, reservePercent: calculated.reservePercent };
}

module.exports = { RESOURCE_KEYS, validateSnapshot, isSnapshotStale, calculateCaps, evaluateQuota };
