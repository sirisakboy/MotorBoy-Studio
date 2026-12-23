"use strict";

const crypto = require("node:crypto");

const DEFAULT_MAX_BODY_BYTES = 128 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;
const rateBuckets = new Map();

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest();
}

function requestIp(req) {
  // Prefer addresses supplied by the hosting platform. A caller-controlled
  // X-Forwarded-For value must not be able to mint unlimited rate-limit keys.
  const direct = header(req, "x-real-ip").trim() ||
    header(req, "x-vercel-forwarded-for").split(",")[0].trim();
  if (direct) return direct.slice(0, 128);
  const forwarded = header(req, "x-forwarded-for").split(",").map((part) => part.trim()).filter(Boolean);
  if (forwarded.length) return forwarded[forwarded.length - 1].slice(0, 128);
  const socket = String(req?.socket?.remoteAddress || req?.connection?.remoteAddress || "").trim();
  return (socket || "anonymous").slice(0, 128);
}

function header(req, name) {
  if (!req || !req.headers) return "";
  if (typeof req.headers.get === "function") return req.headers.get(name) || "";
  const value = req.headers[name.toLowerCase()] ?? req.headers[name];
  return Array.isArray(value) ? value[0] || "" : String(value || "");
}

function requestOidcToken(req) {
  const token = header(req, "x-vercel-oidc-token").trim();
  return token.length > 0 && token.length <= 8000 ? token : "";
}

function authorizeAgentRequest(req, env = process.env) {
  const configured = typeof env.MOTORBOY_AGENT_API_TOKEN === "string" ? env.MOTORBOY_AGENT_API_TOKEN.trim() : "";
  if (!configured) {
    return { ok: false, status: 503, reason: "agent_auth_not_configured" };
  }
  if (configured.length < 32) {
    return { ok: false, status: 503, reason: "agent_auth_token_too_short" };
  }
  const match = /^Bearer ([^\s]+)$/i.exec(header(req, "authorization"));
  if (!match) return { ok: false, status: 401, reason: "agent_auth_required" };
  const candidate = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(configured, "utf8");
  const valid = crypto.timingSafeEqual(sha256(candidate), sha256(expected));
  if (!valid) return { ok: false, status: 401, reason: "agent_auth_invalid" };
  return { ok: true, actor: "operator", tokenFingerprint: sha256(expected).toString("hex").slice(0, 16) };
}


function authorizeWorkerRequest(req, env = process.env) {
  const secrets = [
    typeof env.MOTORBOY_AGENT_WORKER_SECRET === "string" ? env.MOTORBOY_AGENT_WORKER_SECRET.trim() : "",
    typeof env.CRON_SECRET === "string" ? env.CRON_SECRET.trim() : ""
  ].filter(Boolean);
  if (secrets.length === 0) return { ok: false, status: 503, reason: "worker_auth_not_configured" };
  if (secrets.some((secret) => secret.length < 32)) {
    return { ok: false, status: 503, reason: "worker_auth_token_too_short" };
  }
  // Primary path: bearer shared secret for local and authenticated schedulers.
  const match = /^Bearer ([^\s]+)$/i.exec(header(req, "authorization"));
  if (match) {
    const candidateHash = sha256(Buffer.from(match[1], "utf8"));
    const valid = secrets.some((secret) => crypto.timingSafeEqual(
      candidateHash,
      sha256(Buffer.from(secret, "utf8"))
    ));
    if (valid) return { ok: true, actor: "agent-worker" };
    return { ok: false, status: 401, reason: "worker_auth_invalid" };
  }
  // Platform cron path: Vercel Cron sends `x-vercel-cron`, but that public
  // header alone is not a secret. Accept the trigger only when the caller also
  // proves CRON_SECRET through a dedicated header; configure that header in the
  // Vercel dashboard cron settings or an external authenticated scheduler.
  const cronFlag = header(req, "x-vercel-cron").trim().toLowerCase();
  if (["1", "true", "on"].includes(cronFlag)) {
    const cronSecret = typeof env.CRON_SECRET === "string" ? env.CRON_SECRET.trim() : "";
    const presented = header(req, "x-cron-shared-secret").trim();
    if (cronSecret && presented && crypto.timingSafeEqual(
      sha256(Buffer.from(cronSecret, "utf8")),
      sha256(Buffer.from(presented, "utf8"))
    )) {
      return { ok: true, actor: "platform-cron" };
    }
  }
  return { ok: false, status: 401, reason: "worker_auth_required" };
}

function consumeRateLimit(key, now = Date.now(), limit = RATE_LIMIT, windowMs = RATE_WINDOW_MS) {
  if (!key) return { allowed: true, remaining: limit };
  const bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, resetAt: now + windowMs };
  }
  if (bucket.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: bucket.resetAt };
  }
  bucket.count += 1;
  return { allowed: true, remaining: limit - bucket.count, resetAt: bucket.resetAt };
}

function resetRateLimits() {
  rateBuckets.clear();
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  res.status(status).json(payload);
}

async function readJsonBody(req, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  let raw;
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") raw = req.body;
    else if (Buffer.isBuffer(req.body)) raw = req.body.toString("utf8");
    else raw = JSON.stringify(req.body);
  } else if (typeof req[Symbol.asyncIterator] === "function") {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) return { ok: false, status: 413, reason: "request_body_too_large" };
      chunks.push(buffer);
    }
    raw = Buffer.concat(chunks).toString("utf8");
  } else {
    return { ok: false, status: 400, reason: "request_body_missing" };
  }
  if (Buffer.byteLength(raw || "", "utf8") > maxBytes) return { ok: false, status: 413, reason: "request_body_too_large" };
  try {
    const value = JSON.parse(raw || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, status: 400, reason: "request_body_invalid" };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400, reason: "request_body_invalid" };
  }
}

function audit(event) {
  console.log(JSON.stringify({
    type: "motorboy.agent.audit",
    at: new Date().toISOString(),
    ...event
  }));
}

module.exports = {
  DEFAULT_MAX_BODY_BYTES,
  RATE_LIMIT,
  authorizeAgentRequest,
  authorizeWorkerRequest,
  requestIp,
  requestOidcToken,
  consumeRateLimit,
  resetRateLimits,
  sendJson,
  readJsonBody,
  audit
};
