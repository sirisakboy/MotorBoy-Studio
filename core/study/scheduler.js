"use strict";

const { validateStudyUrl, DEFAULT_ALLOWLIST } = require("./allowlist");
const { fetchStudyPage } = require("./fetch-page");
const { compileKnowledge } = require("./summarize");

async function processClaimedSource(source, {
  store,
  provider,
  allowlist = DEFAULT_ALLOWLIST,
  fetchImpl,
  timeoutMs,
  dnsLookup
} = {}) {
  const validated = validateStudyUrl(source.url, allowlist);
  if (!validated.ok) {
    const failed = await store.failStudySource(source.id, source.lease_id, validated.error, false);
    return { ok: false, sourceId: source.id, error: validated.error, stored: failed.ok };
  }
  const page = await fetchStudyPage(validated.url, { allowlist, fetchImpl, timeoutMs, dnsLookup });
  if (!page.ok) {
    const retryable = !["redirect_blocked", "unsupported_content_type", "url_not_allowlisted", "https_required", "url_path_invalid", "local_network_forbidden", "url_credentials_forbidden", "url_query_credentials_forbidden"].includes(page.error);
    const failed = await store.failStudySource(source.id, source.lease_id, page.error, retryable);
    return { ok: false, sourceId: source.id, error: page.error, stored: failed.ok };
  }
  if (source.last_content_hash && source.last_content_hash === page.contentHash) {
    const touched = await store.touchStudySource(source.id, source.lease_id, page.contentHash);
    return { ok: touched.ok, sourceId: source.id, unchanged: true, contentHash: page.contentHash };
  }
  const knowledge = await compileKnowledge({ page, provider });
  const stored = await store.recordStudyKnowledge(source.id, knowledge, { leaseId: source.lease_id });
  return {
    ok: stored.ok,
    sourceId: source.id,
    unchanged: false,
    contentHash: page.contentHash,
    method: knowledge.method,
    version: stored.knowledge?.version || null,
    error: stored.ok ? undefined : stored.reason
  };
}

module.exports = {
  processClaimedSource
};
