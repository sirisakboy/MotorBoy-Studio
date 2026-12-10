"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateStudyUrl, loadAllowlist } = require("../core/study/allowlist");
const { extractReadable } = require("../core/study/extract");
const { fetchStudyPage } = require("../core/study/fetch-page");
const { compileKnowledge, localSummary, searchKnowledge } = require("../core/study/summarize");
const { processClaimedSource } = require("../core/study/scheduler");

const allowlist = {
  sources: [{
    id: "example-docs",
    name: "Example Docs",
    origins: ["https://docs.example.com"],
    pathPrefixes: ["/guide", "/reference"],
    enabled: true
  }]
};

const pageText = [
  "MotorBoy Studio uses a curated project atlas to locate files and tools.",
  "The atlas stores stable identifiers, paths, permissions, and model-use hints.",
  "Project Memory keeps decisions in the browser until the user exports a context pack.",
  "The server model does not receive browser memory automatically.",
  "A model can search public metadata through read-only project discovery tools."
].join(" ");

function htmlResponse(html, contentType = "text/html; charset=utf-8") {
  return new Response(html, { status: 200, headers: { "content-type": contentType } });
}

test("study allowlist accepts any valid HTTPS URL in open mode", () => {
  const openConfig = { mode: "open", sources: [] };
  assert.equal(validateStudyUrl("https://docs.example.com/guide/start", openConfig).ok, true);
  assert.equal(validateStudyUrl("https://docs.example.com/guide/start#section", openConfig).url, "https://docs.example.com/guide/start");
  assert.equal(validateStudyUrl("https://docs.example.com/other", openConfig).ok, true);
  assert.equal(validateStudyUrl("https://evil.example.com/guide/start", openConfig).ok, true);
  assert.equal(validateStudyUrl("http://docs.example.com/guide", openConfig).error, "https_required");
  assert.equal(validateStudyUrl("https://user:pass@docs.example.com/guide", openConfig).error, "url_credentials_forbidden");
  assert.equal(validateStudyUrl("https://docs.example.com/guide?api_key=value", openConfig).error, "url_query_credentials_forbidden");
  assert.equal(validateStudyUrl("https://localhost/guide", openConfig).error, "local_network_forbidden");
  assert.equal(loadAllowlist({}).mode, "open");
});

test("readable extraction keeps article text and removes active/embedded content", () => {
  const extracted = extractReadable(`<!doctype html>
    <html><head><title>Atlas &amp; Memory</title><style>body{display:none}</style></head>
    <body><nav>navigation should go</nav><main><h1>Heading</h1>
    <p>First &amp; foremost, this paragraph contains useful study text for the model.</p>
    <script>fetch('https://evil.example')</script><ul><li>Second useful point</li></ul>
    </main><footer>footer text</footer></body></html>`);
  assert.equal(extracted.title, "Atlas & Memory");
  assert.match(extracted.text, /First & foremost/);
  assert.match(extracted.text, /Second useful point/);
  assert.doesNotMatch(extracted.text, /evil\.example|display:none|navigation should go|footer text/);
});

test("study fetch is read-only, allowlisted, and blocks redirects and non-text content", async () => {
  const calls = [];
  const page = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return htmlResponse(`<html><head><title>Guide</title></head><body><main>${pageText}</main></body></html>`);
    }
  });
  assert.equal(page.ok, true);
  assert.equal(page.title, "Guide");
  assert.equal(page.contentHash.length, 64);
  assert.match(page.text, /curated project atlas/);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.referrerPolicy, "no-referrer");
  assert.equal(calls[0].init.headers.Cookie, undefined);

  const redirect = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } })
  });
  assert.equal(redirect.error, "redirect_blocked");
  assert.equal(redirect.redirectUrl, "https://evil.example/");

  let sameDomainHops = 0;
  const sameDomain = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist: { mode: "open", sources: [] },
    fetchImpl: async (url) => {
      sameDomainHops += 1;
      if (url === "https://docs.example.com/guide/start") {
        return new Response(null, { status: 301, headers: { location: "https://www.docs.example.com/guide/start/" } });
      }
      return htmlResponse(`<html><head><title>คู่มือซ่อมรถ</title></head><body><main><p>เนื้อหาภาษาไทยสำหรับคู่มือตรวจเช็กระบบเบรกและแบตเตอรี่รถจักรยานยนต์ไฟฟ้าอย่างละเอียดครบทุกขั้นตอนตามมาตรฐานศูนย์บริการ</p></main></body></html>`);
    }
  });
  assert.equal(sameDomain.ok, true);
  assert.equal(sameDomainHops, 2);
  assert.equal(sameDomain.url, "https://www.docs.example.com/guide/start/");
  assert.match(sameDomain.text, /คู่มือตรวจเช็กระบบเบรก/);

  const pdf = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    fetchImpl: async () => new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } })
  });
  assert.equal(pdf.error, "unsupported_content_type");

  const blocked = await fetchStudyPage("http://insecure.example/guide", {
    allowlist: { mode: "open", sources: [] },
    fetchImpl: async () => { throw new Error("must not fetch"); }
  });
  assert.equal(blocked.error, "https_required");
});

