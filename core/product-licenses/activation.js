"use strict";

const crypto = require("node:crypto");
const { requestIp } = require("../agent/http");
const { createProductLicenseStore } = require("./store");
const {
  DEVICE_KEY_TYPE,
  RECEIPT_PREFIX,
  activationProofMessage,
  checkProofMessage,
  hashProductKey,
  loadLicenseSigningKey,
  normalizeProductKey,
  parseAndroidDevicePublicKey,
  parseNonce,
  signActivationReceipt,
  sha256,
  verifyDeviceProof
} = require("./crypto");

const MAX_BODY_BYTES = 12 * 1024;
const LICENSE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const API_PREFIX = "/api/product-license/";

function header(req, name) {
  if (typeof req?.get === "function") return String(req.get(name) || "");
  const value = req?.headers?.[name.toLowerCase()] ?? req?.headers?.[name];
  return Array.isArray(value) ? String(value[0] || "") : String(value || "");
}

function resolveRequest(req) {
  let url;
  try {
    url = new URL(req.originalUrl || req.url || "/", "http://motorboy.local");
  } catch {
    return null;
  }
  let pathname = url.pathname;
  const forwardedPath = url.searchParams.get("path");
  if (forwardedPath) {
    try {
      const forwarded = new URL(forwardedPath, "http://motorboy.local");
      if (forwarded.origin !== "http://motorboy.local") return null;
      pathname = forwarded.pathname;
    } catch {
      return null;
    }
  }
  const query = new URLSearchParams(url.searchParams);
  query.delete("route");
  query.delete("path");
  if (!pathname.startsWith(API_PREFIX) || pathname.length > 128 || /[\\\u0000-\u001f\u007f]/.test(pathname)) return null;
  return { pathname, query };
}

function sendJson(res, status, payload, headers = {}) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Vary", "Origin");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, String(value));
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

function nowValue(now) {
  const value = typeof now === "function" ? now() : now;
  return Number.isFinite(Number(value)) ? Number(value) : Date.now();
}

function requestAddress(req, env, ipResolver) {
  try {
    const value = String(ipResolver(req, env) || "");
    return value && value !== "anonymous" ? value : "anonymous";
  } catch {
    return "anonymous";
  }
}

function rateKey(value) {
  return sha256(Buffer.from(`motorboy-product-license-rate-v1:${String(value)}`, "utf8")).toString("hex");
}

function sendRateLimit(res, requestId, rate) {
  return sendJson(res, 429, { ok: false, error: "rate_limited", requestId }, {
    "Retry-After": Math.max(1, Number(rate?.retryAfter) || 1),
    ...(rate?.limit === undefined ? {} : { "X-RateLimit-Limit": rate.limit }),
    ...(rate?.remaining === undefined ? {} : { "X-RateLimit-Remaining": rate.remaining })
  });
}

async function enforceRateLimit(store, key, limit, res, requestId) {
  const rate = await store.consumeRateLimit(rateKey(key), limit);
  if (!rate?.ok) {
    sendJson(res, 503, { ok: false, error: "product_license_rate_limit_unavailable", requestId });
    return { ok: false };
  }
  if (!rate.allowed) {
    sendRateLimit(res, requestId, rate);
    return { ok: false };
  }
  return { ok: true, rate };
}

function outcomeResponse(res, requestId, outcome) {
  if (outcome === "invalid") return sendJson(res, 401, { ok: false, error: "product_key_invalid", requestId });
  if (outcome === "revoked") return sendJson(res, 403, { ok: false, error: "product_key_revoked", requestId });
  if (outcome === "device_mismatch") return sendJson(res, 409, { ok: false, error: "product_key_bound_to_another_device", requestId });
  return sendJson(res, 503, { ok: false, error: "product_license_unavailable", requestId });
}

