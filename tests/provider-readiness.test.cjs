"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { selectSandbox } = require("../core/sandbox/router");

const policy = JSON.parse(fs.readFileSync(path.join(__dirname, "../core/sandbox/policy.json"), "utf8"));

test("provider triage leaves Browser Local as the only enabled execution provider", () => {
  const enabled = Object.entries(policy.sandboxes)
    .filter(([, config]) => config.enabled === true)
    .map(([name]) => name);
  assert.deepEqual(enabled, ["browserLocal"]);
  assert.deepEqual(policy.activeExecutionProviders, ["browser-local"]);
  assert.equal(policy.legacyProviders.vercelSandbox.enabled, false);
});

test("pruned providers fail closed even when callers supply optimistic readiness", () => {
  const ready = { verified: true, fresh: true, available: true };
  const linux = selectSandbox({ requiresLinux: true }, policy, { containers: ready, githubCodespaces: ready });
  const codespaces = selectSandbox({ requiresCodespaces: true }, policy, { githubCodespaces: ready });
  const isolatedJs = selectSandbox({ requiresIsolatedJs: true }, policy, { dynamicWorkers: ready });
  assert.deepEqual(linux, { allowed: false, sandbox: null, reason: "cloudflare_containers_disabled" });
  assert.deepEqual(codespaces, { allowed: false, sandbox: null, reason: "github_codespaces_disabled" });
  assert.deepEqual(isolatedJs, { allowed: false, sandbox: null, reason: "cloudflare_dynamic_workers_disabled" });
});
