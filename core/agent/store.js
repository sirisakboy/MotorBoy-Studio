"use strict";

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanString(value, max = 0) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return max > 0 ? trimmed.slice(0, max) : trimmed;
}

function supabaseUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

function publicStoreStatus(config) {
  return Object.freeze({
    configured: config.configured,
    provider: config.configured ? "supabase-postgres" : null,
    missing: Object.freeze([...config.missing])
  });
}

function readStoreConfig(env = process.env) {
  const url = supabaseUrl(cleanString(env.SUPABASE_URL, 500));
  const serviceRoleKey = cleanString(env.SUPABASE_SERVICE_ROLE_KEY, 8000);
  const timeoutCandidate = Number(env.SUPABASE_TIMEOUT_MS);
  const missing = [];
  if (!cleanString(env.SUPABASE_URL, 500)) missing.push("SUPABASE_URL");
  else if (!url) missing.push("SUPABASE_URL_INVALID");
  if (!serviceRoleKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  return {
    configured: missing.length === 0,
    url,
    serviceRoleKey,
    timeoutMs: Number.isFinite(timeoutCandidate) && timeoutCandidate > 0
      ? Math.min(Math.floor(timeoutCandidate), 30_000)
      : DEFAULT_TIMEOUT_MS,
    missing
  };
}

async function readResponse(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { tooLarge: true };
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
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { invalid: true };
  }
}

