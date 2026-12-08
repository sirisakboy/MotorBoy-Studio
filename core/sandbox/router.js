"use strict";

function selectSandbox(tool, policy, quotaState = {}) {
  if (!tool || typeof tool !== "object") {
    return { allowed: false, sandbox: null, reason: "tool_metadata_required" };
  }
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

module.exports = { selectSandbox };
