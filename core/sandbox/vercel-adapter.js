"use strict";

const { evaluateQuota } = require("./quota-policy");

const JOBS = Object.freeze({
  "node-version": Object.freeze({ cmd: "node", args: ["--version"] }),
  "python-version": Object.freeze({ cmd: "python3", args: ["--version"] }),
  "git-version": Object.freeze({ cmd: "git", args: ["--version"] }),
  "npm-version": Object.freeze({ cmd: "npm", args: ["--version"] })
});

function createVercelSandboxAdapter(dependencies = {}) {
  const {
    createSandbox,
    readQuotaSnapshot,
    readUsage,
    recordUsage,
    acquireLease,
    releaseLease,
    isEnabled = () => false,
    now = () => Date.now(),
    uuid = () => crypto.randomUUID()
  } = dependencies;

  async function run(jobId) {
    if (!isEnabled()) {
      return { ok: false, reason: "vercel_sandbox_disabled" };
    }
    if (typeof createSandbox !== "function" ||
        typeof readQuotaSnapshot !== "function" ||
        typeof readUsage !== "function" ||
        typeof recordUsage !== "function" ||
        typeof acquireLease !== "function" ||
        typeof releaseLease !== "function") {
      return { ok: false, reason: "adapter_dependencies_missing" };
    }

    const job = JOBS[jobId];
    if (!job) return { ok: false, reason: "job_not_allowlisted" };

    const lease = await acquireLease({ resource: "vercel-sandbox", ttlSeconds: 2700 });
    if (!lease) return { ok: false, reason: "sandbox_busy" };

    let sandbox;
    let quotaApproved = false;
    let stopError = null;
    let usageRecorded = false;
    let creationAttempted = false;
    const startedAt = now();
    const estimate = {
      activeCpuSeconds: 600,
      memoryGbHours: 2 * (600 / 3600),
      creations: 1,
      dataTransferGb: 0.01,
      snapshotStorageGb: 0
    };

    try {
      const [snapshot, usage] = await Promise.all([readQuotaSnapshot(), readUsage()]);
      const decision = evaluateQuota({
        snapshot,
        usage,
        requested: estimate,
        now: now(),
        maxAgeDays: 35,
        limitPercent: 90
      });
      if (!decision.allowed) {
        return { ok: false, reason: decision.reason, resource: decision.resource };
      }
      quotaApproved = true;

      creationAttempted = true;
      sandbox = await createSandbox({
        resources: { vcpus: 1 },
        timeout: 10 * 60 * 1000,
        networkPolicy: "deny-all",
        persistent: false,
        tags: { app: "motorboy-studio", purpose: "bounded-tool-job" }
      });
      const result = await sandbox.runCommand({
        cmd: job.cmd,
        args: [...job.args],
        cwd: "/vercel/sandbox",
        timeoutMs: 10 * 60 * 1000
      });
      return {
        ok: result.exitCode === 0,
        reason: result.exitCode === 0 ? "completed" : "command_failed",
        exitCode: result.exitCode,
        stdout: typeof result.stdout === "function" ? await result.stdout() : "",
        stderr: typeof result.stderr === "function" ? await result.stderr() : ""
      };
    } finally {
      if (sandbox && typeof sandbox.stop === "function") {
        try {
          await sandbox.stop();
        } catch (error) {
          stopError = error;
        }
      }
      try {
        if (quotaApproved) {
          await recordUsage({
            jobId,
            idempotencyKey: uuid(),
            startedAt,
            finishedAt: now(),
            estimated: estimate,
            actual: sandbox ? {
              activeCpuSeconds: Number.isFinite(sandbox.activeCpuUsageMs) ? sandbox.activeCpuUsageMs / 1000 : null,
              dataTransferGb: sandbox.networkTransfer
                ? (sandbox.networkTransfer.ingress + sandbox.networkTransfer.egress) / (1024 ** 3)
                : null
            } : null,
            stopFailed: Boolean(stopError)
          });
          usageRecorded = true;
        }
      } finally {
        // Keep the lease until its TTL if stop or usage accounting failed.
        if (!creationAttempted || (!stopError && usageRecorded)) await releaseLease(lease);
      }
      if (stopError) throw stopError;
    }
  }

  return Object.freeze({ run, supportedJobs: Object.freeze(Object.keys(JOBS)) });
}

module.exports = { JOBS, createVercelSandboxAdapter };
