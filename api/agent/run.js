"use strict";

const crypto = require("node:crypto");
const { createModelProvider } = require("../../core/agent/provider");
const { createAgentRuntime } = require("../../core/agent/runtime");
const { TOOL_DEFINITIONS } = require("../../core/agent/tools");
const {
  authorizeAgentRequest,
  consumeRateLimit,
  sendJson,
  readJsonBody,
  requestOidcToken,
  audit
} = require("../../core/agent/http");

const FAILURE_STATUS = Object.freeze({
  provider_not_configured: 503,
  provider_fetch_unavailable: 503,
  conversation_invalid: 400,
  tool_selection_invalid: 400,
  provider_messages_invalid: 400,
  provider_request_too_large: 413,
  provider_request_aborted: 504,
  provider_network_error: 502,
  provider_redirect_blocked: 502,
  provider_http_error: 502,
  provider_response_too_large: 502,
  provider_response_invalid: 502,
  provider_empty_response: 502,
  agent_step_limit_reached: 422
});

module.exports = async function agentRun(req, res) {
  const requestId = crypto.randomUUID();
  const startedAt = Date.now();
  const auth = authorizeAgentRequest(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.reason, requestId });
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method_not_allowed", requestId }, { Allow: "POST" });
    return;
  }
  const rate = consumeRateLimit(auth.tokenFingerprint);
  if (!rate.allowed) {
    audit({ requestId, actor: auth.actor, outcome: "rate_limited" });
    sendJson(res, 429, { ok: false, error: "rate_limited", requestId }, {
      "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000)))
    });
    return;
  }

  const contentType = String(req.headers?.["content-type"] || req.headers?.["Content-Type"] || "");
  if (req.body === undefined && !/^application\/json\b/i.test(contentType)) {
    sendJson(res, 415, { ok: false, error: "json_content_type_required", requestId });
    return;
  }

  const body = await readJsonBody(req);
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.reason, requestId });
    return;
  }

  const provider = createModelProvider({ oidcToken: requestOidcToken(req) });
  const runtime = createAgentRuntime({ provider });
  const result = await runtime.run({
    messages: body.value.messages,
    toolNames: body.value.toolNames
  });
  const status = result.ok ? 200 : FAILURE_STATUS[result.reason] || 500;
  audit({
    requestId,
    actor: auth.actor,
    outcome: result.ok ? "completed" : "failed",
    reason: result.ok ? undefined : result.reason,
    provider: provider.status.provider,
    model: provider.status.model,
    tools: (result.trace || []).map((entry) => entry.tool),
    steps: result.steps || (result.trace || []).length,
    durationMs: Date.now() - startedAt
  });

  if (!result.ok) {
    sendJson(res, status, {
      ok: false,
      error: result.reason,
      missing: result.missing,
      requestId
    });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    requestId,
    message: result.message,
    trace: result.trace,
    usage: result.usage,
    steps: result.steps
  });
};

module.exports.TOOL_DEFINITIONS = TOOL_DEFINITIONS;
