"use strict";

const crypto = require("node:crypto");
const { requestIp } = require("../agent/http");
const { bearerToken } = require("../auth/supabase");
const { validateScopes } = require("./scopes");

const API_TOKEN_PATTERN = /^mbst_([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/i;
const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function sha256(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest();
}

function hashToken(value) {
  return sha256(value).toString("hex");
}

function parseApiToken(value) {
  if (typeof value !== "string" || value.length > 180) return null;
  const match = API_TOKEN_PATTERN.exec(value);
  if (!match) return null;
  let secretBytes;
  try {
    secretBytes = Buffer.from(match[2], "base64url");
  } catch {
    return null;
  }
  if (secretBytes.length !== 32) return null;
  return { id: match[1].toLowerCase(), credential: value };
}

function constantTimeHashMatch(credential, expectedHash) {
  if (typeof expectedHash !== "string" || !HASH_PATTERN.test(expectedHash)) return false;
  const actual = sha256(credential);
  const expected = Buffer.from(expectedHash, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
}

function currentTime(value) {
  const result = typeof value === "function" ? value() : value;
  return Number.isFinite(Number(result)) ? Number(result) : Date.now();
}

async function authenticateApiToken(req, {
  store,
  env = process.env,
  now = Date.now,
  ipResolver = requestIp
} = {}) {
  if (!store || typeof store.getTokenById !== "function") {
    return { ok: false, status: 503, reason: "token_auth_unavailable" };
  }
  const credential = bearerToken(req);
  const parsed = parseApiToken(credential);
  if (!parsed) return { ok: false, status: 401, reason: "api_token_invalid" };

  const found = await store.getTokenById(parsed.id);
  if (!found?.ok) return { ok: false, status: 503, reason: "token_store_unavailable" };
  const token = found.token;
  if (!token || !constantTimeHashMatch(parsed.credential, token.token_hash)) {
    return { ok: false, status: 401, reason: "api_token_invalid" };
  }
  if (token.revoked_at) return { ok: false, status: 401, reason: "api_token_revoked" };

  const expiresAt = Date.parse(String(token.expires_at || ""));
  if (!Number.isFinite(expiresAt) || expiresAt <= currentTime(now)) {
    return { ok: false, status: 401, reason: "api_token_expired" };
  }

  const scopeResult = validateScopes(token.scopes, { allowEmpty: true });
  const rateLimitPerMinute = Number(token.rate_limit_per_minute);
  if (!scopeResult.ok || !Number.isInteger(rateLimitPerMinute) || rateLimitPerMinute < 1 || rateLimitPerMinute > 600) {
    return { ok: false, status: 503, reason: "api_token_configuration_invalid" };
  }

  const keyHash = hashToken(`studio-api-token-rate:${parsed.id}`);
  const rate = await store.consumeRateLimit(keyHash, rateLimitPerMinute);
  if (!rate?.ok) return { ok: false, status: 503, reason: "token_rate_limit_unavailable" };
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      reason: "rate_limited",
      retryAfter: Math.max(1, Number(rate.retryAfter) || 1),
      rate
    };
  }

  let ip = "";
  try { ip = String(ipResolver(req, env) || ""); } catch { ip = ""; }
  const usedAt = new Date(currentTime(now)).toISOString();
  if (typeof store.touchToken === "function") {
    try {
      await store.touchToken(parsed.id, { usedAt, ip: ip && ip !== "anonymous" ? ip : null });
    } catch { /* Usage metadata must not turn a valid token into an outage. */ }
  }

  return {
    ok: true,
    token: Object.freeze({
      id: parsed.id,
      label: String(token.label || ""),
      scopes: Object.freeze([...scopeResult.scopes]),
      rateLimitPerMinute
    }),
    rate
  };
}

module.exports = {
  API_TOKEN_PATTERN,
  HASH_PATTERN,
  sha256,
  hashToken,
  parseApiToken,
  constantTimeHashMatch,
  authenticateApiToken
};
