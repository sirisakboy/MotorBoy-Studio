"use strict";

const { DEFAULT_ALLOWLIST, loadAllowlist, normalizeAllowlist } = require("../../study/allowlist");
const {
  createAgentStore,
  createModelProvider,
  sendJson,
  methodNotAllowed,
  publicAllowlist
} = require("../../study/http");

module.exports = async function studyStatus(req, res) {
  if (req.method !== "GET") {
    methodNotAllowed(res, "GET");
    return;
  }
  const allowlist = loadAllowlist();
  const store = createAgentStore();
  const provider = createModelProvider();
  let sources = [];
  let knowledgeCount = 0;
  let storeReachable = false;
  let storeError = null;
  if (store.status.configured) {
    const [sourceResult, knowledgeResult] = await Promise.all([
      store.listStudySources(200),
      store.listStudyKnowledge(500)
    ]);
    if (sourceResult.ok) sources = sourceResult.sources;
    if (knowledgeResult.ok) knowledgeCount = knowledgeResult.knowledge.length;
    storeReachable = Boolean(sourceResult.ok && knowledgeResult.ok);
    if (!storeReachable) {
      storeError = sourceResult.reason || knowledgeResult.reason || "store_unreachable";
    }
  }
  sendJson(res, 200, {
    ok: true,
    mode: allowlist.mode,
    capabilities: {
      read: "one public HTTPS URL supplied by the user",
      copy: "readable text is extracted for summarization; raw page text is not stored",
      webSearch: Boolean(allowlist.webSearch),
      crawling: Boolean(allowlist.crawling),
      linkFollowing: Boolean(allowlist.linkFollowing),
      forms: false,
      cookies: false,
      javascriptExecution: false,
      redirects: "none",
      dns: "A/AAAA answers must all be public; the HTTPS connection is pinned to those checked addresses",
      publicUrls: true,
      arbitraryUrls: false
    },
    allowlist: publicAllowlist(allowlist),
    store: {
      durable: store.status.configured && storeReachable,
      configured: store.status.configured,
      reachable: storeReachable,
      error: storeError,
      provider: store.status.provider,
      missing: store.status.missing
    },
    ai: {
      configured: provider.status.configured,
      provider: provider.status.provider,
      model: provider.status.model,
      fallback: "extractive-local"
    },
    schedule: {
      worker: "/api/study/worker",
      refresh: "per-source interval, default 24 hours",
      continuous: "requires the configured Vercel Cron or Supabase pg_cron scheduler"
    },
    counts: {
      sources: sources.length,
      knowledge: knowledgeCount
    }
  });
};
