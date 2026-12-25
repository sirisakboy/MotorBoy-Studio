"use strict";

// Optional credential gate for paid/quota-consuming AI endpoints.
//
// Fail-open contract: when MOTORBOY_AGENT_API_TOKEN is unset (local-first
// development), requests pass through and existing IP rate limiting remains
// the only control. When the token is configured (>=32 chars) every gated
// request must present it as a Bearer token; anonymous callers receive 401.

const crypto = require("node:crypto");
const { hasVerifiedTokenScope } = require("../api-tokens/context");

const MIN_SECRET_LENGTH = 32;

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest();
}

function bearerToken(req) {
  const headerValue = req?.headers?.authorization || req?.headers?.Authorization || "";
  const match = /^Bearer ([^\s]+)$/i.exec(Array.isArray(headerValue) ? headerValue[0] || "" : String(headerValue));
  return match ? match[1] : "";
}

function configuredToken(env = process.env) {
  const raw = typeof env.MOTORBOY_AGENT_API_TOKEN === "string" ? env.MOTORBOY_AGENT_API_TOKEN.trim() : "";
  return raw.length >= MIN_SECRET_LENGTH ? raw : "";
}

function quotaGate(options = {}) {
  const env = options.env || process.env;
  const integrationScope = typeof options.integrationScope === "string" ? options.integrationScope : "";
  return function quotaGateMiddleware(req, res, next) {
    if (integrationScope && hasVerifiedTokenScope(req, integrationScope)) {
      req.quotaGate = { mode: "managed-api-token", scope: integrationScope };
      return next();
    }
    const secret = configuredToken(env);
    if (!secret) {
      req.quotaGate = { mode: "open-local", reason: "quota_token_not_configured" };
      return next();
    }
    const presented = bearerToken(req);
    const valid = presented && crypto.timingSafeEqual(
      sha256(Buffer.from(presented, "utf8")),
      sha256(Buffer.from(secret, "utf8"))
    );
    if (valid) {
      req.quotaGate = { mode: "authenticated" };
      return next();
    }
    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.status(401).json({
      ok: false,
      error: "quota_credential_required",
      message: "Endpoint นี้ต้องแนบ MOTORBOY_AGENT_API_TOKEN ผ่าน Authorization: Bearer"
    });
  };
}

module.exports = { quotaGate, configuredToken, bearerToken, MIN_SECRET_LENGTH };
