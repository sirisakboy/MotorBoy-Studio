"use strict";

const FREE_LIMITS = Object.freeze({
  computeCoreHours: 120,
  storageGbMonth: 15
});
const RESOURCE_KEYS = Object.freeze(Object.keys(FREE_LIMITS));

function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function evaluateCodespacesQuota({
  snapshot,
  requested = {},
  now = Date.now(),
  maxAgeHours = 24,
  limitPercent = 90
} = {}) {
  const deny = (reason, resource) => ({
    allowed: false,
    reason,
    ...(resource ? { resource } : {})
  });

  if (!snapshot || snapshot.status !== "verified" ||
      snapshot.provider !== "github-codespaces") {
    return deny("codespaces_snapshot_unverified");
  }
  if (snapshot.plan !== "github-free-personal" ||
      snapshot.accountScope !== "personal" ||
      snapshot.accountOwnerVerified !== true) {
    return deny("codespaces_personal_free_account_required");
  }
  if (typeof snapshot.sourceUrl !== "string" ||
      !/^https:\/\//i.test(snapshot.sourceUrl)) {
    return deny("codespaces_verified_source_required");
  }
  if (!validTimestamp(snapshot.verifiedAt) ||
      !validTimestamp(snapshot.periodStart) ||
      !validTimestamp(snapshot.periodEnd)) {
    return deny("codespaces_snapshot_timestamps_invalid");
  }
  const verifiedAt = Date.parse(snapshot.verifiedAt);
  const periodStart = Date.parse(snapshot.periodStart);
  const periodEnd = Date.parse(snapshot.periodEnd);
  if (periodEnd <= periodStart || now < periodStart || now >= periodEnd) {
    return deny("codespaces_billing_cycle_invalid_or_inactive");
  }
  if (verifiedAt > now + 5 * 60 * 1000 ||
      now - verifiedAt > maxAgeHours * 60 * 60 * 1000) {
    return deny("codespaces_snapshot_stale");
  }
  if (!Number.isFinite(limitPercent) || limitPercent <= 0 || limitPercent > 90) {
    return deny("codespaces_unsafe_limit_percent");
  }

  const limits = snapshot.limits;
  const usage = snapshot.usage;
  if (!limits || !usage) return deny("codespaces_usage_dimensions_missing");

  for (const key of RESOURCE_KEYS) {
    if (limits[key] !== FREE_LIMITS[key]) {
      return deny("codespaces_reference_limit_mismatch", key);
    }
    if (!finiteNonNegative(usage[key])) {
      return deny("codespaces_usage_missing_or_invalid", key);
    }
    const requestedValue = requested[key] === undefined ? 0 : requested[key];
    if (!finiteNonNegative(requestedValue)) {
      return deny("codespaces_request_invalid", key);
    }
    const cap = FREE_LIMITS[key] * limitPercent / 100;
    if (usage[key] + requestedValue >= cap) {
      return {
        ...deny("codespaces_resource_cap_reached", key),
        used: usage[key],
        requested: requestedValue,
        cap
      };
    }
  }

  return {
    allowed: true,
    reason: "codespaces_within_independent_free_caps",
    caps: {
      computeCoreHours: FREE_LIMITS.computeCoreHours * limitPercent / 100,
      storageGbMonth: FREE_LIMITS.storageGbMonth * limitPercent / 100
    },
    remainingBeforeRequest: {
      computeCoreHours: FREE_LIMITS.computeCoreHours * limitPercent / 100 - usage.computeCoreHours,
      storageGbMonth: FREE_LIMITS.storageGbMonth * limitPercent / 100 - usage.storageGbMonth
    }
  };
}

module.exports = { FREE_LIMITS, RESOURCE_KEYS, evaluateCodespacesQuota };
