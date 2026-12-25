"use strict";

const crypto = require("node:crypto");
const { requestIp } = require("../agent/http");
const { createApiTokenStore } = require("./store");
const { authenticateApiToken } = require("./auth");
const { attachVerifiedToken } = require("./context");
const { findPathScopes } = require("./scopes");

const STUDY_QUERY_ALLOWLIST = new Set(["q", "limit"]);

function header(req, name) {
  if (typeof req?.get === "function") return String(req.get(name) || "");
  const value = req?.headers?.[name.toLowerCase()] ?? req?.headers?.[name];
  return Array.isArray(value) ? String(value[0] || "") : String(value || "");
}

function requestUrl(req) {
  try {
    return new URL(req.url || req.originalUrl || "/", "http://motorboy.local");
  } catch {
    return new URL("/", "http://motorboy.local");
  }
}

function resolveRequest(req) {
  const url = requestUrl(req);
  const forwardedPath = url.searchParams.get("path");
  let pathname = forwardedPath || url.pathname;
  try {
    pathname = new URL(pathname, "http://motorboy.local").pathname;
  } catch {
    return null;
  }
  if (pathname.length > 256 || /[\\\u0000-\u001f\u007f]/.test(pathname)) return null;
  pathname = pathname.replace(/\/+$/, "") || "/";
  const query = new URLSearchParams(url.searchParams);
  query.delete("route");
  query.delete("path");
  return { pathname, query };
}

function sendJson(res, status, payload, headers = {}) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, String(value));
  if (typeof res.status === "function" && typeof res.json === "function") return res.status(status).json(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(payload));
}

function queryIsAllowed(pathname, query) {
  if (pathname !== "/api/v1/study/knowledge") return query.size === 0;
  return [...query.keys()].every((key) => STUDY_QUERY_ALLOWLIST.has(key)) &&
    [...STUDY_QUERY_ALLOWLIST].every((key) => query.getAll(key).length <= 1);
}

function downstreamUrl(pathname, query) {
  const params = new URLSearchParams(query);
  return `${pathname}${params.size ? `?${params.toString()}` : ""}`;
}

function auditEvent({ requestId, token, scope, method, pathname, status, ip }) {
  const outcome = status >= 200 && status < 300 ? "success" : status === 409 ? "conflict" : "denied";
  return {
    request_id: requestId,
    project_id: null,
    principal_id: `key:${token.id}`,
    auth_type: "api-key",
    operation: `${method} ${pathname}`.slice(0, 120),
    action: scope.id,
    resource: scope.group.toLowerCase(),
    record_id: null,
    outcome,
    status,
    ip: ip || null,
    details: { scope: scope.id }
  };
}

function waitForResponseFinish(res) {
  if (res?.writableFinished || res?.finished || typeof res?.once !== "function") return Promise.resolve();
  return new Promise((resolve) => res.once("finish", resolve));
}

