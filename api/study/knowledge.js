"use strict";

const { searchKnowledge } = require("../../core/study/summarize");
const {
  createAgentStore,
  sendJson,
  methodNotAllowed,
  publicKnowledge
} = require("../../core/study/http");

module.exports = async function studyKnowledge(req, res) {
  if (req.method !== "GET") {
    methodNotAllowed(res, "GET");
    return;
  }
  const store = createAgentStore();
  if (!store.status.configured) {
    sendJson(res, 200, {
      ok: true,
      durable: false,
      results: [],
      missing: store.status.missing,
      note: "Durable knowledge needs Supabase. Browser-local exports are not server-side model memory."
    });
    return;
  }
  const url = new URL(req.url || "/", "http://motorboy.local");
  const query = String(url.searchParams.get("q") || "").slice(0, 200);
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 10));
  const result = await store.listStudyKnowledge(300);
  if (!result.ok) {
    sendJson(res, 502, { ok: false, error: result.reason });
    return;
  }
  const records = result.knowledge.map(publicKnowledge).filter(Boolean);
  sendJson(res, 200, {
    ok: true,
    durable: true,
    query,
    total: records.length,
    results: searchKnowledge(records, query, limit)
  });
};
