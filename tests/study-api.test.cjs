"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const dns = require("node:dns/promises");

const statusHandler = require("../core/http/study/status");
const sourcesHandler = require("../core/http/study/sources");
const runHandler = require("../core/http/study/run");
const knowledgeHandler = require("../core/http/study/knowledge");
const workerHandler = require("../core/http/study/worker");
const { resetRateLimits } = require("../core/agent/http");

const ALLOWLIST = JSON.stringify({
  schemaVersion: 1,
  mode: "public-url",
  sources: [{
    id: "test-docs",
    name: "Test docs",
    origins: ["https://docs.example.com"],
    pathPrefixes: ["/guide"]
  }]
});
const TEXT = [
  "The project atlas describes files, data, skills, tools, and memory for model discovery.",
  "Study Library reads one user-submitted public HTTPS URL.",
  "It does not search the internet, follow links, submit forms, or execute JavaScript from the page.",
  "Compiled notes can become durable model knowledge when the server store is configured."
].join(" ");

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

function request(url, { method = "GET", body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json", "x-forwarded-for": "198.51.100.91" }),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8")
      }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

test("study status exposes public URL capabilities and SSRF protections without secrets", async () => {
  const previous = process.env.MOTORBOY_STUDY_ALLOWLIST_JSON;
  process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = ALLOWLIST;
  const app = await listen(statusHandler);
  try {
    const response = await request(`${app.url}/api/study/status`);
    assert.equal(response.status, 200);
    const payload = JSON.parse(response.text);
    assert.equal(payload.ok, true);
    assert.equal(payload.mode, "public-url");
    assert.equal(payload.capabilities.webSearch, false);
    assert.equal(payload.capabilities.arbitraryUrls, false);
    assert.equal(payload.capabilities.publicUrls, true);
    assert.equal(payload.capabilities.redirects, "none");
    assert.match(payload.capabilities.dns, /pinned/);
    assert.equal(payload.allowlist.sources.length, 0);
    assert.doesNotMatch(response.text, /Bearer\s|AIza[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z]{10,}|test-service-role/);
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.MOTORBOY_STUDY_ALLOWLIST_JSON;
    else process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = previous;
  }
});

test("study source submission accepts public HTTPS URLs before persistence", async () => {
  const previous = process.env.MOTORBOY_STUDY_ALLOWLIST_JSON;
  process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = ALLOWLIST;
  resetRateLimits();
  const app = await listen(sourcesHandler);
  try {
    const allowed = await request(`${app.url}/api/study/sources`, {
      method: "POST",
      body: { url: "https://docs.example.com/guide/article" }
    });
    assert.equal(allowed.status, 503);
    const payload = JSON.parse(allowed.text);
    assert.equal(payload.error, "study_store_not_configured");
    assert.equal(payload.validated.url, "https://docs.example.com/guide/article");

    const otherOrigin = await request(`${app.url}/api/study/sources`, {
      method: "POST",
      body: { url: "https://arbitrary-website.example/guide/article" }
    });
    assert.equal(otherOrigin.status, 503);
    assert.equal(JSON.parse(otherOrigin.text).error, "study_store_not_configured");
    assert.equal(JSON.parse(otherOrigin.text).validated.url, "https://arbitrary-website.example/guide/article");

    const otherPath = await request(`${app.url}/api/study/sources`, {
      method: "POST",
      body: { url: "https://docs.example.com/private/article" }
    });
    assert.equal(otherPath.status, 503);
    assert.equal(JSON.parse(otherPath.text).error, "study_store_not_configured");

    const invalid = await request(`${app.url}/api/study/sources`, {
      method: "POST",
      body: { url: "https://docs.example.com/guide/article?token=secret" }
    });
    assert.equal(invalid.status, 400);

    const badRefresh = await request(`${app.url}/api/study/sources`, {
      method: "POST",
      body: { url: "https://docs.example.com/guide/article", refreshHours: 0 }
    });
    assert.equal(badRefresh.status, 400);
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.MOTORBOY_STUDY_ALLOWLIST_JSON;
    else process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = previous;
  }
});

test("study run reads public HTTPS pages and returns non-durable knowledge without Supabase", async () => {
  const previousAllowlist = process.env.MOTORBOY_STUDY_ALLOWLIST_JSON;
  const originalFetch = global.fetch;
  const originalDnsLookup = dns.lookup;
  process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = ALLOWLIST;
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  resetRateLimits();
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response(`<html><head><title>Study Guide</title></head><body><main>${TEXT}</main></body></html>`, {
      status: 200,
      headers: { "content-type": "text/html" }
    });
  };
  const app = await listen(runHandler);
  try {
    const response = await request(`${app.url}/api/study/run`, {
      method: "POST",
      body: { url: "https://docs.example.com/guide/article" }
    });
    assert.equal(response.status, 200);
    const payload = JSON.parse(response.text);
    assert.equal(payload.ok, true);
    assert.equal(payload.durable, false);
    assert.equal(payload.source.url, "https://docs.example.com/guide/article");
    assert.equal(payload.knowledge.source.url, "https://docs.example.com/guide/article");
    assert.equal(payload.knowledge.method, "extractive-local");
    assert.ok(payload.knowledge.summary.length >= 40);
    assert.equal(payload.knowledge.contentHash.length, 64);
    assert.doesNotMatch(response.text, /<html>|<main>/);
    assert.match(payload.note, /not durable server-side model memory/);
    assert.equal(calls, 1);

    const publicUrl = await request(`${app.url}/api/study/run`, {
      method: "POST",
      body: { url: "https://other.example/guide/article" }
    });
    assert.equal(publicUrl.status, 200);
    assert.equal(JSON.parse(publicUrl.text).ok, true);
    assert.equal(JSON.parse(publicUrl.text).source.url, "https://other.example/guide/article");
    assert.equal(calls, 2);
  } finally {
    await app.close();
    global.fetch = originalFetch;
    dns.lookup = originalDnsLookup;
    if (previousAllowlist === undefined) delete process.env.MOTORBOY_STUDY_ALLOWLIST_JSON;
    else process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = previousAllowlist;
  }
});

