"use strict";

const crypto = require("node:crypto");
const { createModelProvider } = require("../../core/agent/provider");
const { createAgentRuntime } = require("../../core/agent/runtime");
const { createAgentStore } = require("../../core/agent/store");
const {
  authorizeWorkerRequest,
  requestOidcToken,
  sendJson,
  audit
} = require("../../core/agent/http");

const RETRYABLE_REASONS = new Set([
  "provider_request_aborted",
  "provider_network_error",
  "provider_response_too_large",
  "provider_response_invalid",
  "provider_empty_response",
  "store_request_aborted",
  "store_network_error",
  "store_response_too_large",
  "store_response_invalid"
]);

function retryableFailure(result) {
  if (!result || result.ok) return false;
  if (RETRYABLE_REASONS.has(result.reason)) return true;
  if (result.reason === "provider_http_error") {
    return result.status === 408 || result.status === 409 || result.status === 429 || result.status >= 500;
  }
  return false;
}

module.exports = async function agentWorker(req, res) {
  const requestId = crypto.randomUUID();
  const auth = authorizeWorkerRequest(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.reason, requestId });
    return;
  }
  if (!["GET", "POST"].includes(req.method)) {
    sendJson(res, 405, { ok: false, error: "method_not_allowed", requestId }, { Allow: "GET, POST" });
    return;
  }

  const store = createAgentStore();
  if (!store.status.configured) {
    sendJson(res, 503, {
      ok: false,
      error: "agent_store_not_configured",
      missing: store.status.missing,
      requestId
    });
    return;
  }

  const workerId = `vercel-${process.env.VERCEL_REGION || "local"}-${crypto.randomUUID()}`;
  const claim = await store.claim(workerId, { limit: 1, leaseSeconds: 240 });
  if (!claim.ok) {
    sendJson(res, 502, { ok: false, error: claim.reason, requestId });
    return;
  }
  if (claim.jobs.length === 0) {
    sendJson(res, 200, { ok: true, requestId, processed: 0, status: "idle" });
    return;
  }

  const job = claim.jobs[0];
  const startedAt = Date.now();
  const provider = createModelProvider({ oidcToken: requestOidcToken(req) });
  const runtime = createAgentRuntime({ provider });
  let outcome;
  try {
    outcome = await runtime.run({
      messages: job.request && job.request.messages,
      toolNames: Array.isArray(job.tool_names) ? job.tool_names : []
    });
  } catch {
    outcome = { ok: false, reason: "agent_runtime_exception", trace: [] };
  }

  await store.appendEvent(job.id, "agent_run", {
    ok: outcome.ok,
    reason: outcome.ok ? null : outcome.reason,
    trace: Array.isArray(outcome.trace) ? outcome.trace : [],
    steps: outcome.steps || 0,
    durationMs: Date.now() - startedAt
  });

  if (outcome.ok) {
    const stored = await store.complete(job.id, job.lease_id, {
      ok: true,
      message: outcome.message,
      trace: outcome.trace,
      usage: outcome.usage,
      steps: outcome.steps,
      provider: provider.status.provider,
      model: provider.status.model,
      completedAt: new Date().toISOString()
    });
    if (!stored.ok) {
      sendJson(res, 502, { ok: false, error: stored.reason, requestId, jobId: job.id });
      return;
    }
    await store.recordAudit({
      actor: auth.actor,
      action: "agent.job.succeeded",
      jobId: job.id,
      requestId,
      metadata: {
        tools: (outcome.trace || []).map((entry) => entry.tool),
        steps: outcome.steps,
        durationMs: Date.now() - startedAt
      }
    });
    audit({
      requestId,
      actor: auth.actor,
      action: "agent.job.succeeded",
      jobId: job.id,
      durationMs: Date.now() - startedAt,
      tools: (outcome.trace || []).map((entry) => entry.tool)
    });
    sendJson(res, 200, {
      ok: true,
      requestId,
      processed: 1,
      job: { id: job.id, status: "succeeded" }
    });
    return;
  }

  const retryable = retryableFailure(outcome);
  const failed = await store.fail(job.id, job.lease_id, outcome.reason || "agent_failed", retryable);
  if (!failed.ok) {
    sendJson(res, 502, { ok: false, error: failed.reason, requestId, jobId: job.id });
    return;
  }
  await store.recordAudit({
    actor: auth.actor,
    action: retryable ? "agent.job.retry_scheduled" : "agent.job.failed",
    jobId: job.id,
    requestId,
    metadata: {
      reason: outcome.reason,
      status: failed.job.status,
      attempts: failed.job.attempts,
      durationMs: Date.now() - startedAt
    }
  });
  audit({
    requestId,
    actor: auth.actor,
    action: retryable ? "agent.job.retry_scheduled" : "agent.job.failed",
    jobId: job.id,
    reason: outcome.reason,
    attempts: failed.job.attempts
  });
  sendJson(res, 200, {
    ok: false,
    requestId,
    processed: 1,
    retryable,
    job: {
      id: job.id,
      status: failed.job.status,
      attempts: failed.job.attempts
    }
  });
};

module.exports.retryableFailure = retryableFailure;
