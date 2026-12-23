"use strict";

const crypto = require("node:crypto");
const { executeTool } = require("../../core/agent/tools");
const { configuredToken, bearerToken } = require("../../core/integrations/quota-gate");
const {
  consumeRateLimit,
  readJsonBody,
  requestIp,
  sendJson
} = require("../../core/agent/http");

const PUBLIC_TOOLS = new Set(["javascript_execute", "typescript_execute"]);

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest();
}

function executionCredentialAuthorized(req) {
  const secret = configuredToken(process.env);
  if (!secret) return true; // local fail-open; IP rate limiting remains active
  const presented = bearerToken(req);
  if (!presented) return false;
  return crypto.timingSafeEqual(sha256(Buffer.from(presented, "utf8")), sha256(Buffer.from(secret, "utf8")));
}

module.exports = async function toolsExecute(req, res) {
  const requestId = crypto.randomUUID();
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method_not_allowed", requestId }, { Allow: "POST" });
    return;
  }

  if (!executionCredentialAuthorized(req)) {
    sendJson(res, 401, {
      ok: false,
      error: "quota_credential_required",
      message: "Public code execution ต้องแนบ MOTORBOY_AGENT_API_TOKEN ผ่าน Authorization: Bearer เมื่อเปิดใช้งานใน production",
      requestId
    });
    return;
  }

  const rate = consumeRateLimit(`tool:${requestIp(req)}`, Date.now(), 20, 60_000);
  if (!rate.allowed) {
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

  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.reason, requestId });
    return;
  }

  const tool = body.value.tool;
  if (!PUBLIC_TOOLS.has(tool)) {
    sendJson(res, 400, { ok: false, error: "tool_not_publicly_executable", requestId });
    return;
  }
  const result = await executeTool(tool, body.value.arguments);
  if (result && result.error === "tool_arguments_invalid") {
    sendJson(res, 400, { ok: false, error: "tool_arguments_invalid", requestId });
    return;
  }
  if (result && result.error === "code_runtime_unavailable") {
    sendJson(res, 503, { ok: false, error: "code_runtime_unavailable", requestId });
    return;
  }

  sendJson(res, 200, { ok: Boolean(result && result.ok), tool, result, requestId });
};

module.exports.PUBLIC_TOOLS = PUBLIC_TOOLS;
