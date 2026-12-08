"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SANDBOX_IDS, selectSandbox } = require("../core/sandbox/router");

const basePolicy = {
  sandboxes: {
    browserLocal: { enabled: true },
    cloudflareDynamicWorkers: { enabled: false, entitlementStatus: "unverified" },
    cloudflareContainers: { enabled: false, entitlementStatus: "unverified" },
    githubCodespaces: { enabled: true, entitlementStatus: "unverified" }
  }
};

function codespacesSnapshot(overrides = {}) {
  const now = Date.now();
  const cycleStart = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1));
  const cycleEnd = new Date(Date.UTC(cycleStart.getUTCFullYear(), cycleStart.getUTCMonth() + 1, 1));
  return {
    status: "verified",
    provider: "github-codespaces",
    plan: "github-free-personal",
    accountScope: "personal",
    accountOwnerVerified: true,
    sourceUrl: "https://github.com/settings/billing",
    verifiedAt: new Date(now - 60_000).toISOString(),
    periodStart: cycleStart.toISOString(),
    periodEnd: cycleEnd.toISOString(),
    limits: { computeCoreHours: 120, storageGbMonth: 15 },
    usage: { computeCoreHours: 10, storageGbMonth: 2 },
    ...overrides
  };
}

test("ordinary tools use Browser Local by default", () => {
  assert.deepEqual(
    selectSandbox({ name: "html-preview" }, basePolicy),
    { allowed: true, sandbox: SANDBOX_IDS.LOCAL, reason: "local_default" }
  );
});

test("isolated JavaScript jobs fail closed while Dynamic Workers are disabled", () => {
  const result = selectSandbox({ requiresIsolatedJs: true }, basePolicy);
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "cloudflare_dynamic_workers_disabled");
});

test("Linux jobs fail closed while Cloudflare Containers are disabled", () => {
  const result = selectSandbox({ requiresLinux: true }, basePolicy);
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "cloudflare_containers_disabled");
});

test("enabled Dynamic Workers still require verified entitlement and fresh quota", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.cloudflareDynamicWorkers = {
    enabled: true,
    entitlementStatus: "unverified"
  };
  const result = selectSandbox({ requiresIsolatedJs: true }, policy, {
    dynamicWorkers: { verified: true, fresh: true, available: true }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "cloudflare_dynamic_workers_entitlement_or_quota_unverified");
});

test("Dynamic Workers route only after entitlement and quota are verified", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.cloudflareDynamicWorkers = {
    enabled: true,
    entitlementStatus: "verified"
  };
  const result = selectSandbox({ requiresIsolatedJs: true }, policy, {
    dynamicWorkers: { verified: true, fresh: true, available: true }
  });
  assert.equal(result.allowed, true);
  assert.equal(result.sandbox, SANDBOX_IDS.DYNAMIC);
});

test("Linux Container jobs route only after entitlement and quota are verified", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.cloudflareContainers = {
    enabled: true,
    entitlementStatus: "verified"
  };
  const result = selectSandbox({ requiresLinux: true }, policy, {
    containers: { verified: true, fresh: true, available: true }
  });
  assert.equal(result.allowed, true);
  assert.equal(result.sandbox, SANDBOX_IDS.LINUX);
});

test("GitHub Codespaces blocks until personal-account entitlement and quota snapshot are verified", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.githubCodespaces.entitlementStatus = "verified";
  const result = selectSandbox({ requiresCodespaces: true }, policy, {
    githubCodespaces: { verified: true, fresh: true, available: true, computeAvailable: true, storageAvailable: true }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.quotaReason, "codespaces_snapshot_unverified");
});

test("GitHub Codespaces routes only after the evaluator approves both quota dimensions", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.githubCodespaces.entitlementStatus = "verified";
  const result = selectSandbox({ requiresCodespaces: true }, policy, {
    githubCodespaces: { snapshot: codespacesSnapshot(), requested: { computeCoreHours: 1, storageGbMonth: 0.1 } }
  });
  assert.equal(result.allowed, true);
  assert.equal(result.sandbox, SANDBOX_IDS.CODESPACES);
});

test("GitHub Codespaces blocks at the compute 90 percent cap", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.githubCodespaces.entitlementStatus = "verified";
  const result = selectSandbox({ requiresCodespaces: true }, policy, {
    githubCodespaces: { snapshot: codespacesSnapshot({ usage: { computeCoreHours: 108, storageGbMonth: 2 } }) }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.quotaReason, "codespaces_resource_cap_reached");
  assert.equal(result.resource, "computeCoreHours");
});

test("GitHub Codespaces blocks at the storage 90 percent cap", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.githubCodespaces.entitlementStatus = "verified";
  const result = selectSandbox({ requiresCodespaces: true }, policy, {
    githubCodespaces: { snapshot: codespacesSnapshot({ usage: { computeCoreHours: 10, storageGbMonth: 13.5 } }) }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.resource, "storageGbMonth");
});

test("GitHub Codespaces blocks stale snapshots even when legacy readiness booleans claim ready", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.githubCodespaces.entitlementStatus = "verified";
  const result = selectSandbox({ requiresCodespaces: true }, policy, {
    githubCodespaces: {
      verified: true,
      fresh: true,
      available: true,
      computeAvailable: true,
      storageAvailable: true,
      snapshot: codespacesSnapshot({ verifiedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() })
    }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.quotaReason, "codespaces_snapshot_stale");
});

test("GitHub Codespaces blocks organization-owned accounts", () => {
  const policy = structuredClone(basePolicy);
  policy.sandboxes.githubCodespaces.entitlementStatus = "verified";
  const result = selectSandbox({ requiresCodespaces: true }, policy, {
    githubCodespaces: { snapshot: codespacesSnapshot({ accountScope: "organization" }) }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.quotaReason, "codespaces_personal_free_account_required");
});

test("incomplete four-sandbox policy fails closed", () => {
  assert.equal(selectSandbox({ name: "task" }, { sandboxes: {} }).allowed, false);
});
