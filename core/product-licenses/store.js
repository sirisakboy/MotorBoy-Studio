"use strict";

const { readStoreConfig } = require("../agent/store");

const LICENSE_PUBLIC_COLUMNS = [
  "id", "product_id", "label", "key_prefix", "created_by_user_id", "created_by_email",
  "created_at", "paired_at", "device_key_hash", "device_key_type", "last_seen_at",
  "revoked_at", "revoked_by_user_id", "revoked_by_email"
].join(",");
const LICENSE_AUTH_COLUMNS = [
  "id", "product_id", "label", "key_hash", "key_prefix", "device_key_hash",
  "device_key_type", "paired_at", "revoked_at", "last_seen_at"
].join(",");
const MAX_RESPONSE_BYTES = 512 * 1024;
const HASH_PATTERN = /^[a-f0-9]{64}$/i;
const LICENSE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function parseResponse(response, maxBytes = MAX_RESPONSE_BYTES) {
  let text;
  try {
    text = await response.text();
  } catch {
    return { ok: false, reason: "license_store_response_unreadable" };
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) return { ok: false, reason: "license_store_response_too_large" };
  if (!text.trim()) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: "license_store_response_invalid" };
  }
}

function createProductLicenseStore({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = readStoreConfig(env);

  async function request(path, { method = "GET", body, prefer } = {}) {
    if (!config.configured) {
      return { ok: false, reason: "license_store_not_configured", missing: [...config.missing] };
    }
    if (typeof fetchImpl !== "function") return { ok: false, reason: "license_store_fetch_unavailable" };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), config.timeoutMs);
    let response;
    try {
      response = await fetchImpl(`${config.url}${path}`, {
        method,
        headers: {
          apikey: config.serviceRoleKey,
          Authorization: `Bearer ${config.serviceRoleKey}`,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(prefer ? { Prefer: prefer } : {})
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "manual",
        signal: controller.signal
      });
    } catch {
      return {
        ok: false,
        reason: controller.signal.aborted ? "license_store_request_timeout" : "license_store_network_error"
      };
    } finally {
      clearTimeout(timeout);
    }

    if (response.status >= 300 && response.status < 400) return { ok: false, reason: "license_store_redirect_blocked" };
    if (!response.ok) return { ok: false, reason: "license_store_http_error", status: response.status };
    const parsed = await parseResponse(response);
    return parsed.ok ? { ok: true, value: parsed.value } : parsed;
  }

  async function rpc(name, body) {
    const result = await request(`/rest/v1/rpc/${name}`, { method: "POST", body });
    if (!result.ok) return result;
    const value = result.value;
    if (!value || typeof value !== "object" || typeof value.outcome !== "string") {
      return { ok: false, reason: "license_store_rpc_response_invalid" };
    }
    return { ok: true, ...value };
  }

  async function listLicenses() {
    const query = new URLSearchParams({ select: LICENSE_PUBLIC_COLUMNS, order: "created_at.desc" });
    const result = await request(`/rest/v1/studio_product_licenses?${query}`);
    if (!result.ok) return result;
    return { ok: true, licenses: Array.isArray(result.value) ? result.value : [] };
  }

  async function insertLicense(record) {
    const query = new URLSearchParams({ select: LICENSE_PUBLIC_COLUMNS });
    const result = await request(`/rest/v1/studio_product_licenses?${query}`, {
      method: "POST",
      body: record,
      prefer: "return=representation"
    });
    if (!result.ok) return result;
    const license = Array.isArray(result.value) ? result.value[0] || null : null;
    return license ? { ok: true, license } : { ok: false, reason: "license_store_insert_empty" };
  }

  async function getLicenseByHash(keyHash) {
    if (!HASH_PATTERN.test(String(keyHash || ""))) return { ok: false, reason: "license_key_hash_invalid" };
    const query = new URLSearchParams({ select: LICENSE_AUTH_COLUMNS, key_hash: `eq.${keyHash}`, limit: "1" });
    const result = await request(`/rest/v1/studio_product_licenses?${query}`);
    if (!result.ok) return result;
    return { ok: true, license: Array.isArray(result.value) ? result.value[0] || null : null };
  }

  async function getLicenseById(id) {
    if (!LICENSE_ID_PATTERN.test(String(id || ""))) return { ok: false, reason: "license_id_invalid" };
    const query = new URLSearchParams({ select: LICENSE_AUTH_COLUMNS, id: `eq.${id}`, limit: "1" });
    const result = await request(`/rest/v1/studio_product_licenses?${query}`);
    if (!result.ok) return result;
    return { ok: true, license: Array.isArray(result.value) ? result.value[0] || null : null };
  }

  async function revokeLicense(id, { revokedAt, actorId, actorEmail }) {
    if (!LICENSE_ID_PATTERN.test(String(id || ""))) return { ok: false, reason: "license_id_invalid" };
    const query = new URLSearchParams({ select: LICENSE_PUBLIC_COLUMNS, id: `eq.${id}`, revoked_at: "is.null" });
    const result = await request(`/rest/v1/studio_product_licenses?${query}`, {
      method: "PATCH",
      body: {
        revoked_at: revokedAt,
        revoked_by_user_id: actorId,
        revoked_by_email: actorEmail
      },
      prefer: "return=representation"
    });
    if (!result.ok) return result;
    return { ok: true, license: Array.isArray(result.value) ? result.value[0] || null : null };
  }

  async function bindLicense({ keyHash, deviceKeyHash, deviceKeyType }) {
    if (!HASH_PATTERN.test(String(keyHash || "")) || !HASH_PATTERN.test(String(deviceKeyHash || ""))) {
      return { ok: false, reason: "license_binding_arguments_invalid" };
    }
    return rpc("studio_bind_product_license", {
      p_key_hash: keyHash,
      p_device_key_hash: deviceKeyHash,
      p_device_key_type: deviceKeyType
    });
  }

  async function checkLicense({ id, deviceKeyHash, deviceKeyType }) {
    if (!LICENSE_ID_PATTERN.test(String(id || "")) || !HASH_PATTERN.test(String(deviceKeyHash || ""))) {
      return { ok: false, reason: "license_check_arguments_invalid" };
    }
    return rpc("studio_check_product_license", {
      p_license_id: id,
      p_device_key_hash: deviceKeyHash,
      p_device_key_type: deviceKeyType
    });
  }

  async function consumeRateLimit(keyHash, limit) {
    if (!HASH_PATTERN.test(String(keyHash || "")) || !Number.isInteger(limit) || limit < 1 || limit > 600) {
      return { ok: false, reason: "license_rate_limit_arguments_invalid" };
    }
    const result = await request("/rest/v1/rpc/integration_consume_api_rate_limit", {
      method: "POST",
      body: { p_key_hash: keyHash, p_limit: limit }
    });
    if (!result.ok) return result;
    const value = result.value;
    if (!value || typeof value !== "object" || typeof value.allowed !== "boolean") {
      return { ok: false, reason: "license_rate_limit_response_invalid" };
    }
    return { ok: true, ...value };
  }

  return Object.freeze({
    status: Object.freeze({ configured: config.configured, missing: [...config.missing] }),
    listLicenses,
    insertLicense,
    getLicenseByHash,
    getLicenseById,
    revokeLicense,
    bindLicense,
    checkLicense,
    consumeRateLimit
  });
}

module.exports = {
  LICENSE_PUBLIC_COLUMNS,
  LICENSE_AUTH_COLUMNS,
  createProductLicenseStore,
  parseResponse
};
