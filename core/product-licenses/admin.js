"use strict";

const crypto = require("node:crypto");
const {
  cleanString,
  getSupabaseAuthConfig,
  bearerToken,
  resolveMotorBoyRole,
  verifySupabaseAccessToken
} = require("../auth/supabase");
const { createProductLicenseStore } = require("./store");
const { generateProductKey, hashProductKey } = require("./crypto");

const MAX_BODY_BYTES = 16 * 1024;
const LICENSE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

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

function hasOnlyKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

function validLabel(value) {
  if (typeof value !== "string") return "";
  const label = value.trim();
  return label && label.length <= 80 && !/[\u0000-\u001f\u007f]/.test(label) ? label : "";
}

function validProductId(value) {
  if (typeof value !== "string") return "";
  const id = value.trim().toLowerCase();
  return PRODUCT_ID_PATTERN.test(id) ? id : "";
}

function publicLicense(license) {
  const deviceKeyHash = String(license.device_key_hash || "");
  const revokedAt = license.revoked_at || null;
  return {
    id: String(license.id),
    productId: String(license.product_id || ""),
    label: String(license.label || ""),
    keyPrefix: String(license.key_prefix || ""),
    status: revokedAt ? "revoked" : deviceKeyHash ? "paired" : "unpaired",
    deviceKeyId: deviceKeyHash ? deviceKeyHash.slice(0, 16) : "",
    deviceKeyType: String(license.device_key_type || ""),
    createdByEmail: String(license.created_by_email || ""),
    createdAt: license.created_at || null,
    pairedAt: license.paired_at || null,
    lastSeenAt: license.last_seen_at || null,
    revokedAt,
    revokedByEmail: String(license.revoked_by_email || "")
  };
}

function makeProductLicenseAdminHandler({
  envProvider = () => process.env,
  fetchImpl = (...args) => fetch(...args),
  storeFactory = (options) => createProductLicenseStore(options),
  now = () => Date.now(),
  keyGenerator = generateProductKey
} = {}) {
  return async function productLicenseAdminHandler(req, res) {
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
    if (role !== "owner") {
      return sendJson(res, 403, { ok: false, error: "studio_access_required" });
    }
    if (!config.adminConfigured) return sendJson(res, 503, { ok: false, error: "product_license_store_not_configured" });

    const store = storeFactory({ env, fetchImpl });
    if (!store?.status?.configured) return sendJson(res, 503, { ok: false, error: "product_license_store_not_configured" });

    if (method === "GET" && action === "list") {
      const listed = await store.listLicenses();
      if (!listed.ok) return sendJson(res, 503, { ok: false, error: "product_license_store_unavailable" });
      return sendJson(res, 200, { ok: true, licenses: listed.licenses.map(publicLicense) });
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
    const timestamp = new Date(typeof now === "function" ? now() : now).toISOString();

    if (action === "create") {
      if (!hasOnlyKeys(body, new Set(["productId", "label"]))) {
        return sendJson(res, 400, { ok: false, error: "request_fields_invalid" });
      }
      const productId = validProductId(body.productId);
      const label = validLabel(body.label);
      if (!productId) return sendJson(res, 400, { ok: false, error: "product_id_invalid" });
      if (!label) return sendJson(res, 400, { ok: false, error: "license_label_invalid" });

      let secret;
      try { secret = keyGenerator(); } catch { return sendJson(res, 500, { ok: false, error: "product_key_generation_failed" }); }
      const keyHash = hashProductKey(secret);
      if (!keyHash) return sendJson(res, 500, { ok: false, error: "product_key_generation_failed" });
      const id = crypto.randomUUID();
      const inserted = await store.insertLicense({
        id,
        product_id: productId,
        label,
        key_prefix: secret.slice(0, 10),
        key_hash: keyHash,
        created_by_user_id: actorId,
        created_by_email: actorEmail,
        created_at: timestamp
      });
      if (!inserted.ok) return sendJson(res, 503, { ok: false, error: "product_license_store_unavailable" });
      return sendJson(res, 201, { ok: true, license: publicLicense(inserted.license), secret });
    }

    if (action === "revoke") {
      if (!hasOnlyKeys(body, new Set(["id"]))) return sendJson(res, 400, { ok: false, error: "request_fields_invalid" });
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!LICENSE_ID_PATTERN.test(id)) return sendJson(res, 400, { ok: false, error: "license_id_invalid" });
      const revoked = await store.revokeLicense(id.toLowerCase(), {
        revokedAt: timestamp,
        actorId,
        actorEmail
      });
      if (!revoked.ok) return sendJson(res, 503, { ok: false, error: "product_license_store_unavailable" });
      if (!revoked.license) return sendJson(res, 404, { ok: false, error: "active_license_not_found" });
      return sendJson(res, 200, { ok: true, license: publicLicense(revoked.license) });
    }

    return sendJson(res, 404, { ok: false, error: "not_found" });
  };
}

const handler = makeProductLicenseAdminHandler();
handler.makeProductLicenseAdminHandler = makeProductLicenseAdminHandler;
handler.publicLicense = publicLicense;
handler.readBody = readBody;
handler.validProductId = validProductId;
module.exports = handler;
