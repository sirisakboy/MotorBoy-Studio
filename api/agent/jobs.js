"use strict";

const crypto = require("node:crypto");
const { createAgentStore } = require("../../core/agent/store");
const { prepareConversation, selectTools } = require("../../core/agent/runtime");
const { toolRequiresApproval } = require("../../core/agent/tools");
const {
  authorizeAgentRequest,
  consumeRateLimit,
  sendJson,
  readJsonBody,
  audit
} = require("../../core/agent/http");

function redactJob(job) {
  if (!job || typeof job !== "object") return null;
  const {
    lease_id: _leaseId,
    lease_expires_at: _leaseExpiresAt,
    ...safe
  } = job;
  return safe;
}

function normalizeIdempotencyKey(value) {
  if (value === undefined || value === null || value === "") return crypto.randomUUID();
  if (typeof value !== "string") return null;
  const key = value.trim();
  return /^[A-Za-z0-9._:-]{8,160}$/.test(key) ? key : null;
}

function actorFingerprint(auth) {
  return `${auth.actor}:${auth.tokenFingerprint}`;
}

module.exports = async function agentJobs(req, res) {
  const requestId = crypto.randomUUID();
  const auth = authorizeAgentRequest(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.reason, requestId });
    return;
  }
  const rate = consumeRateLimit(`${auth.tokenFingerprint}:jobs`);
  if (!rate.allowed) {
    sendJson(res, 429, { ok: false, error: "rate_limited", requestId }, {
      "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000)))
    });
    return;
  }
  if (!["GET", "POST", "PATCH"].includes(req.method)) {
    sendJson(res, 405, { ok: false, error: "method_not_allowed", requestId }, { Allow: "GET, POST, PATCH" });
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

  if (req.method === "GET") {
    const url = new URL(req.url, "http://localhost");
    const jobId = url.searchParams.get("id") || "";
    const result = await store.getJob(jobId);
    if (!result.ok) {
      const status = result.reason === "job_not_found" ? 404 : result.reason === "job_id_invalid" ? 400 : 502;
      sendJson(res, status, { ok: false, error: result.reason, requestId });
      return;
    }
    const events = await store.getEvents(jobId);
    sendJson(res, 200, {
      ok: true,
      requestId,
      job: redactJob(result.job),
      events: events.ok ? events.events : []
    });
    return;
  }

  if (req.method === "PATCH") {
    const body = await readJsonBody(req, 8 * 1024);
    if (!body.ok) {
      sendJson(res, body.status, { ok: false, error: body.reason, requestId });
      return;
    }
    if (body.value.action !== "approve" || typeof body.value.id !== "string") {
      sendJson(res, 400, { ok: false, error: "approval_action_and_id_required", requestId });
      return;
    }
    const result = await store.approve(body.value.id, actorFingerprint(auth));
    if (!result.ok) {
      sendJson(res, result.reason === "job_id_invalid" ? 400 : 409, {
        ok: false,
        error: result.reason === "job_id_invalid" ? result.reason : "job_not_awaiting_approval",
        requestId
      });
      return;
    }
    await store.recordAudit({
      actor: actorFingerprint(auth),
      action: "agent.job.approve",
      jobId: result.job.id,
      requestId,
      metadata: { status: result.job.status }
    });
    audit({ requestId, actor: auth.actor, action: "agent.job.approve", jobId: result.job.id });
    sendJson(res, 200, { ok: true, requestId, job: redactJob(result.job) });
    return;
  }

  const body = await readJsonBody(req);
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.reason, requestId });
    return;
  }
  const messages = prepareConversation(body.value.messages);
  if (!messages) {
    sendJson(res, 400, { ok: false, error: "conversation_invalid", requestId });
    return;
  }
  const selection = selectTools(body.value.toolNames);
  if (!selection) {
    sendJson(res, 400, { ok: false, error: "tool_selection_invalid", requestId });
    return;
  }
  const idempotencyKey = normalizeIdempotencyKey(body.value.idempotencyKey);
  if (!idempotencyKey) {
    sendJson(res, 400, { ok: false, error: "idempotency_key_invalid", requestId });
    return;
  }
  const maxAttempts = body.value.maxAttempts === undefined ? 3 : body.value.maxAttempts;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    sendJson(res, 400, { ok: false, error: "max_attempts_invalid", requestId });
    return;
  }
  const requiresApproval = body.value.requiresApproval === true || toolRequiresApproval(selection.names);
  const result = await store.enqueue({
    idempotencyKey,
    request: { messages, toolNames: selection.names },
    requestedBy: actorFingerprint(auth),
    toolNames: selection.names,
    requiresApproval,
    maxAttempts
  });
  if (!result.ok) {
    sendJson(res, 502, { ok: false, error: result.reason, status: result.status, requestId });
    return;
  }
  await store.recordAudit({
    actor: actorFingerprint(auth),
    action: "agent.job.enqueue",
    jobId: result.job.id,
    requestId,
    metadata: {
      toolNames: selection.names,
      requiresApproval,
      maxAttempts
    }
  });
  audit({
    requestId,
    actor: auth.actor,
    action: "agent.job.enqueue",
    jobId: result.job.id,
    requiresApproval,
    tools: selection.names
  });
  sendJson(res, result.job.status === "awaiting_approval" ? 202 : 200, {
    ok: true,
    requestId,
    job: redactJob(result.job)
  });
};

module.exports.redactJob = redactJob;
module.exports.normalizeIdempotencyKey = normalizeIdempotencyKey;
