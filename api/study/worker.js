"use strict";

const crypto = require("node:crypto");
const { authorizeWorkerRequest } = require("../../core/agent/http");
const { loadAllowlist } = require("../../core/study/allowlist");
const { processClaimedSource } = require("../../core/study/scheduler");
const {
  createAgentStore,
  createModelProvider,
  requestOidcToken,
  sendJson,
  methodNotAllowed
} = require("../../core/study/http");

module.exports = async function studyWorker(req, res) {
  const auth = authorizeWorkerRequest(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.reason });
    return;
  }
  if (!["GET", "POST"].includes(req.method)) {
    methodNotAllowed(res, "GET, POST");
    return;
  }
  const store = createAgentStore();
  if (!store.status.configured) {
    sendJson(res, 503, { ok: false, error: "study_store_not_configured", missing: store.status.missing });
    return;
  }
  const workerId = `study-${process.env.VERCEL_REGION || "local"}-${crypto.randomUUID()}`;
  const claim = await store.claimStudySources(workerId, { limit: 3, leaseSeconds: 240 });
  if (!claim.ok) {
    sendJson(res, 502, { ok: false, error: claim.reason });
    return;
  }
  if (!claim.sources.length) {
    sendJson(res, 200, { ok: true, processed: 0, status: "idle" });
    return;
  }
  const provider = createModelProvider({ oidcToken: requestOidcToken(req) });
  const results = [];
  for (const source of claim.sources) {
    try {
      results.push(await processClaimedSource(source, { store, provider, allowlist: loadAllowlist() }));
    } catch {
      await store.failStudySource(source.id, source.lease_id, "study_worker_exception", true);
      results.push({ ok: false, sourceId: source.id, error: "study_worker_exception" });
    }
  }
  sendJson(res, 200, {
    ok: true,
    processed: results.length,
    succeeded: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    results
  });
};
