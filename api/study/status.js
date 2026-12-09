"use strict";

const { DEFAULT_ALLOWLIST, loadAllowlist, normalizeAllowlist } = require("../../core/study/allowlist");
const {
  createAgentStore,
  createModelProvider,
  sendJson,
  methodNotAllowed,
  publicAllowlist
} = require("../../core/study/http");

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
  if (store.status.configured) {
    const [sourceResult, knowledgeResult] = await Promise.all([
      store.listStudySources(200),
      store.listStudyKnowledge(500)
    ]);
    if (sourceResult.ok) sources = sourceResult.sources;
    if (knowledgeResult.ok) knowledgeCount = knowledgeResult.knowledge.length;
  }
  sendJson(res, 200, {
    ok: true,
    mode: "allowlist-only",
    capabilities: {
      read: "exact user-supplied URLs only",
      copy: "readable text is extracted for summarization; raw page text is not stored",
      webSearch: false,
      crawling: false,
      linkFollowing: false,
      forms: false,
      cookies: false,
      javascriptExecution: false,
      redirects: false,
      arbitraryUrls: false
    },
    allowlist: publicAllowlist(allowlist),
    store: {
      durable: store.status.configured,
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
