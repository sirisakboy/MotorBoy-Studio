"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createAgentStore } = require("../core/agent/store");

const ROOT = path.resolve(__dirname, "..");
const env = {
  SUPABASE_URL: "https://project-ref.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key"
};
const sourceId = "fbcd9d63-216c-46c1-a308-9b922f63b8ea";

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

test("study store uses service-role RPCs for submit, claim, compile, touch, and fail", async () => {
  const calls = [];
  const store = createAgentStore({
    env,
    fetchImpl: async (url, init) => {
      const call = { path: new URL(url).pathname, body: JSON.parse(init.body || "{}") };
      calls.push(call);
      if (call.path.endsWith("/claim_study_sources")) return response([{ id: sourceId, status: "studying" }]);
      if (call.path.endsWith("/record_study_result")) return response({ source_id: sourceId, version: 2 });
      return response({ id: sourceId, status: "ready" });
    }
  });
  const submitted = await store.submitStudySource({
    url: "https://docs.example.com/guide",
    origin: "https://docs.example.com",
    path: "/guide",
    title: "Guide",
    refreshIntervalMinutes: 1440
  });
  assert.equal(submitted.ok, true);
  const claimed = await store.claimStudySources("study-test", { limit: 3, leaseSeconds: 240 });
  assert.equal(claimed.sources.length, 1);
  const recorded = await store.recordStudyKnowledge(sourceId, {
    contentHash: "a".repeat(64),
    summary: "A sufficiently long summary that is stored as model-readable study knowledge."
  }, { leaseId: "2347a7a6-b4e9-4e41-b6c5-dbdb09a74da0" });
  assert.equal(recorded.knowledge.version, 2);
  assert.equal((await store.touchStudySource(sourceId, "lease", "a".repeat(64))).ok, true);
  assert.equal((await store.failStudySource(sourceId, "lease", "timeout", true)).ok, true);
  assert.deepEqual(calls.map((call) => call.path), [
    "/rest/v1/rpc/submit_study_source",
    "/rest/v1/rpc/claim_study_sources",
    "/rest/v1/rpc/record_study_result",
    "/rest/v1/rpc/touch_study_source",
    "/rest/v1/rpc/fail_study_source"
  ]);
  assert.equal(calls[0].body.p_refresh_interval_minutes, 1440);
  assert.equal(calls[2].body.p_knowledge.contentHash, "a".repeat(64));
});

test("study store lists sources and knowledge with bounded server-side queries", async () => {
  const urls = [];
  const store = createAgentStore({
    env,
    fetchImpl: async (url) => {
      urls.push(url);
      return response([]);
    }
  });
  assert.deepEqual((await store.listStudySources(500)).sources, []);
  assert.deepEqual((await store.listStudyKnowledge(900)).knowledge, []);
  assert.match(urls[0], /\/rest\/v1\/study_sources\?/);
  assert.match(urls[0], /limit=200/);
  assert.match(urls[1], /\/rest\/v1\/study_knowledge\?/);
  assert.match(urls[1], /limit=500/);
});

test("study migration enables RLS, denies public roles, and stores no raw page HTML", () => {
  const sql = fs.readFileSync(path.join(ROOT, "migrations/0004_study_knowledge.sql"), "utf8");
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON public\.study_sources, public\.study_knowledge, public\.study_runs FROM anon, authenticated/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.record_study_result/);
  assert.doesNotMatch(sql, /raw_html|page_html|full_text/i);
  const scheduler = fs.readFileSync(path.join(ROOT, "migrations/0005_study_scheduler.sql"), "utf8");
  assert.match(scheduler, /motorboy-study-worker/);
  assert.match(scheduler, /\*\/15 \* \* \* \*/);
});