function createApiTokenGateway({
  mascotChatHandler,
  supplementalApp,
  studyKnowledgeHandler,
  studyStatusHandler,
  studySourcesHandler,
  studyRunHandler,
  envProvider = () => process.env,
  fetchImpl = (...args) => fetch(...args),
  storeFactory = (options) => createApiTokenStore(options),
  authenticate = authenticateApiToken,
  ipResolver = requestIp,
  now = () => Date.now()
} = {}) {
  const handlers = {
    "/api/v1/ai/chat": async (req, res) => {
      if (typeof mascotChatHandler !== "function") return sendJson(res, 503, { ok: false, error: "ai_chat_unavailable" });
      return mascotChatHandler(req, res);
    },
    "/api/v1/ai/creative": async (req, res) => {
      if (typeof supplementalApp !== "function") return sendJson(res, 503, { ok: false, error: "ai_creative_unavailable" });
      req.url = downstreamUrl("/api/gemini/creative", new URLSearchParams());
      return supplementalApp(req, res);
    },
    "/api/v1/study/knowledge": async (req, res) => {
      if (typeof studyKnowledgeHandler !== "function") return sendJson(res, 503, { ok: false, error: "study_knowledge_unavailable" });
      req.url = downstreamUrl("/api/study/knowledge", req._studioApiQuery || new URLSearchParams());
      return studyKnowledgeHandler(req, res);
    },
    "/api/v1/study/status": async (req, res) => {
      if (typeof studyStatusHandler !== "function") return sendJson(res, 503, { ok: false, error: "study_status_unavailable" });
      req.url = "/api/study/status";
      return studyStatusHandler(req, res);
    },
    "/api/v1/study/sources": async (req, res) => {
      if (typeof studySourcesHandler !== "function") return sendJson(res, 503, { ok: false, error: "study_sources_unavailable" });
      req.url = "/api/study/sources";
      return studySourcesHandler(req, res);
    },
    "/api/v1/study/run": async (req, res) => {
      if (typeof studyRunHandler !== "function") return sendJson(res, 503, { ok: false, error: "study_run_unavailable" });
      req.url = "/api/study/run";
      return studyRunHandler(req, res);
    }
  };

  return async function apiTokenGateway(req, res) {
    res.setHeader("Vary", "Authorization");
    const method = String(req.method || "GET").toUpperCase();
    const resolved = resolveRequest(req);
    const requestId = crypto.randomUUID();
    res.setHeader("X-Request-Id", requestId);

    if (!resolved || !resolved.pathname.startsWith("/api/v1/")) {
      return sendJson(res, 404, { ok: false, error: "not_found", requestId });
    }

    const allowedMethods = findPathScopes(resolved.pathname);
    if (!allowedMethods.length) return sendJson(res, 404, { ok: false, error: "not_found", requestId });
    if (header(req, "origin").trim()) {
      return sendJson(res, 403, { ok: false, error: "server_to_server_only", requestId });
    }
    const scope = allowedMethods.find((definition) => definition.method === method);
    if (!scope) {
      return sendJson(res, 405, { ok: false, error: "method_not_allowed", requestId }, {
        Allow: [...new Set(allowedMethods.map((definition) => definition.method))].join(", ")
      });
    }

    if (!queryIsAllowed(resolved.pathname, resolved.query)) {
      return sendJson(res, 400, { ok: false, error: "query_invalid", requestId });
    }

    const env = typeof envProvider === "function" ? envProvider() || {} : envProvider || {};
    const store = storeFactory({ env, fetchImpl });
    const identity = await authenticate(req, { store, env, now, ipResolver });
    if (!identity?.ok) {
      if (identity?.status === 429) {
        return sendJson(res, 429, { ok: false, error: identity.reason, requestId }, {
          "Retry-After": identity.retryAfter || 1
        });
      }
      return sendJson(res, identity?.status || 503, { ok: false, error: identity?.reason || "token_auth_unavailable", requestId });
    }

    const token = identity.token;
    const ip = (() => {
      try { return String(ipResolver(req, env) || ""); } catch { return ""; }
    })();
    const rate = identity.rate || {};
    if (rate.limit !== undefined) res.setHeader("X-RateLimit-Limit", String(rate.limit));
    if (rate.remaining !== undefined) res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
    if (rate.resetAt) res.setHeader("X-RateLimit-Reset", String(Math.ceil(new Date(rate.resetAt).getTime() / 1000)));

    const audit = async (status) => {
      if (typeof store.writeIntegrationAudit !== "function") return;
      try {
        await store.writeIntegrationAudit(auditEvent({ requestId, token, scope, method, pathname: resolved.pathname, status, ip }));
      } catch { /* Usage audit failure must not expose provider or database details. */ }
    };

    if (!token.scopes.includes(scope.id)) {
      await audit(403);
      return sendJson(res, 403, { ok: false, error: "scope_required", requiredScope: scope.id, requestId });
    }

    attachVerifiedToken(req, token);
    req._studioApiQuery = resolved.query;
    req.url = downstreamUrl(resolved.pathname, resolved.query);

    const dispatch = handlers[resolved.pathname];
    if (!dispatch) {
      await audit(404);
      return sendJson(res, 404, { ok: false, error: "not_found", requestId });
    }

    const finished = waitForResponseFinish(res);
    try {
      const result = dispatch(req, res);
      if (result && typeof result.then === "function") await result;
      await finished;
    } catch (error) {
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, 502, { ok: false, error: "integration_upstream_failed", requestId });
      }
      console.error("[api-token-gateway] downstream request failed:", error?.message || error);
    }
    await finished;

    await audit(Number(res.statusCode) || 500);
  };
}

const handler = createApiTokenGateway();
handler.createApiTokenGateway = createApiTokenGateway;
handler.resolveRequest = resolveRequest;
handler.queryIsAllowed = queryIsAllowed;
handler.auditEvent = auditEvent;
module.exports = handler;
