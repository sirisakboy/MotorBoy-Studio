"use strict";

const { loadAllowlist, validateStudyUrl } = require("../../study/allowlist");
const { studyUrl } = require("../../study/engine");
const {
  createAgentStore,
  createModelProvider,
  requestOidcToken,
  sendJson,
  methodNotAllowed,
  rateLimit,
  retryAfter,
  readJson,
  studyErrorStatus,
  refreshMinutes,
  publicKnowledge
} = require("../../study/http");

module.exports = async function studyRun(req, res) {
  if (req.method !== "POST") {
    methodNotAllowed(res, "POST");
    return;
  }
  const rate = rateLimit(req, "study-run", 12, 60 * 60_000);
  if (!rate.allowed) {
    sendJson(res, 429, { ok: false, error: "rate_limited" }, { "Retry-After": retryAfter(rate) });
    return;
  }
  const body = await readJson(req);
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.reason });
    return;
  }
  const store = createAgentStore();
  let source = null;
  let rawUrl = body.value.url;
  if (body.value.sourceId !== undefined) {
    if (!store.status.configured) {
      sendJson(res, 503, { ok: false, error: "study_store_not_configured", missing: store.status.missing });
      return;
    }
    const found = await store.getStudySource(body.value.sourceId);
    if (!found.ok) {
      sendJson(res, 404, { ok: false, error: found.reason });
      return;
    }
    source = found.source;
    rawUrl = source.url;
  }
  const validated = validateStudyUrl(rawUrl, loadAllowlist());
  if (!validated.ok) {
    sendJson(res, studyErrorStatus(validated.error), { ok: false, error: validated.error });
    return;
  }
  if (store.status.configured && !source) {
    const submitted = await store.submitStudySource({
      url: validated.url,
      origin: validated.origin,
      path: validated.path,
      title: "",
      refreshIntervalMinutes: refreshMinutes(body.value.refreshHours === undefined ? 24 : body.value.refreshHours) || 1440
    });
    if (submitted.ok) source = submitted.source;
  }

  const provider = createModelProvider({ oidcToken: requestOidcToken(req) });
  const result = await studyUrl(validated.url, { allowlist: loadAllowlist(), provider });
  if (!result.ok) {
    if (source?.id) await store.failStudySource(source.id, null, result.error, false);
    sendJson(res, studyErrorStatus(result.error), {
      ok: false,
      error: result.error,
      status: result.status,
      url: validated.url,
      ...(result.redirectUrl ? { redirectUrl: result.redirectUrl } : {})
    });
    return;
  }

  let durable = false;
  let storageWarning = null;
  let storedKnowledge = null;
  if (source?.id && store.status.configured) {
    const stored = await store.recordStudyKnowledge(source.id, result.knowledge);
    if (stored.ok) {
      durable = true;
      storedKnowledge = stored.knowledge;
    } else {
      storageWarning = stored.reason || "study_store_failed";
    }
  }
  sendJson(res, 200, {
    ok: true,
    durable,
    storageWarning,
    source: {
      id: source?.id || null,
      url: validated.url,
      origin: validated.origin,
      path: validated.path
    },
    knowledge: storedKnowledge ? publicKnowledge(storedKnowledge) : result.knowledge,
    note: durable
      ? "Stored as durable model-readable knowledge. The source was read once; no links were followed."
      : "Supabase is not configured. This response is not durable server-side model memory; export it or configure Supabase."
  });
};