test("study knowledge and worker fail safely without durable infrastructure", async () => {
  const app = await listen(knowledgeHandler);
  const worker = await listen(workerHandler);
  try {
    const knowledge = await request(`${app.url}/api/study/knowledge?q=atlas`);
    assert.equal(knowledge.status, 200);
    const payload = JSON.parse(knowledge.text);
    assert.equal(payload.durable, false);
    assert.deepEqual(payload.results, []);
    assert.match(payload.note, /not server-side model memory/);

    const noAuth = await request(`${worker.url}/api/study/worker`);
    assert.equal(noAuth.status, 503);
    assert.deepEqual(JSON.parse(noAuth.text), { ok: false, error: "worker_auth_not_configured" });
  } finally {
    await app.close();
    await worker.close();
  }
});

test("authenticated study worker claims a due source, reads once, and persists compiled knowledge", async () => {
  const names = [
    "MOTORBOY_STUDY_ALLOWLIST_JSON",
    "MOTORBOY_AGENT_WORKER_SECRET",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "AI_PROVIDER_AUTH_MODE",
    "AI_PROVIDER_BASE_URL",
    "AI_PROVIDER_API_KEY",
    "AI_PROVIDER_MODEL",
    "VERCEL_OIDC_TOKEN"
  ];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const originalFetch = global.fetch;
  const originalDnsLookup = dns.lookup;
  const calls = [];
  try {
    dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    process.env.MOTORBOY_STUDY_ALLOWLIST_JSON = ALLOWLIST;
    process.env.MOTORBOY_AGENT_WORKER_SECRET = "worker-secret-for-study-test-1234567890";
    process.env.SUPABASE_URL = "https://project-ref.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
    delete process.env.AI_PROVIDER_AUTH_MODE;
    delete process.env.AI_PROVIDER_BASE_URL;
    delete process.env.AI_PROVIDER_API_KEY;
    delete process.env.AI_PROVIDER_MODEL;
    delete process.env.VERCEL_OIDC_TOKEN;

    global.fetch = async (url, init = {}) => {
      const target = String(url);
      calls.push({ url: target, method: init.method || "GET" });
      if (target.endsWith("/rpc/claim_study_sources")) {
        return new Response(JSON.stringify([{
          id: "fbcd9d63-216c-46c1-a308-9b922f63b8ea",
          url: "https://docs.example.com/guide/article",
          status: "studying",
          lease_id: "2347a7a6-b4e9-4e41-b6c5-dbdb09a74da0",
          last_content_hash: null
        }]), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (target === "https://docs.example.com/guide/article") {
        return new Response(`<html><head><title>Worker Guide</title></head><body><main>${TEXT}</main></body></html>`, {
          status: 200,
          headers: { "content-type": "text/html" }
        });
      }
      if (target.endsWith("/rpc/record_study_result")) {
        const body = JSON.parse(init.body);
        assert.equal(body.p_lease_id, "2347a7a6-b4e9-4e41-b6c5-dbdb09a74da0");
        assert.equal(body.p_knowledge.contentHash.length, 64);
        assert.equal(body.p_knowledge.source.url, "https://docs.example.com/guide/article");
        assert.doesNotMatch(JSON.stringify(body.p_knowledge), /<html>|<main>/);
        return new Response(JSON.stringify({
          source_id: body.p_source_id,
          url: body.p_knowledge.source.url,
          title: body.p_knowledge.title,
          summary: body.p_knowledge.summary,
          key_points: body.p_knowledge.keyPoints,
          facts: body.p_knowledge.facts,
          glossary: body.p_knowledge.glossary,
          review_questions: body.p_knowledge.reviewQuestions,
          content_hash: body.p_knowledge.contentHash,
          method: body.p_knowledge.method,
          model: body.p_knowledge.model,
          version: 1,
          updated_at: body.p_knowledge.updatedAt
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    };

    const app = await listen(workerHandler);
    try {
      const unauthorized = await request(`${app.url}/api/study/worker`);
      assert.equal(unauthorized.status, 401);
      const response = await request(`${app.url}/api/study/worker`, {
        headers: { authorization: "Bearer worker-secret-for-study-test-1234567890" }
      });
      assert.equal(response.status, 200);
      const payload = JSON.parse(response.text);
      assert.equal(payload.ok, true);
      assert.equal(payload.processed, 1);
      assert.equal(payload.succeeded, 1);
      assert.equal(payload.results[0].unchanged, false);
      assert.equal(calls.filter((call) => call.url === "https://docs.example.com/guide/article").length, 1);
    } finally {
      await app.close();
    }
  } finally {
    global.fetch = originalFetch;
    dns.lookup = originalDnsLookup;
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
