"use strict";

const { readJsonBody, requestIp, consumeRateLimit } = require("../agent/http");
const { createAgentStore } = require("../agent/store");
const { createModelProvider } = require("../agent/provider");
const { requestOidcToken } = require("../agent/http");

function sendJson(res, status, payload, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(JSON.stringify(payload));
}

function methodNotAllowed(res, allowed) {
  sendJson(res, 405, { ok: false, error: "method_not_allowed" }, { Allow: allowed });
}

function rateLimit(req, scope, limit, windowMs) {
  return consumeRateLimit(`${scope}:${requestIp(req)}`, Date.now(), limit, windowMs);
}

function retryAfter(rate) {
  return String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000)));
}

async function readJson(req, maxBytes = 8 * 1024) {
  const contentType = String(req.headers?.["content-type"] || req.headers?.["Content-Type"] || "");
  if (req.body === undefined && !/^application\/json\b/i.test(contentType)) {
    return { ok: false, status: 415, reason: "json_content_type_required" };
  }
  return readJsonBody(req, maxBytes);
}

function publicAllowlist(allowlist) {
  return {
    schemaVersion: 1,
    mode: allowlist.mode === "allowlist-only" ? "allowlist-only" : "open",
    webSearch: Boolean(allowlist.webSearch),
    crawling: Boolean(allowlist.crawling),
    linkFollowing: Boolean(allowlist.linkFollowing),
    sources: (allowlist.sources || []).map((source) => ({
      id: source.id,
      name: source.name,
      origins: source.origins,
      pathPrefixes: source.pathPrefixes,
      enabled: source.enabled
    }))
  };
}

function publicKnowledge(record) {
  if (!record || typeof record !== "object") return null;
  return {
    sourceId: record.source_id || record.sourceId || null,
    url: record.url || record.source?.url || "",
    title: record.title || "",
    summary: record.summary || "",
    keyPoints: record.key_points || record.keyPoints || [],
    facts: record.facts || [],
    glossary: record.glossary || [],
    reviewQuestions: record.review_questions || record.reviewQuestions || [],
    contentHash: record.content_hash || record.contentHash || null,
    method: record.method || "extractive-local",
    model: record.model || null,
    version: Number(record.version) || 1,
    createdAt: record.created_at || record.createdAt || null,
    updatedAt: record.updated_at || record.updatedAt || null
  };
}

function refreshMinutes(value) {
  const hours = Number(value);
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) return null;
  return hours * 60;
}

function studyErrorStatus(error) {
  if (["url_required", "url_invalid", "https_required", "url_credentials_forbidden", "url_query_credentials_forbidden", "local_network_forbidden"].includes(error)) return 400;
  if (error === "url_not_allowlisted") return 403;
  if (error === "study_fetch_timeout") return 504;
  if (error === "study_page_too_large") return 413;
  if (error === "unsupported_content_type") return 415;
  if (error === "redirect_blocked" || error === "not_enough_readable_text") return 422;
  return 502;
}

module.exports = {
  createAgentStore,
  createModelProvider,
  requestOidcToken,
  sendJson,
  methodNotAllowed,
  rateLimit,
  retryAfter,
  readJson,
  publicAllowlist,
  publicKnowledge,
  refreshMinutes,
  studyErrorStatus
};
