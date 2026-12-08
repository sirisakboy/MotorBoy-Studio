"use strict";

const { randomUUID } = require("node:crypto");

const JOBS = Object.freeze({
  "node-version": Object.freeze({ cmd: "node", args: ["--version"] }),
  "python-version": Object.freeze({ cmd: "python3", args: ["--version"] }),
  "git-version": Object.freeze({ cmd: "git", args: ["--version"] }),
  "npm-version": Object.freeze({ cmd: "npm", args: ["--version"] })
});

function createVercelSandboxAdapter(dependencies = {}) {
  const {
    createSandbox,
    controlPlane,
    isEnabled = () => false,
    now = () => Date.now(),
    makeReservationId = randomUUID
  } = dependencies;

  async function run(jobId) {
    if (!isEnabled()) return { ok: false, reason: "vercel_sandbox_disabled" };
    if (typeof createSandbox !== "function" ||
        !controlPlane ||
        typeof controlPlane.acquireLease !== "function" ||
        typeof controlPlane.releaseLease !== "function" ||
        typeof controlPlane.reserveUsage !== "function" ||
        typeof controlPlane.commitUsage !== "function") {
      return { ok: false, reason: "adapter_dependencies_missing" };
    }

    const job = JOBS[jobId];
    if (!job) return { ok: false, reason: "job_not_allowlisted" };

    let lease = null;
    let sandbox;
    let reservationId = null;
    let reserved = false;
    let creationAttempted = false;
    let reservationOutcomeUnknown = false;
    let stopError = null;
    let stopSucceeded = false;
    let usageRecorded = false;
    const startedAt = now();
    const estimate = {
      activeCpuSeconds: 600,
      memoryGbHours: 2 * (600 / 3600),
      creations: 1,
      dataTransferGb: 0.01,
      snapshotStorageGb: 0,
      driveStorageGb: 0,
      driveReadsGb: 0,
      driveWritesGb: 0
    };

    try {
      let acquired;
      try {
        acquired = await controlPlane.acquireLease({ ttlSeconds: 2700 });
      } catch (error) {
        if (error && error.status === 409) return { ok: false, reason: error.code || "sandbox_busy" };
        throw error;
      }
      if (!acquired || acquired.ok !== true || !acquired.lease || !acquired.lease.leaseId) {
        return { ok: false, reason: (acquired && acquired.error) || "sandbox_busy" };
      }
      lease = acquired.lease;

      reservationId = makeReservationId();
      let reservation;
      try {
        reservation = await controlPlane.reserveUsage({
          reservationId,
          jobId,
          leaseId: lease.leaseId,
          requested: estimate
        });
      } catch (error) {
        if (error && error.status === 409) {
          return { ok: false, reason: error.code || "quota_reservation_rejected", resource: error.resource };
        }
        reservationOutcomeUnknown = true;
        throw error;
      }
      if (!reservation || reservation.ok !== true) {
        return { ok: false, reason: (reservation && reservation.error) || "quota_reservation_rejected" };
      }
      reserved = true;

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
          stopSucceeded = true;
        } catch (error) {
          stopError = error;
        }
      }

      try {
        if (reserved) {
          await controlPlane.commitUsage({
            reservationId,
            actual: sandbox ? {
              activeCpuSeconds: Number.isFinite(sandbox.activeCpuUsageMs) ? sandbox.activeCpuUsageMs / 1000 : null,
              dataTransferGb: sandbox.networkTransfer &&
                Number.isFinite(sandbox.networkTransfer.ingress) &&
                Number.isFinite(sandbox.networkTransfer.egress)
                ? (sandbox.networkTransfer.ingress + sandbox.networkTransfer.egress) / (1024 ** 3)
                : null
            } : {}
          });
          usageRecorded = true;
        }
      } finally {
        // Retain the lease after ambiguous reservation, VM creation, stop, or accounting failures.
        if (lease && !reservationOutcomeUnknown &&
            (!creationAttempted || (sandbox && stopSucceeded && !stopError && usageRecorded))) {
          await controlPlane.releaseLease(lease.leaseId);
        }
      }
      if (stopError) throw stopError;
    }
  }

  return Object.freeze({ run, supportedJobs: Object.freeze(Object.keys(JOBS)) });
}

module.exports = { JOBS, createVercelSandboxAdapter };