function makeProductLicenseApiHandler({
  envProvider = () => process.env,
  fetchImpl = (...args) => fetch(...args),
  storeFactory = (options) => createProductLicenseStore(options),
  signingKeyProvider = loadLicenseSigningKey,
  ipResolver = requestIp,
  now = () => Date.now()
} = {}) {
  return async function productLicenseApiHandler(req, res) {
    const requestId = crypto.randomUUID();
    res.setHeader("X-Request-Id", requestId);
    const resolved = resolveRequest(req);
    if (!resolved) return sendJson(res, 404, { ok: false, error: "not_found", requestId });
    if (header(req, "origin").trim()) {
      return sendJson(res, 403, { ok: false, error: "native_app_required", requestId });
    }
    if (resolved.query.size) return sendJson(res, 400, { ok: false, error: "query_invalid", requestId });

    const endpoint = resolved.pathname.slice(API_PREFIX.length);
    if (endpoint !== "activate" && endpoint !== "check") return sendJson(res, 404, { ok: false, error: "not_found", requestId });
    if (String(req.method || "GET").toUpperCase() !== "POST") {
      res.setHeader("Allow", "POST");
      return sendJson(res, 405, { ok: false, error: "method_not_allowed", requestId });
    }
    const contentType = header(req, "content-type").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") return sendJson(res, 415, { ok: false, error: "content_type_invalid", requestId });

    const env = typeof envProvider === "function" ? envProvider() || {} : envProvider || {};
    const store = storeFactory({ env, fetchImpl });
    if (!store?.status?.configured) return sendJson(res, 503, { ok: false, error: "product_license_store_not_configured", requestId });
    let signingKey = null;
    try { signingKey = signingKeyProvider(env); } catch { signingKey = null; }
    if (!signingKey) return sendJson(res, 503, { ok: false, error: "product_license_signing_not_configured", requestId });

    const ip = requestAddress(req, env, ipResolver);
    const ipRate = await enforceRateLimit(store, `ip:${ip}`, 30, res, requestId);
    if (!ipRate.ok) return;

    const parsed = await readBody(req);
    if (!parsed.ok) {
      return sendJson(res, parsed.error === "payload_too_large" ? 413 : 400, { ok: false, error: parsed.error, requestId });
    }
    const body = parsed.value;
    const publicKeyInfo = parseAndroidDevicePublicKey(body.devicePublicKey);
    const nonce = parseNonce(body.nonce);
    if (!publicKeyInfo || !nonce || typeof body.signature !== "string") {
      return sendJson(res, 400, { ok: false, error: "device_identity_invalid", requestId });
    }

    if (endpoint === "activate") {
      if (!hasOnlyKeys(body, new Set(["licenseKey", "devicePublicKey", "nonce", "signature"]))) {
        return sendJson(res, 400, { ok: false, error: "request_fields_invalid", requestId });
      }
      const productKey = normalizeProductKey(body.licenseKey);
      if (!productKey) return sendJson(res, 401, { ok: false, error: "product_key_invalid", requestId });
      const keyHash = hashProductKey(productKey);
      const keyRate = await enforceRateLimit(store, `key:${keyHash}`, 8, res, requestId);
      if (!keyRate.ok) return;
      if (!verifyDeviceProof(publicKeyInfo.publicKey, activationProofMessage(keyHash, nonce), body.signature)) {
        return sendJson(res, 401, { ok: false, error: "device_proof_invalid", requestId });
      }

      const activated = await store.bindLicense({
        keyHash,
        deviceKeyHash: publicKeyInfo.keyHash,
        deviceKeyType: DEVICE_KEY_TYPE
      });
      if (!activated?.ok) return sendJson(res, 503, { ok: false, error: "product_license_store_unavailable", requestId });
      if (activated.outcome !== "active" || !activated.license) return outcomeResponse(res, requestId, activated.outcome);
      const receipt = signActivationReceipt(activated.license, publicKeyInfo.keyHash, signingKey, {
        now: () => nowValue(now),
        requestNonce: nonce
      });
      if (!receipt) return sendJson(res, 503, { ok: false, error: "product_license_signing_failed", requestId });
      return sendJson(res, 200, {
        ok: true,
        status: "active",
        licenseId: String(activated.license.id),
        productId: String(activated.license.product_id),
        deviceKeyId: publicKeyInfo.keyHash,
        pairedAt: activated.license.paired_at || null,
        checkedAt: new Date(nowValue(now)).toISOString(),
        offlineAllowed: true,
        receiptFormat: RECEIPT_PREFIX,
        activationReceipt: receipt,
        requestId
      });
    }

    if (!hasOnlyKeys(body, new Set(["licenseId", "devicePublicKey", "nonce", "signature"]))) {
      return sendJson(res, 400, { ok: false, error: "request_fields_invalid", requestId });
    }
    const licenseId = typeof body.licenseId === "string" ? body.licenseId.trim().toLowerCase() : "";
    if (!LICENSE_ID_PATTERN.test(licenseId)) return sendJson(res, 400, { ok: false, error: "license_id_invalid", requestId });
    const checkRate = await enforceRateLimit(store, `check:${licenseId}:${publicKeyInfo.keyHash}`, 60, res, requestId);
    if (!checkRate.ok) return;
    if (!verifyDeviceProof(
      publicKeyInfo.publicKey,
      checkProofMessage(licenseId, publicKeyInfo.keyHash, nonce),
      body.signature
    )) return sendJson(res, 401, { ok: false, error: "device_proof_invalid", requestId });

    const checked = await store.checkLicense({
      id: licenseId,
      deviceKeyHash: publicKeyInfo.keyHash,
      deviceKeyType: DEVICE_KEY_TYPE
    });
    if (!checked?.ok) return sendJson(res, 503, { ok: false, error: "product_license_store_unavailable", requestId });
    if (checked.outcome !== "active" || !checked.license) return outcomeResponse(res, requestId, checked.outcome);
    const receipt = signActivationReceipt(checked.license, publicKeyInfo.keyHash, signingKey, {
      now: () => nowValue(now),
      requestNonce: nonce
    });
    if (!receipt) return sendJson(res, 503, { ok: false, error: "product_license_signing_failed", requestId });
    return sendJson(res, 200, {
      ok: true,
      status: "active",
      licenseId: String(checked.license.id),
      productId: String(checked.license.product_id),
      deviceKeyId: publicKeyInfo.keyHash,
      pairedAt: checked.license.paired_at || null,
      checkedAt: new Date(nowValue(now)).toISOString(),
      offlineAllowed: true,
      receiptFormat: RECEIPT_PREFIX,
      activationReceipt: receipt,
      requestId
    });
  };
}

const handler = makeProductLicenseApiHandler();
handler.makeProductLicenseApiHandler = makeProductLicenseApiHandler;
handler.resolveRequest = resolveRequest;
handler.readBody = readBody;
handler.rateKey = rateKey;
module.exports = handler;
