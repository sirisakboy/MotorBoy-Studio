"use strict";

const { evaluateCodespacesQuota } = require("./codespaces-quota");

const SANDBOX_IDS = Object.freeze({
  LOCAL: "browser-local",
  DYNAMIC: "cloudflare-dynamic-workers",
  LINUX: "cloudflare-containers",
  CODESPACES: "github-codespaces"
});

function entitlementReady(config, quotaState) {
  return Boolean(config && config.enabled === true &&
    config.entitlementStatus === "verified" && quotaState &&
    quotaState.verified === true && quotaState.fresh === true &&
    quotaState.available === true);
}

function codespacesQuotaReady(config, quotaState) {
  if (!config || config.enabled !== true ||
      config.entitlementStatus !== "verified" ||
      !quotaState || !quotaState.snapshot) {
    return false;
  }
  return evaluateCodespacesQuota({
    snapshot: quotaState.snapshot,
    requested: quotaState.requested || {}
  }).allowed;
}

function selectLegacySandbox(tool, policy, quotaState) {
  if (tool.requiresLinux !== true) {
    return { allowed: true, sandbox: "browser-local", reason: "existing_sandbox_default" };
  }
  const config = policy && policy.vercelSandbox;
  if (!config || config.enabled !== true) {
    return { allowed: false, sandbox: null, reason: "vercel_sandbox_disabled" };
  }
  if (quotaState.verified !== true || quotaState.fresh !== true) {
    return { allowed: false, sandbox: null, reason: "verified_fresh_quota_required" };
  }
  if (quotaState.available !== true) {
    return { allowed: false, sandbox: null, reason: "quota_guard_blocked" };
  }
  return { allowed: true, sandbox: "vercel-linux", reason: "linux_runtime_required" };
}

function selectSandbox(tool, policy, quotaState = {}) {
  if (!tool || typeof tool !== "object") {
    return { allowed: false, sandbox: null, reason: "tool_metadata_required" };
  }
  const sandboxes = policy && policy.sandboxes;
  if (!sandboxes || typeof sandboxes !== "object") {
    return selectLegacySandbox(tool, policy, quotaState);
  }

  if (tool.requiresCodespaces === true) {
    const codespaces = sandboxes.githubCodespaces;
    if (!codespaces || codespaces.enabled !== true) {
      return { allowed: false, sandbox: null, reason: "github_codespaces_disabled" };
    }
    if (codespaces.entitlementStatus !== "verified") {
      return { allowed: false, sandbox: null, reason: "github_codespaces_entitlement_or_quota_unverified" };
    }
    const decision = evaluateCodespacesQuota({
      snapshot: quotaState.githubCodespaces && quotaState.githubCodespaces.snapshot,
      requested: quotaState.githubCodespaces && quotaState.githubCodespaces.requested || {}
    });
    if (!decision.allowed) {
      return {
        allowed: false,
        sandbox: null,
        reason: "github_codespaces_quota_blocked",
        quotaReason: decision.reason,
        resource: decision.resource
      };
    }
    return { allowed: true, sandbox: SANDBOX_IDS.CODESPACES, reason: "github_cloud_dev_environment_required" };
  }

  if (tool.requiresLinux === true) {
    const linux = sandboxes.cloudflareContainers;
    if (!linux || linux.enabled !== true) {
      return { allowed: false, sandbox: null, reason: "cloudflare_containers_disabled" };
    }
    if (!entitlementReady(linux, quotaState.containers)) {
      return { allowed: false, sandbox: null, reason: "cloudflare_containers_entitlement_or_quota_unverified" };
    }
    return { allowed: true, sandbox: SANDBOX_IDS.LINUX, reason: "linux_runtime_required" };
  }

  if (tool.requiresIsolatedJs === true) {
    const dynamic = sandboxes.cloudflareDynamicWorkers;
    if (!dynamic || dynamic.enabled !== true) {
      return { allowed: false, sandbox: null, reason: "cloudflare_dynamic_workers_disabled" };
    }
    if (!entitlementReady(dynamic, quotaState.dynamicWorkers)) {
      return { allowed: false, sandbox: null, reason: "cloudflare_dynamic_workers_entitlement_or_quota_unverified" };
    }
    return { allowed: true, sandbox: SANDBOX_IDS.DYNAMIC, reason: "isolated_js_runtime_required" };
  }

  const local = sandboxes.browserLocal;
  if (!local || local.enabled !== true) {
    return { allowed: false, sandbox: null, reason: "browser_local_disabled" };
  }
  return { allowed: true, sandbox: SANDBOX_IDS.LOCAL, reason: "local_default" };
}

module.exports = { SANDBOX_IDS, selectSandbox, codespacesQuotaReady };