function createAgentStore({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = readStoreConfig(env);

  async function request(path, { method = "GET", body, signal } = {}) {
    if (!config.configured) {
      return { ok: false, reason: "store_not_configured", missing: [...config.missing] };
    }
    if (typeof fetchImpl !== "function") return { ok: false, reason: "store_fetch_unavailable" };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), config.timeoutMs);
    const abortFromCaller = () => controller.abort("cancelled");
    if (signal && typeof signal.addEventListener === "function") {
      if (signal.aborted) controller.abort("cancelled");
      else signal.addEventListener("abort", abortFromCaller, { once: true });
    }
    let response;
    try {
      response = await fetchImpl(`${config.url}${path}`, {
        method,
        headers: {
          "apikey": config.serviceRoleKey,
          "Authorization": `Bearer ${config.serviceRoleKey}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "manual",
        signal: controller.signal
      });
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
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, reason: "store_redirect_blocked", status: response.status };
    }
    if (!response.ok) return { ok: false, reason: "store_http_error", status: response.status };
    const parsed = await readResponse(response, MAX_RESPONSE_BYTES);
    if (parsed.tooLarge) return { ok: false, reason: "store_response_too_large" };
    if (parsed.invalid) return { ok: false, reason: "store_response_invalid" };
    return { ok: true, value: parsed.value };
  }

  async function rpc(name, payload, signal) {
    const result = await request(`/rest/v1/rpc/${name}`, { method: "POST", body: payload, signal });
    if (!result.ok) return result;
    return { ok: true, value: result.value };
  }

  async function enqueue(job, signal) {
    const result = await rpc("enqueue_agent_job", {
      p_idempotency_key: job.idempotencyKey,
      p_request: job.request,
      p_requested_by: job.requestedBy,
      p_tool_names: job.toolNames,
      p_requires_approval: job.requiresApproval,
      p_max_attempts: job.maxAttempts || 3
    }, signal);
    return result.ok ? { ok: true, job: result.value } : result;
  }

  async function claim(workerId, { limit = 1, leaseSeconds = 240, signal } = {}) {
    const result = await rpc("claim_agent_jobs", {
      p_worker_id: workerId,
      p_limit: limit,
      p_lease_seconds: leaseSeconds
    }, signal);
    if (!result.ok) return result;
    return { ok: true, jobs: Array.isArray(result.value) ? result.value : [] };
  }

  async function complete(jobId, leaseId, resultPayload, signal) {
    const result = await rpc("complete_agent_job", {
      p_job_id: jobId,
      p_lease_id: leaseId,
      p_result: resultPayload
    }, signal);
    return result.ok ? { ok: true, job: result.value } : result;
  }

  async function fail(jobId, leaseId, error, retryable, signal) {
    const result = await rpc("fail_agent_job", {
      p_job_id: jobId,
      p_lease_id: leaseId,
      p_error: error,
      p_retryable: retryable
    }, signal);
    return result.ok ? { ok: true, job: result.value } : result;
  }

  async function approve(jobId, approvedBy, signal) {
    const result = await rpc("approve_agent_job", {
      p_job_id: jobId,
      p_approved_by: approvedBy
    }, signal);
    return result.ok ? { ok: true, job: result.value } : result;
  }

  async function appendEvent(jobId, kind, data, signal) {
    const result = await rpc("append_agent_job_event", {
      p_job_id: jobId,
      p_kind: kind,
      p_data: data
    }, signal);
    return result.ok ? { ok: true, eventId: result.value } : result;
  }

  async function recordAudit(entry, signal) {
    const result = await rpc("record_agent_audit", {
      p_actor: entry.actor,
      p_action: entry.action,
      p_job_id: entry.jobId || null,
      p_request_id: entry.requestId || null,
      p_metadata: entry.metadata || {}
    }, signal);
    return result.ok ? { ok: true, auditId: result.value } : result;
  }

  async function getJob(jobId, signal) {
    if (typeof jobId !== "string" || !UUID_PATTERN.test(jobId)) {
      return { ok: false, reason: "job_id_invalid" };
    }
    const result = await request(
      `/rest/v1/agent_jobs?id=eq.${encodeURIComponent(jobId)}&select=*`,
      { signal }
    );
    if (!result.ok) return result;
    const job = Array.isArray(result.value) ? result.value[0] : null;
    return job ? { ok: true, job } : { ok: false, reason: "job_not_found" };
  }

  async function getEvents(jobId, signal) {
    if (typeof jobId !== "string" || !UUID_PATTERN.test(jobId)) {
      return { ok: false, reason: "job_id_invalid" };
    }
    const result = await request(
      `/rest/v1/agent_job_events?job_id=eq.${encodeURIComponent(jobId)}&select=*&order=id.asc&limit=200`,
      { signal }
    );
    return result.ok ? { ok: true, events: Array.isArray(result.value) ? result.value : [] } : result;
  }

  async function submitStudySource(source, signal) {
    const result = await rpc("submit_study_source", {
      p_url: source.url,
      p_origin: source.origin,
      p_path: source.path,
      p_title: source.title || "",
      p_refresh_interval_minutes: source.refreshIntervalMinutes || 1440
    }, signal);
    return result.ok ? { ok: true, source: result.value } : result;
  }

  async function listStudySources(limit = 100, signal) {
    const bounded = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
    const result = await request(
      `/rest/v1/study_sources?select=id,url,origin,path,title,status,refresh_interval_minutes,next_study_at,last_content_hash,last_error,created_at,updated_at,last_studied_at&order=updated_at.desc&limit=${bounded}`,
      { signal }
    );
    return result.ok ? { ok: true, sources: Array.isArray(result.value) ? result.value : [] } : result;
  }

  async function getStudySource(sourceId, signal) {
    if (typeof sourceId !== "string" || !UUID_PATTERN.test(sourceId)) {
      return { ok: false, reason: "study_source_id_invalid" };
    }
    const result = await request(
      `/rest/v1/study_sources?id=eq.${encodeURIComponent(sourceId)}&select=*&limit=1`,
      { signal }
    );
    if (!result.ok) return result;
    const source = Array.isArray(result.value) ? result.value[0] : null;
    return source ? { ok: true, source } : { ok: false, reason: "study_source_not_found" };
  }

  async function getStudySourceByUrl(url, signal) {
    const result = await request(
      `/rest/v1/study_sources?url=eq.${encodeURIComponent(url)}&select=*&limit=1`,
      { signal }
    );
    if (!result.ok) return result;
    const source = Array.isArray(result.value) ? result.value[0] : null;
    return source ? { ok: true, source } : { ok: false, reason: "study_source_not_found" };
  }

  async function claimStudySources(workerId, { limit = 3, leaseSeconds = 240, signal } = {}) {
    const result = await rpc("claim_study_sources", {
      p_worker_id: workerId,
      p_limit: limit,
      p_lease_seconds: leaseSeconds
    }, signal);
    return result.ok ? { ok: true, sources: Array.isArray(result.value) ? result.value : [] } : result;
  }

  async function recordStudyKnowledge(sourceId, knowledge, { leaseId = null, signal } = {}) {
    if (typeof sourceId !== "string" || !UUID_PATTERN.test(sourceId)) {
      return { ok: false, reason: "study_source_id_invalid" };
    }
    const result = await rpc("record_study_result", {
      p_source_id: sourceId,
      p_lease_id: leaseId,
      p_knowledge: knowledge
    }, signal);
    return result.ok ? { ok: true, knowledge: result.value } : result;
  }

  async function touchStudySource(sourceId, leaseId, contentHash, signal) {
    if (typeof sourceId !== "string" || !UUID_PATTERN.test(sourceId)) {
      return { ok: false, reason: "study_source_id_invalid" };
    }
    const result = await rpc("touch_study_source", {
      p_source_id: sourceId,
      p_lease_id: leaseId,
      p_content_hash: contentHash
    }, signal);
    return result.ok ? { ok: true, source: result.value } : result;
  }

  async function failStudySource(sourceId, leaseId, error, retryable = true, signal) {
    if (typeof sourceId !== "string" || !UUID_PATTERN.test(sourceId)) {
      return { ok: false, reason: "study_source_id_invalid" };
    }
    const result = await rpc("fail_study_source", {
      p_source_id: sourceId,
      p_lease_id: leaseId,
      p_error: String(error || "study_failed").slice(0, 500),
      p_retryable: Boolean(retryable)
    }, signal);
    return result.ok ? { ok: true, source: result.value } : result;
  }

  async function listStudyKnowledge(limit = 200, signal) {
    const bounded = Math.max(1, Math.min(500, Math.floor(Number(limit) || 200)));
    const result = await request(
      `/rest/v1/study_knowledge?select=*&order=updated_at.desc&limit=${bounded}`,
      { signal }
    );
    return result.ok ? { ok: true, knowledge: Array.isArray(result.value) ? result.value : [] } : result;
  }

  async function searchStudioSkills({ query = "", subdomain = "", category = "", limit = 10 } = {}, signal) {
    const result = await rpc("search_studio_skills", {
      p_query: String(query).slice(0, 200),
      p_subdomain: String(subdomain).slice(0, 120),
      p_category: String(category).slice(0, 40),
      p_limit: Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)))
    }, signal);
    return result.ok ? { ok: true, skills: Array.isArray(result.value) ? result.value : [] } : result;
  }

  async function getStudioSkill(name, signal) {
    const result = await rpc("get_studio_skill", {
      p_name: String(name || "").slice(0, 200)
    }, signal);
    if (!result.ok) return result;
    const skill = Array.isArray(result.value) ? result.value[0] : null;
    return skill ? { ok: true, skill } : { ok: false, reason: "studio_skill_not_found" };
  }

  async function searchStudioEcuFiles({
    query = "",
    category = "",
    limit = 20,
    make = "",
    model = "",
    fileRole = ""
  } = {}, signal) {
    const result = await rpc("search_studio_ecu_files", {
      p_query: String(query).slice(0, 200),
      p_category: String(category).slice(0, 40),
      p_limit: Math.max(1, Math.min(100, Math.floor(Number(limit) || 20))),
      p_make: String(make).slice(0, 100),
      p_model: String(model).slice(0, 200),
      p_file_role: String(fileRole).slice(0, 40)
    }, signal);
    return result.ok ? { ok: true, files: Array.isArray(result.value) ? result.value : [] } : result;
  }

  async function studioCatalogStats(signal) {
    const result = await rpc("studio_catalog_stats", {}, signal);
    return result.ok ? { ok: true, stats: result.value || {} } : result;
  }

  async function studioSkillMenu(signal) {
    const result = await rpc("studio_skill_menu", {}, signal);
    return result.ok ? { ok: true, menu: result.value || {} } : result;
  }

  async function listStudioSkills({
    collection = "",
    subdomain = "",
    category = "",
    limit = 50,
    offset = 0
  } = {}, signal) {
    const result = await rpc("list_studio_skills", {
      p_collection: String(collection).slice(0, 100),
      p_subdomain: String(subdomain).slice(0, 120),
      p_category: String(category).slice(0, 40),
      p_limit: Math.max(1, Math.min(100, Math.floor(Number(limit) || 50))),
      p_offset: Math.max(0, Math.min(100000, Math.floor(Number(offset) || 0)))
    }, signal);
    if (!result.ok) return result;
    const rows = Array.isArray(result.value) ? result.value : [];
    return {
      ok: true,
      skills: rows,
      total: rows.length ? Number(rows[0].total_count) || rows.length : 0
    };
  }

  async function getStudioSkillById(id, signal) {
    if (typeof id !== "string" || !UUID_PATTERN.test(id)) {
      return { ok: false, reason: "studio_skill_id_invalid" };
    }
    const result = await rpc("get_studio_skill_by_id", { p_id: id }, signal);
    if (!result.ok) return result;
    const skill = Array.isArray(result.value) ? result.value[0] : null;
    return skill ? { ok: true, skill } : { ok: false, reason: "studio_skill_not_found" };
  }

  async function getStudioSkillByRef(collection, name, signal) {
    const result = await rpc("get_studio_skill_by_ref", {
      p_collection: String(collection || "").slice(0, 100),
      p_name: String(name || "").slice(0, 200)
    }, signal);
    if (!result.ok) return result;
    const skill = Array.isArray(result.value) ? result.value[0] : null;
    return skill ? { ok: true, skill } : { ok: false, reason: "studio_skill_not_found" };
  }

  async function getStudioEcuById(id, signal) {
    if (typeof id !== "string" || !UUID_PATTERN.test(id)) {
      return { ok: false, reason: "studio_ecu_id_invalid" };
    }
    const result = await rpc("get_studio_ecu_by_id", { p_id: id }, signal);
    if (!result.ok) return result;
    const file = Array.isArray(result.value) ? result.value[0] : null;
    return file ? { ok: true, file } : { ok: false, reason: "studio_ecu_file_not_found" };
  }

  return Object.freeze({
    status: publicStoreStatus(config),
    enqueue,
    claim,
    complete,
    fail,
    approve,
    appendEvent,
    recordAudit,
    getJob,
    getEvents,
    submitStudySource,
    listStudySources,
    getStudySource,
    getStudySourceByUrl,
    claimStudySources,
    recordStudyKnowledge,
    touchStudySource,
    failStudySource,
    listStudyKnowledge,
    searchStudioSkills,
    getStudioSkill,
    searchStudioEcuFiles,
    studioCatalogStats,
    studioSkillMenu,
    listStudioSkills,
    getStudioSkillById,
    getStudioSkillByRef,
    getStudioEcuById
  });
}

module.exports = {
  UUID_PATTERN,
  readStoreConfig,
  createAgentStore
};
