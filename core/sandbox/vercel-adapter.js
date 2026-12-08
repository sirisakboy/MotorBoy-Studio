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
    isEnabled = () => false,
    now = () => Date.now()
  } = dependencies;

  async function run(jobId) {
    if (!isEnabled()) {
      return { ok: false, reason: "vercel_sandbox_disabled" };
    }
    if (typeof createSandbox !== "function" ||
        typeof readQuotaSnapshot !== "function" ||
        typeof readUsage !== "function" ||
        typeof recordUsage !== "function") {
      return { ok: false, reason: "adapter_dependencies_missing" };
    }

    const job = JOBS[jobId];
    if (!job) return { ok: false, reason: "job_not_allowlisted" };

    const [snapshot, usage] = await Promise.all([readQuotaSnapshot(), readUsage()]);
    if (!snapshot || snapshot.status !== "verified") {
      return { ok: false, reason: "quota_snapshot_unverified" };
    }

    const estimate = {
      activeCpuSeconds: 600,
      memoryGbHours: 2 / 3600 * 10,
      creations: 1,
      dataTransferGb: 0.01,
      snapshotStorageGb: 0
    };
    const decision = evaluateQuota({
      snapshot,
      usage,
      requested: estimate,
      now: now(),
      maxAgeDays: 35,
      limitPercent: 90
    });
    if (!decision.allowed) return { ok: false, reason: decision.reason, resource: decision.resource };

    let sandbox;
    let result;
    let stopError = null;
    const startedAt = now();

    try {
      sandbox = await createSandbox({
        resources: { vcpus: 1 },
        timeout: 10 * 60 * 1000,
        networkPolicy: "deny-all",
        persistent: false,
        tags: { app: "motorboy-studio", purpose: "bounded-tool-job" }
      });
      result = await sandbox.runCommand({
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
      await recordUsage({
        jobId,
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
    }
  }

  return Object.freeze({ run, supportedJobs: Object.freeze(Object.keys(JOBS)) });
}

module.exports = { JOBS, createVercelSandboxAdapter };
