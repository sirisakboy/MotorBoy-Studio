"use strict";

// Same-origin Vercel adapter for the vendored motorboy-shop mascot backend.
// The upstream Cloudflare handler is bundled by `npm run build:mascot`.
const { onRequestPost } = require("../../core/mascot/chat-backend.cjs");
const { requestIp } = require("../../core/agent/http");
const { enrichMascotPayload } = require("../../core/mascot/brand");
const { configuredToken, bearerToken } = require("../../core/integrations/quota-gate");
const { hasVerifiedTokenScope } = require("../../core/api-tokens/context");
const crypto = require("node:crypto");

function quotaAuthorized(req) {
  if (hasVerifiedTokenScope(req, "ai.chat")) return true;
  const secret = configuredToken(process.env);
  if (!secret) return true; // fail-open local mode; IP rate limit still applies
  const presented = bearerToken(req);
  if (!presented) return false;
  return crypto.timingSafeEqual(
    crypto.createHash("sha256").update(Buffer.from(presented, "utf8")).digest(),
    crypto.createHash("sha256").update(Buffer.from(secret, "utf8")).digest()
  );
}

const DEFAULT_MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const DEFAULT_RATE_LIMIT = 30;
const DEFAULT_RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_RATE_BUCKETS = 2000;
const buckets = new Map();

function positiveInt(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function maxBodyBytes() {
  return positiveInt(process.env.MOTORBOY_MASCOT_MAX_BODY_BYTES, DEFAULT_MAX_BODY_BYTES, 64 * 1024, 8 * 1024 * 1024);
}

function consumeRateLimit(key) {
  const limit = positiveInt(process.env.MOTORBOY_MASCOT_RATE_LIMIT, DEFAULT_RATE_LIMIT, 1, 300);
  const windowMs = positiveInt(process.env.MOTORBOY_MASCOT_RATE_WINDOW_MS, DEFAULT_RATE_WINDOW_MS, 10_000, 60 * 60 * 1000);
  const now = Date.now();
  let record = buckets.get(key);
  if (!record || record.resetAt <= now) {
    record = { count: 0, resetAt: now + windowMs };
    buckets.set(key, record);
  }
  if (record.count >= limit) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((record.resetAt - now) / 1000)) };
  }
  record.count += 1;

  // Bound memory in a warm function instance. Expired buckets go first.
  if (buckets.size > MAX_RATE_BUCKETS) {
    for (const [bucket, value] of buckets) {
      if (value.resetAt <= now || buckets.size > MAX_RATE_BUCKETS) buckets.delete(bucket);
      if (buckets.size <= MAX_RATE_BUCKETS) break;
    }
  }
  return { allowed: true, retryAfter: 0 };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value);
  res.end(JSON.stringify(payload));
}

async function readRequestBody(req, maxBytes) {
  const declared = Number.parseInt(String(req.headers?.["content-length"] || ""), 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: "request_too_large" };
  }

  if (req.body !== undefined) {
    const text = typeof req.body === "string" || Buffer.isBuffer(req.body)
      ? req.body.toString()
      : JSON.stringify(req.body);
    if (Buffer.byteLength(text) > maxBytes) return { ok: false, status: 413, error: "request_too_large" };
    return { ok: true, text };
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return { ok: false, status: 413, error: "request_too_large" };
    chunks.push(chunk);
  }
  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}

function validatePayload(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, error: "request_body_invalid" };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, error: "request_body_invalid" };
  }
  if ((Array.isArray(body.audios) && body.audios.length) || (Array.isArray(body.videos) && body.videos.length)) {
    return { ok: false, status: 400, error: "audio_video_not_supported" };
  }
  if (body.images !== undefined && !Array.isArray(body.images)) {
    return { ok: false, status: 400, error: "images_invalid" };
  }
  const images = Array.isArray(body.images) ? body.images : [];
  if (images.length > 1) {
    return { ok: false, status: 400, error: "too_many_images", message: "Studio accepts one image per request" };
  }
  for (const image of images) {
    if (typeof image !== "string") return { ok: false, status: 400, error: "image_invalid" };
    const match = /^data:([a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(image);
    if (!match || !ALLOWED_IMAGE_MIME.has(match[1].toLowerCase())) {
      return { ok: false, status: 400, error: "image_type_not_supported", message: "Use JPEG, PNG, or WebP" };
    }
    const base64 = match[2];
    const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
    const bytes = Math.floor((base64.length * 3) / 4) - padding;
    if (bytes > MAX_IMAGE_BYTES) {
      return { ok: false, status: 413, error: "image_too_large", message: "Image exceeds 2 MB" };
    }
  }
  return { ok: true, value: body };
}

function requestBody(req, text, ip) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cf-connecting-ip": ip
  });
  // Preserve the upstream BYOK behavior only when the caller explicitly supplied
  // a syntactically valid-looking header. It is never logged or returned.
  const clientKey = req.headers?.["x-gemini-key"];
  if (typeof clientKey === "string" && clientKey.trim()) headers.set("x-gemini-key", clientKey.trim());

  return new Request("https://motorboy-studio.local/api/mascot/chat", {
    method: "POST",
    headers,
    body: text
  });
}

