"use strict";

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const RESOURCE_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function cleanString(value, max = 0) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return max > 0 ? trimmed.slice(0, max) : trimmed;
}

function readStoreConfig(env = process.env) {
  let url = null;
  const rawUrl = cleanString(env.SUPABASE_URL, 500);
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash) {
      url = parsed.href.replace(/\/$/, "");
    }
  } catch {
    url = null;
  }
  const serviceRoleKey = cleanString(env.SUPABASE_SERVICE_ROLE_KEY, 8000);
  const timeoutCandidate = Number(env.SUPABASE_TIMEOUT_MS);
  const missing = [];
  if (!rawUrl) missing.push("SUPABASE_URL");
  else if (!url) missing.push("SUPABASE_URL_INVALID");
  if (!serviceRoleKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  return Object.freeze({
    configured: missing.length === 0,
    url,
    serviceRoleKey,
    timeoutMs: Number.isFinite(timeoutCandidate) && timeoutCandidate > 0
      ? Math.min(Math.floor(timeoutCandidate), 30_000)
      : DEFAULT_TIMEOUT_MS,
    missing: Object.freeze(missing)
  });
}

async function readResponse(response, limit = MAX_RESPONSE_BYTES) {
  const declared = Number(response.headers?.get?.("content-length") || 0);
  if (declared > limit) {
    await response.body?.cancel?.().catch?.(() => {});
    return { tooLarge: true };
  }
  let text = "";
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return { tooLarge: true };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } else {
    text = await response.text();
    if (Buffer.byteLength(text, "utf8") > limit) return { tooLarge: true };
  }
  if (!text) return { value: null };
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { invalid: true };
  }
}

function createIntegrationStore({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = readStoreConfig(env);

  async function request(path, {
    method = "GET",
    body,
    signal,
    prefer,
    maxResponseBytes = MAX_RESPONSE_BYTES
  } = {}) {
    if (!config.configured) return { ok: false, reason: "store_not_configured" };
    if (typeof fetchImpl !== "function") return { ok: false, reason: "store_fetch_unavailable" };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), config.timeoutMs);
    const abortFromCaller = () => controller.abort("cancelled");
    if (signal && typeof signal.addEventListener === "function") {
      if (signal.aborted) controller.abort("cancelled");
      else signal.addEventListener("abort", abortFromCaller, { once: true });
    }
    try {
      const response = await fetchImpl(`${config.url}${path}`, {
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
      if (response.status >= 300 && response.status < 400) {
        return { ok: false, reason: "store_redirect_blocked", status: response.status };
      }
      if (!response.ok) return { ok: false, reason: "store_http_error", status: response.status };
      const parsed = await readResponse(response, maxResponseBytes);
      if (parsed.tooLarge) return { ok: false, reason: "store_response_too_large" };
      if (parsed.invalid) return { ok: false, reason: "store_response_invalid" };
      return { ok: true, value: parsed.value };
    } catch {
      return {
        ok: false,
        reason: controller.signal.aborted ? "store_request_aborted" : "store_network_error"
      };
    } finally {
      clearTimeout(timeout);
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", abortFromCaller);
      }
    }
  }

  async function rpc(name, payload, signal) {
    const result = await request(`/rest/v1/rpc/${encodeURIComponent(name)}`, {
      method: "POST",
      body: payload,
      signal,
      maxResponseBytes: MAX_RESPONSE_BYTES
    });
    if (!result.ok) return result;
    return { ok: true, value: result.value };
  }

  async function getResource(projectId, resource, recordId, signal) {
    if (typeof projectId !== "string" || !projectId || !RESOURCE_PATTERN.test(resource) || !ID_PATTERN.test(recordId)) {
      return { ok: false, reason: "resource_id_invalid" };
    }
    const query = new URLSearchParams({
      select: "project_id,owner_uid,resource,record_id,data,revision,created_at,updated_at",
      project_id: `eq.${projectId}`,
      resource: `eq.${resource}`,
      record_id: `eq.${recordId}`,
      limit: "1"
    });
    const result = await request(`/rest/v1/integration_resources?${query}`, { signal });
    if (!result.ok) return result;
    const row = Array.isArray(result.value) ? result.value[0] : null;
    return { ok: true, row: row || null };
  }

  async function listResources(projectId, resource, {
    limit = 50,
    offset = 0,
    excludeRecordType,
    recordType,
    status,
    state,
    signal
  } = {}) {
    if (typeof projectId !== "string" || !projectId || !RESOURCE_PATTERN.test(resource)) {
      return { ok: false, reason: "resource_id_invalid" };
    }
    const query = new URLSearchParams({
      select: "project_id,owner_uid,resource,record_id,data,revision,created_at,updated_at",
      project_id: `eq.${projectId}`,
      resource: `eq.${resource}`,
      order: "updated_at.desc,record_id.asc",
      limit: String(Math.max(1, Math.min(101, Math.floor(Number(limit) || 50)))),
      offset: String(Math.max(0, Math.min(100_000, Math.floor(Number(offset) || 0))))
    });
    if (excludeRecordType) query.set("data->>recordType", `neq.${excludeRecordType}`);
    if (recordType) query.set("data->>recordType", `eq.${recordType}`);
    if (status) query.set("data->>status", `eq.${status}`);
    if (state) query.set("data->>state", `eq.${state}`);
    const result = await request(`/rest/v1/integration_resources?${query}`, { signal });
    if (!result.ok) return result;
    return { ok: true, rows: Array.isArray(result.value) ? result.value : [] };
  }

  async function writeResource({ projectId, ownerUid = null, resource, recordId, data, expectedRevision = null, mode, audit }, signal) {
    if (
      typeof projectId !== "string" || !projectId ||
      !RESOURCE_PATTERN.test(resource) || !ID_PATTERN.test(recordId) ||
      !["create", "update", "delete"].includes(mode)
    ) return { ok: false, reason: "resource_id_invalid" };
    const result = await rpc("integration_write_resource", {
      p_project_id: projectId,
      p_owner_uid: ownerUid,
      p_resource: resource,
      p_record_id: recordId,
      p_data: data === undefined ? null : data,
      p_expected_revision: expectedRevision,
      p_mode: mode,
      p_audit: audit
    }, signal);
    if (!result.ok) return result;
    return { ok: true, result: result.value };
  }

  async function writeAudit(event, signal) {
    const result = await rpc("integration_log_api_event", { p_event: event }, signal);
    return result.ok ? { ok: true } : result;
  }

  async function consumeRateLimit(keyHash, limit, signal) {
    if (!/^[a-f0-9]{64}$/.test(String(keyHash || ""))) {
      return { ok: false, reason: "rate_limit_key_invalid" };
    }
    const bounded = Math.max(1, Math.min(600, Math.floor(Number(limit) || 60)));
    const result = await rpc("integration_consume_api_rate_limit", {
      p_key_hash: keyHash,
      p_limit: bounded
    }, signal);
    if (!result.ok) return result;
    const value = result.value;
    if (!value || typeof value !== "object" || typeof value.allowed !== "boolean") {
      return { ok: false, reason: "rate_limit_response_invalid" };
    }
    return { ok: true, ...value };
  }

  return Object.freeze({
    status: Object.freeze({ configured: config.configured, missing: config.missing }),
    getResource,
    listResources,
    writeResource,
    writeAudit,
    consumeRateLimit
  });
}

module.exports = {
  readStoreConfig,
  createIntegrationStore
};
