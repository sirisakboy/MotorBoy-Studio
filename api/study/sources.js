"use strict";

const { loadAllowlist, validateStudyUrl } = require("../../core/study/allowlist");
const {
  createAgentStore,
  sendJson,
  methodNotAllowed,
  rateLimit,
  retryAfter,
  readJson,
  refreshMinutes
} = require("../../core/study/http");

module.exports = async function studySources(req, res) {
  const store = createAgentStore();
  if (req.method === "GET") {
    if (!store.status.configured) {
      sendJson(res, 200, { ok: true, durable: false, sources: [], missing: store.status.missing });
      return;
    }
    const result = await store.listStudySources(100);
    sendJson(res, result.ok ? 200 : 502, result.ok
      ? { ok: true, durable: true, sources: result.sources }
      : { ok: false, error: result.reason });
    return;
  }
  if (req.method !== "POST") {
    methodNotAllowed(res, "GET, POST");
    return;
  }
  const rate = rateLimit(req, "study-submit", 20, 60 * 60_000);
  if (!rate.allowed) {
    sendJson(res, 429, { ok: false, error: "rate_limited" }, { "Retry-After": retryAfter(rate) });
    return;
  }
  const body = await readJson(req);
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.reason });
    return;
  }
  const minutes = refreshMinutes(body.value.refreshHours === undefined ? 24 : body.value.refreshHours);
  if (!minutes) {
    sendJson(res, 400, { ok: false, error: "refresh_hours_invalid" });
    return;
  }
  const validated = validateStudyUrl(body.value.url, loadAllowlist());
  if (!validated.ok) {
    sendJson(res, validated.error === "url_not_allowlisted" ? 403 : 400, { ok: false, error: validated.error });
    return;
  }
  if (!store.status.configured) {
    sendJson(res, 503, {
      ok: false,
      error: "study_store_not_configured",
      missing: store.status.missing,
      validated: { url: validated.url, origin: validated.origin, path: validated.path }
    });
    return;
  }
  const result = await store.submitStudySource({
    url: validated.url,
    origin: validated.origin,
    path: validated.path,
    title: typeof body.value.title === "string" ? body.value.title.slice(0, 300) : "",
    refreshIntervalMinutes: minutes
  });
  sendJson(res, result.ok ? 200 : 502, result.ok
    ? { ok: true, durable: true, source: result.source }
    : { ok: false, error: result.reason });
};
