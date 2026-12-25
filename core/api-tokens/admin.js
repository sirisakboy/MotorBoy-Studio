"use strict";

const crypto = require("node:crypto");
const {
  cleanString,
  getSupabaseAuthConfig,
  bearerToken,
  resolveMotorBoyRole,
  verifySupabaseAccessToken
} = require("../auth/supabase");
const { createApiTokenStore } = require("./store");
const { SCOPE_DEFINITIONS, validateScopes } = require("./scopes");
const { hashToken } = require("./auth");

const MAX_BODY_BYTES = 16 * 1024;
const TOKEN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_EXPIRY_DAYS = new Set([30, 90, 180, 365]);

function requestUrl(req) {
  try {
    return new URL(req.originalUrl || req.url || "/", "http://motorboy.local");
  } catch {
    return new URL("/", "http://motorboy.local");
  }
}

function actionOf(req) {
  const url = requestUrl(req);
  const queryAction = req.query && typeof req.query.action === "string" ? req.query.action : "";
  return String(queryAction || url.searchParams.get("action") || "list").trim().toLowerCase();
}

function sendJson(res, status, payload) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (typeof res.status === "function" && typeof res.json === "function") return res.status(status).json(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    if (Array.isArray(req.body)) return { ok: false, error: "invalid_json" };
    let text;
    try { text = JSON.stringify(req.body); } catch { return { ok: false, error: "invalid_json" }; }
    if (Buffer.byteLength(text || "", "utf8") > MAX_BODY_BYTES) return { ok: false, error: "payload_too_large" };
    return { ok: true, value: req.body };
  }

  let text = "";
  if (Buffer.isBuffer(req.body)) text = req.body.toString("utf8");
  else if (typeof req.body === "string") text = req.body;
  else {
    if (typeof req?.[Symbol.asyncIterator] !== "function") return { ok: false, error: "invalid_json" };
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.byteLength;
      if (size > MAX_BODY_BYTES) return { ok: false, error: "payload_too_large" };
      chunks.push(buffer);
    }
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return { ok: false, error: "payload_too_large" };
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? { ok: true, value }
      : { ok: false, error: "invalid_json" };
  } catch {
    return { ok: false, error: "invalid_json" };
  }
}

function hasOnlyKeys(value, keys) {
  return Object.keys(value).every((key) => keys.has(key));
}

function validLabel(value) {
  if (typeof value !== "string") return "";
  const label = value.trim();
  if (!label || label.length > 80 || /[\u0000-\u001f\u007f]/.test(label)) return "";
  return label;
}

function validRateLimit(value, fallback = 60) {
  const parsed = value === undefined ? fallback : value;
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 600 ? parsed : null;
}

function validExpiryDays(value, fallback = 90) {
  const parsed = value === undefined ? fallback : value;
  return Number.isInteger(parsed) && ALLOWED_EXPIRY_DAYS.has(parsed) ? parsed : null;
}

function expiryFromNow(days, now) {
  return new Date(now + days * 24 * 60 * 60 * 1000).toISOString();
}

function publicToken(token) {
  return {
    id: String(token.id),
    label: String(token.label || ""),
    tokenPrefix: String(token.token_prefix || ""),
    scopes: Array.isArray(token.scopes) ? token.scopes : [],
    rateLimitPerMinute: Number(token.rate_limit_per_minute) || 0,
    createdByEmail: String(token.created_by_email || ""),
    createdAt: token.created_at || null,
    updatedByEmail: String(token.updated_by_email || ""),
    updatedAt: token.updated_at || null,
    expiresAt: token.expires_at || null,
    revokedAt: token.revoked_at || null,
    revokedByEmail: String(token.revoked_by_email || ""),
    lastUsedAt: token.last_used_at || null,
    lastUsedIp: token.last_used_ip || null
  };
}

