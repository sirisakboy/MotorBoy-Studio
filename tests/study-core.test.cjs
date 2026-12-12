"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateStudyUrl, loadAllowlist } = require("../core/study/allowlist");
const { extractReadable } = require("../core/study/extract");
const { fetchStudyPage } = require("../core/study/fetch-page");
const { compileKnowledge, localSummary, searchKnowledge } = require("../core/study/summarize");
const { processClaimedSource } = require("../core/study/scheduler");
const { createPinnedLookup, isPublicAddress, resolvePublicAddresses } = require("../core/study/network");

const publicDnsLookup = async () => [{ address: "93.184.216.34", family: 4 }];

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

test("study allowlist is deny-by-default and requires an exact HTTPS origin and path prefix", () => {
  assert.equal(loadAllowlist({}).mode, "allowlist-only");
  assert.deepEqual(loadAllowlist({}).sources, []);
  assert.equal(validateStudyUrl("https://docs.example.com/guide/start").error, "url_not_allowlisted");
  assert.equal(validateStudyUrl("https://docs.example.com/guide/start", allowlist).ok, true);
  assert.equal(validateStudyUrl("https://docs.example.com/guide/start#section", allowlist).url, "https://docs.example.com/guide/start");
  assert.equal(validateStudyUrl("https://docs.example.com/other", allowlist).error, "url_not_allowlisted");
  assert.equal(validateStudyUrl("https://evil.example.com/guide/start", allowlist).error, "url_not_allowlisted");
  assert.equal(validateStudyUrl("http://docs.example.com/guide", allowlist).error, "https_required");
  assert.equal(validateStudyUrl("https://user:pass@docs.example.com/guide", allowlist).error, "url_credentials_forbidden");
  assert.equal(validateStudyUrl("https://docs.example.com/guide?api_key=value", allowlist).error, "url_query_credentials_forbidden");
  assert.equal(validateStudyUrl("https://localhost/guide", allowlist).error, "local_network_forbidden");
  assert.equal(validateStudyUrl("https://169.254.169.254/latest/meta-data", allowlist).error, "local_network_forbidden");
  assert.equal(validateStudyUrl("https://[::1]/guide", allowlist).error, "local_network_forbidden");
  assert.equal(validateStudyUrl("https://docs.example.com/guide%2F..%2Fprivate", allowlist).error, "url_path_invalid");
  assert.equal(validateStudyUrl("https://docs.example.com/guide/evil", { ...allowlist, sources: [{ ...allowlist.sources[0], pathPrefixes: ["/guide"] }] }).ok, true);
  assert.equal(validateStudyUrl("https://docs.example.com/guide-evil", { ...allowlist, sources: [{ ...allowlist.sources[0], pathPrefixes: ["/guide"] }] }).error, "url_not_allowlisted");
  assert.equal(validateStudyUrl("https://docs.example.com/guide", { mode: "open", sources: [] }).error, "url_not_allowlisted");
});

test("Study DNS rejects private/special answers and pins every connection to vetted addresses", async () => {
  for (const address of [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1",
    "192.0.2.1", "192.168.1.1", "198.18.0.1", "203.0.113.1", "224.0.0.1", "240.0.0.1",
    "::", "::1", "fc00::1", "fe80::1", "ff02::1", "2001:db8::1", "2002:0808:0808::1",
    "3fff::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254"
  ]) assert.equal(isPublicAddress(address), false, `${address} must not be treated as public`);
  assert.equal(isPublicAddress("93.184.216.34"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
  assert.equal(isPublicAddress("::ffff:8.8.8.8"), true);

  assert.equal((await resolvePublicAddresses("docs.example.com", {
    dnsLookup: async () => [{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.8", family: 4 }]
  })).error, "local_network_forbidden");
  assert.equal((await resolvePublicAddresses("docs.example.com", {
    dnsLookup: async () => { throw new Error("NXDOMAIN"); }
  })).error, "study_dns_resolution_failed");
  assert.equal((await resolvePublicAddresses("docs.example.com", { dnsLookup: async () => [] })).error, "study_dns_resolution_failed");

  const pinned = createPinnedLookup("docs.example.com", [
    { address: "8.8.8.8", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 }
  ]);
  const answer = await new Promise((resolve, reject) => pinned("docs.example.com", { all: true }, (error, addresses) => {
    if (error) reject(error);
    else resolve(addresses);
  }));
  assert.deepEqual(answer, [
    { address: "8.8.8.8", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 }
  ]);
  await assert.rejects(new Promise((resolve, reject) => pinned("other.example", {}, (error, result) => {
    if (error) reject(error);
    else resolve(result);
  })), { code: "EHOSTUNREACH" });

  let calls = 0;
  const blocked = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    dnsLookup: async () => [{ address: "127.0.0.1", family: 4 }],
    fetchImpl: async () => { calls += 1; throw new Error("private DNS must not reach fetch"); }
  });
  assert.equal(blocked.error, "local_network_forbidden");
  assert.equal(calls, 0);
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

test("study fetch is one-page, allowlisted, redirect-blocked, and excludes linked URLs", async () => {
  const calls = [];
  const page = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    dnsLookup: publicDnsLookup,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return htmlResponse(`<html><head><title>Guide</title></head><body><main>${pageText}<a href="/guide/next">next</a><a href="/admin/private">private</a></main></body></html>`);
    }
  });
  assert.equal(page.ok, true);
  assert.equal(page.title, "Guide");
  assert.equal(page.contentHash.length, 64);
  assert.match(page.text, /curated project atlas/);
  assert.deepEqual(page.crawledUrls, ["https://docs.example.com/guide/start"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.referrerPolicy, "no-referrer");
  assert.equal(typeof calls[0].init.dispatcher.dispatch, "function");
  assert.equal(calls[0].init.headers.Cookie, undefined);

  const redirect = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    dnsLookup: publicDnsLookup,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://evil.example/private" } })
  });
  assert.equal(redirect.error, "redirect_blocked");
  assert.equal(redirect.redirectUrl, undefined);

  let redirectCalls = 0;
  const sameDomain = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    dnsLookup: publicDnsLookup,
    fetchImpl: async () => {
      redirectCalls += 1;
      return new Response(null, { status: 301, headers: { location: "https://www.docs.example.com/guide/start/" } });
    }
  });
  assert.equal(sameDomain.ok, false);
  assert.equal(sameDomain.error, "redirect_blocked");
  assert.equal(redirectCalls, 1);

  const pdf = await fetchStudyPage("https://docs.example.com/guide/start", {
    allowlist,
    dnsLookup: publicDnsLookup,
    fetchImpl: async () => new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } })
  });
  assert.equal(pdf.error, "unsupported_content_type");

  let unexpectedFetches = 0;
  const unlisted = await fetchStudyPage("https://evil.example/guide", {
    allowlist,
    fetchImpl: async () => { unexpectedFetches += 1; throw new Error("must not fetch"); }
  });
  assert.equal(unlisted.error, "url_not_allowlisted");
  assert.equal(unexpectedFetches, 0);

  const blocked = await fetchStudyPage("http://insecure.example/guide", {
    allowlist,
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
    dnsLookup: publicDnsLookup,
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
    dnsLookup: publicDnsLookup,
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
    dnsLookup: publicDnsLookup,
    fetchImpl: async () => htmlResponse(`<main>${pageText}</main>`)
  });
  assert.equal(same.unchanged, true);
  assert.deepEqual(calls[0], ["touch", "source-1", "lease-1", currentHash]);
});
