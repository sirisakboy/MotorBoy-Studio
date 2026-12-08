"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SANDBOX_IDS, selectSandbox } = require("../core/sandbox/router");

const basePolicy = {
  sandboxes: {
    browserLocal: { enabled: true },
    cloudflareDynamicWorkers: { enabled: false, entitlementStatus: "unverified" },
    cloudflareContainers: { enabled: false, entitlementStatus: "unverified" }
  }
};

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

test("incomplete three-sandbox policy fails closed", () => {
  assert.equal(selectSandbox({ name: "task" }, { sandboxes: {} }).allowed, false);
});