function makeAdminHandler({
  envProvider = () => process.env,
  fetchImpl = (...args) => fetch(...args),
  storeFactory = (options) => createApiTokenStore(options),
  now = () => Date.now()
} = {}) {
  return async function apiTokenAdminHandler(req, res) {
    const method = String(req.method || "GET").toUpperCase();
    const action = actionOf(req);
    const env = typeof envProvider === "function" ? envProvider() || {} : envProvider || {};
    const config = getSupabaseAuthConfig(env);
    res.setHeader("Vary", "Authorization");

    if (!config.configured) return sendJson(res, 503, { ok: false, error: "auth_not_configured" });
    const accessToken = bearerToken(req);
    if (!accessToken) return sendJson(res, 401, { ok: false, error: "authentication_required" });
    const identity = await verifySupabaseAccessToken(accessToken, env, fetchImpl);
    if (!identity.ok) return sendJson(res, identity.status, { ok: false, error: identity.reason });
    const role = resolveMotorBoyRole(identity.user, env);
    if (role !== "owner" && role !== "staff") {
      return sendJson(res, 403, { ok: false, error: "studio_access_required" });
    }
    if (!config.adminConfigured) return sendJson(res, 503, { ok: false, error: "api_token_store_not_configured" });

    const store = storeFactory({ env, fetchImpl });
    if (!store?.status?.configured) return sendJson(res, 503, { ok: false, error: "api_token_store_not_configured" });

    if (method === "GET" && action === "list") {
      const listed = await store.listTokens();
      if (!listed.ok) return sendJson(res, 503, { ok: false, error: "api_token_store_unavailable" });
      return sendJson(res, 200, {
        ok: true,
        scopes: SCOPE_DEFINITIONS,
        tokens: listed.tokens.map(publicToken)
      });
    }

    if (method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
    }

    const parsed = await readBody(req);
    if (!parsed.ok) {
      return sendJson(res, parsed.error === "payload_too_large" ? 413 : 400, { ok: false, error: parsed.error });
    }
    const body = parsed.value;
    const actorId = String(identity.user.id);
    const actorEmail = cleanString(identity.user.email, 254).toLowerCase();
    const timestamp = new Date(now()).toISOString();

    if (action === "create") {
      if (!hasOnlyKeys(body, new Set(["label", "scopes", "rateLimitPerMinute", "expiresInDays"]))) {
        return sendJson(res, 400, { ok: false, error: "request_fields_invalid" });
      }
      const label = validLabel(body.label);
      const scopes = validateScopes(body.scopes);
      const rateLimitPerMinute = validRateLimit(body.rateLimitPerMinute);
      const expiresInDays = validExpiryDays(body.expiresInDays);
      if (!label) return sendJson(res, 400, { ok: false, error: "token_label_invalid" });
      if (!scopes.ok) return sendJson(res, 400, { ok: false, error: scopes.error });
      if (rateLimitPerMinute === null) return sendJson(res, 400, { ok: false, error: "rate_limit_invalid" });
      if (expiresInDays === null) return sendJson(res, 400, { ok: false, error: "expiry_invalid" });

      const id = crypto.randomUUID();
      const credential = `mbst_${id}.${crypto.randomBytes(32).toString("base64url")}`;
      const record = {
        id,
        label,
        token_prefix: `mbst_${id}`,
        token_hash: hashToken(credential),
        scopes: scopes.scopes,
        rate_limit_per_minute: rateLimitPerMinute,
        created_by_user_id: actorId,
        created_by_email: actorEmail,
        created_at: timestamp,
        updated_by_user_id: actorId,
        updated_by_email: actorEmail,
        updated_at: timestamp,
        expires_at: expiryFromNow(expiresInDays, now()),
        revoked_at: null,
        revoked_by_user_id: null,
        revoked_by_email: null
      };
      const inserted = await store.insertToken(record);
      if (!inserted.ok) return sendJson(res, 503, { ok: false, error: "api_token_store_unavailable" });
      return sendJson(res, 201, { ok: true, token: publicToken(inserted.token), secret: credential });
    }

    if (action === "update") {
      if (!hasOnlyKeys(body, new Set(["id", "label", "scopes", "rateLimitPerMinute", "expiresInDays"]))) {
        return sendJson(res, 400, { ok: false, error: "request_fields_invalid" });
      }
      const id = typeof body.id === "string" ? body.id.trim() : "";
      const label = validLabel(body.label);
      const scopes = validateScopes(body.scopes);
      const rateLimitPerMinute = validRateLimit(body.rateLimitPerMinute);
      const expiresInDays = validExpiryDays(body.expiresInDays);
      if (!TOKEN_ID_PATTERN.test(id)) return sendJson(res, 400, { ok: false, error: "token_id_invalid" });
      if (!label) return sendJson(res, 400, { ok: false, error: "token_label_invalid" });
      if (!scopes.ok) return sendJson(res, 400, { ok: false, error: scopes.error });
      if (rateLimitPerMinute === null) return sendJson(res, 400, { ok: false, error: "rate_limit_invalid" });
      if (expiresInDays === null) return sendJson(res, 400, { ok: false, error: "expiry_invalid" });

      const updated = await store.updateToken(id.toLowerCase(), {
        label,
        scopes: scopes.scopes,
        rate_limit_per_minute: rateLimitPerMinute,
        expires_at: expiryFromNow(expiresInDays, now()),
        updated_at: timestamp,
        updated_by_user_id: actorId,
        updated_by_email: actorEmail
      });
      if (!updated.ok) return sendJson(res, 503, { ok: false, error: "api_token_store_unavailable" });
      if (!updated.token) return sendJson(res, 404, { ok: false, error: "active_token_not_found" });
      return sendJson(res, 200, { ok: true, token: publicToken(updated.token) });
    }

    if (action === "revoke") {
      if (!hasOnlyKeys(body, new Set(["id"]))) return sendJson(res, 400, { ok: false, error: "request_fields_invalid" });
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!TOKEN_ID_PATTERN.test(id)) return sendJson(res, 400, { ok: false, error: "token_id_invalid" });
      const revoked = await store.revokeToken(id.toLowerCase(), {
        revokedAt: timestamp,
        actorId,
        actorEmail
      });
      if (!revoked.ok) return sendJson(res, 503, { ok: false, error: "api_token_store_unavailable" });
      if (!revoked.token) return sendJson(res, 404, { ok: false, error: "active_token_not_found" });
      return sendJson(res, 200, { ok: true, token: publicToken(revoked.token) });
    }

    return sendJson(res, 404, { ok: false, error: "not_found" });
  };
}

const handler = makeAdminHandler();
handler.makeAdminHandler = makeAdminHandler;
handler.publicToken = publicToken;
handler.readBody = readBody;
handler.validExpiryDays = validExpiryDays;
module.exports = handler;