async function writeWebResponse(res, webResponse) {
  res.statusCode = webResponse.status;
  for (const [name, value] of webResponse.headers.entries()) {
    if (name.toLowerCase() === "connection") continue;
    res.setHeader(name, value);
  }
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (!webResponse.body) {
    res.end();
    return;
  }

  const reader = webResponse.body.getReader();
  let cancelled = false;
  res.on("close", () => {
    if (!res.writableEnded) {
      cancelled = true;
      reader.cancel().catch(() => {});
    }
  });

  try {
    while (!cancelled) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) {
        await new Promise((resolve) => res.once("drain", resolve));
      }
    }
  } finally {
    if (!cancelled) res.end();
  }
}

module.exports = async function mascotChat(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method_not_allowed" }, { Allow: "POST" });
    return;
  }

  if (!quotaAuthorized(req)) {
    sendJson(res, 401, {
      ok: false,
      error: "quota_credential_required",
      message: "Endpoint นี้ต้องแนบ MOTORBOY_AGENT_API_TOKEN ผ่าน Authorization: Bearer"
    });
    return;
  }

  const contentType = String(req.headers?.["content-type"] || "");
  if (!/^application\/json\b/i.test(contentType)) {
    sendJson(res, 415, { ok: false, error: "json_content_type_required" });
    return;
  }

  const ip = requestIp(req);
  const rate = consumeRateLimit(ip);
  if (!rate.allowed) {
    sendJson(res, 429, {
      ok: false,
      error: "rate_limited",
      message: "ถามถี่เกินไป กรุณารอสักครู่แล้วลองใหม่"
    }, { "Retry-After": String(rate.retryAfter) });
    return;
  }

  const body = await readRequestBody(req, maxBodyBytes());
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.error });
    return;
  }

  const payload = validatePayload(body.text);
  if (!payload.ok) {
    sendJson(res, payload.status, {
      ok: false,
      error: payload.error,
      ...(payload.message ? { message: payload.message } : {})
    });
    return;
  }

  const brandedText = JSON.stringify(enrichMascotPayload(payload.value));
  if (Buffer.byteLength(brandedText, "utf8") > maxBodyBytes()) {
    sendJson(res, 413, { ok: false, error: "request_too_large" });
    return;
  }

  try {
    const response = await onRequestPost({
      request: requestBody(req, brandedText, ip),
      // Cloudflare bindings are intentionally absent. The upstream handler
      // feature-detects AI and catches the optional D1 quota path.
      env: { ...process.env, APP_NAME: "MotorBoy Studio AI", AI: undefined, DB: undefined },
      params: {},
      next: async () => new Response(null, { status: 404 }),
      waitUntil: (promise) => { Promise.resolve(promise).catch(() => {}); }
    });
    await writeWebResponse(res, response);
  } catch (error) {
    console.error("[mascot-chat] request failed:", error?.message || error);
    if (res.headersSent) {
      res.end();
      return;
    }
    sendJson(res, 502, {
      ok: false,
      error: "mascot_backend_unavailable",
      message: "ระบบ AI มาสคอตไม่พร้อมใช้งาน กรุณาลองใหม่"
    });
  }
};

module.exports.consumeRateLimit = consumeRateLimit;
module.exports.quotaAuthorized = quotaAuthorized;
module.exports.maxBodyBytes = maxBodyBytes;
module.exports.validatePayload = validatePayload;
module.exports.MAX_IMAGE_BYTES = MAX_IMAGE_BYTES;
