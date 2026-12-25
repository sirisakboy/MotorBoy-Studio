"use strict";

const { readStoreConfig } = require("../agent/store");

const TOKEN_PUBLIC_COLUMNS = [
  "id", "label", "token_prefix", "scopes", "rate_limit_per_minute",
  "created_by_email", "created_at", "updated_by_email", "updated_at",
  "expires_at", "revoked_at", "revoked_by_email", "last_used_at", "last_used_ip"
].join(",");
const TOKEN_AUTH_COLUMNS = [
  "id", "label", "token_hash", "scopes", "rate_limit_per_minute",
  "expires_at", "revoked_at"
].join(",");
const MAX_RESPONSE_BYTES = 1024 * 1024;

async function parseResponse(response, maxBytes = MAX_RESPONSE_BYTES) {
  let text;
  try {
    text = await response.text();
  } catch {
    return { ok: false, reason: "token_store_response_unreadable" };
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) return { ok: false, reason: "token_store_response_too_large" };
  if (!text.trim()) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: "token_store_response_invalid" };
  }
}

function createApiTokenStore({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = readStoreConfig(env);

  async function request(path, { method = "GET", body, prefer } = {}) {
    if (!config.configured) {
      return { ok: false, reason: "token_store_not_configured", missing: [...config.missing] };
    }
    if (typeof fetchImpl !== "function") return { ok: false, reason: "token_store_fetch_unavailable" };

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
        reason: controller.signal.aborted ? "token_store_request_timeout" : "token_store_network_error"
      };
    } finally {
      clearTimeout(timeout);
    }

    if (response.status >= 300 && response.status < 400) {
      return { ok: false, reason: "token_store_redirect_blocked" };
    }
    if (!response.ok) return { ok: false, reason: "token_store_http_error", status: response.status };
    const parsed = await parseResponse(response);
    return parsed.ok ? { ok: true, value: parsed.value } : parsed;
  }

  async function listTokens() {
    const query = new URLSearchParams({ select: TOKEN_PUBLIC_COLUMNS, order: "created_at.desc" });
    const result = await request(`/rest/v1/studio_api_tokens?${query}`);
    if (!result.ok) return result;
    return { ok: true, tokens: Array.isArray(result.value) ? result.value : [] };
  }

  async function getTokenById(id) {
    const query = new URLSearchParams({ select: TOKEN_AUTH_COLUMNS, id: `eq.${id}`, limit: "1" });
    const result = await request(`/rest/v1/studio_api_tokens?${query}`);
    if (!result.ok) return result;
    const token = Array.isArray(result.value) ? result.value[0] || null : null;
    return { ok: true, token };
  }

  async function insertToken(record) {
    const query = new URLSearchParams({ select: TOKEN_PUBLIC_COLUMNS });
    const result = await request(`/rest/v1/studio_api_tokens?${query}`, {
      method: "POST",
      body: record,
      prefer: "return=representation"
    });
    if (!result.ok) return result;
    const token = Array.isArray(result.value) ? result.value[0] || null : null;
    return token ? { ok: true, token } : { ok: false, reason: "token_store_insert_empty" };
  }

  async function updateToken(id, patch) {
    const query = new URLSearchParams({ select: TOKEN_PUBLIC_COLUMNS, id: `eq.${id}`, revoked_at: "is.null" });
    const result = await request(`/rest/v1/studio_api_tokens?${query}`, {
      method: "PATCH",
      body: patch,
      prefer: "return=representation"
    });
    if (!result.ok) return result;
    const token = Array.isArray(result.value) ? result.value[0] || null : null;
    return { ok: true, token };
  }

  async function touchToken(id, { usedAt, ip }) {
    const query = new URLSearchParams({ id: `eq.${id}`, revoked_at: "is.null" });
    const result = await request(`/rest/v1/studio_api_tokens?${query}`, {
      method: "PATCH",
      body: { last_used_at: usedAt, last_used_ip: ip || null },
      prefer: "return=minimal"
    });
    return result.ok ? { ok: true } : result;
  }

  async function revokeToken(id, { revokedAt, actorId, actorEmail }) {
    const query = new URLSearchParams({ select: TOKEN_PUBLIC_COLUMNS, id: `eq.${id}`, revoked_at: "is.null" });
    const result = await request(`/rest/v1/studio_api_tokens?${query}`, {
      method: "PATCH",
      body: {
        revoked_at: revokedAt,
        revoked_by_user_id: actorId,
        revoked_by_email: actorEmail,
        updated_at: revokedAt,
        updated_by_user_id: actorId,
        updated_by_email: actorEmail
      },
      prefer: "return=representation"
    });
    if (!result.ok) return result;
    const token = Array.isArray(result.value) ? result.value[0] || null : null;
    return { ok: true, token };
  }

  async function consumeRateLimit(keyHash, limit) {
    const result = await request("/rest/v1/rpc/integration_consume_api_rate_limit", {
      method: "POST",
      body: { p_key_hash: keyHash, p_limit: limit }
    });
    if (!result.ok) return result;
    const value = result.value;
    if (!value || typeof value !== "object" || typeof value.allowed !== "boolean") {
      return { ok: false, reason: "token_rate_limit_response_invalid" };
    }
    return { ok: true, ...value };
  }

  async function writeIntegrationAudit(event) {
    const result = await request("/rest/v1/rpc/integration_log_api_event", {
      method: "POST",
      body: { p_event: event }
    });
    return result.ok ? { ok: true } : result;
  }

  return Object.freeze({
    status: Object.freeze({ configured: config.configured, missing: [...config.missing] }),
    listTokens,
    getTokenById,
    insertToken,
    updateToken,
    touchToken,
    revokeToken,
    consumeRateLimit,
    writeIntegrationAudit
  });
}

module.exports = { createApiTokenStore, TOKEN_PUBLIC_COLUMNS, TOKEN_AUTH_COLUMNS, parseResponse };