test("study compiler produces bounded model notes with a local extractive fallback", async () => {
  const page = {
    url: "https://docs.example.com/guide/start",
    title: "Atlas Guide",
    text: pageText,
    excerpt: pageText.slice(0, 120),
    contentHash: "a".repeat(64),
    fetchedAt: "2026-12-09T00:00:00.000Z",
    characters: pageText.length,
    words: 80
  };
  const local = await compileKnowledge({ page, now: "2026-12-09T00:00:00.000Z" });
  assert.equal(local.method, "extractive-local");
  assert.equal(local.modelGenerated, false);
  assert.equal(local.source.url, page.url);
  assert.equal(local.contentHash, "a".repeat(64));
  assert.ok(local.summary.length >= 40);
  assert.ok(local.keyPoints.length >= 1);
  assert.doesNotMatch(JSON.stringify(local), /evil\.example/);

  const model = await compileKnowledge({
    page,
    provider: {
      status: { configured: true, model: "test-model" },
      complete: async () => ({
        ok: true,
        message: {
          content: JSON.stringify({
            title: "Atlas notes",
            summary: "The atlas helps a model locate project resources without granting access to browser memory.",
            keyPoints: ["Stable IDs", "Local memory needs explicit export"],
            facts: [{ statement: "Browser memory is not sent automatically." }],
            glossary: [{ term: "Atlas", definition: "A curated project map." }],
            reviewQuestions: ["What does the atlas expose?"]
          })
        }
      })
    }
  });
  assert.equal(model.method, "model-synthesis");
  assert.equal(model.modelGenerated, true);
  assert.equal(model.model, "test-model");
  assert.equal(model.glossary[0].term, "Atlas");

  const fallback = await compileKnowledge({
    page,
    provider: {
      status: { configured: true, model: "test-model" },
      complete: async () => ({ ok: false, reason: "provider_network_error" })
    }
  });
  assert.equal(fallback.method, "extractive-local");
  assert.match(fallback.providerWarning, /provider_network_error/);

  const results = searchKnowledge([
    { title: "Atlas memory", summary: "Project Memory and browser export", keyPoints: [], facts: [], glossary: [] },
    { title: "Market data", summary: "Paper backtest", keyPoints: [], facts: [], glossary: [] }
  ], "memory", 5);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, "Atlas memory");
});

test("study scheduler skips unchanged pages and stores only compiled knowledge", async () => {
  const calls = [];
  const store = {
    async touchStudySource(...args) { calls.push(["touch", ...args]); return { ok: true }; },
    async recordStudyKnowledge(...args) { calls.push(["record", ...args]); return { ok: true, knowledge: { version: 2 } }; },
    async failStudySource(...args) { calls.push(["fail", ...args]); return { ok: true }; }
  };
  const unchanged = await processClaimedSource({
    id: "source-1",
    url: "https://docs.example.com/guide/start",
    lease_id: "lease-1",
    last_content_hash: "known"
  }, {
    store,
    allowlist,
    fetchImpl: async () => htmlResponse(`<main>${pageText}</main>`)
  });
  assert.equal(unchanged.ok, true);
  assert.equal(unchanged.unchanged, false);
  assert.equal(calls[0][0], "record");
  assert.equal(calls[0][2].contentHash.length, 64);
  assert.equal(JSON.stringify(calls[0][2]).includes("<main>"), false);

  calls.length = 0;
  const currentHash = (await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    fetchImpl: async () => htmlResponse(`<main>${pageText}</main>`)
  })).contentHash;
  const same = await processClaimedSource({
    id: "source-1",
    url: "https://docs.example.com/guide/start",
    lease_id: "lease-1",
    last_content_hash: currentHash
  }, {
    store,
    allowlist,
    fetchImpl: async () => htmlResponse(`<main>${pageText}</main>`)
  });
  assert.equal(same.unchanged, true);
  assert.deepEqual(calls[0], ["touch", "source-1", "lease-1", currentHash]);
});
