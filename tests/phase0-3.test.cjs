const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const express = require("express");
const cookieParser = require("cookie-parser");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const STUDIO_MODULES_JS = fs.readFileSync(path.join(ROOT, "assets/studio-modules.js"), "utf8");

async function startTestApp(routerMountPath, router) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use(routerMountPath, router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

test("Gemini server proxy health and input validation work safely without leaking keys", async () => {
  const { createGeminiRouter } = await import("../core/gemini/routes.js");
  const srv = await startTestApp("/api/gemini", createGeminiRouter());
  try {
    const healthResp = await fetch(`${srv.baseUrl}/api/gemini/health`);
    assert.equal(healthResp.status, 200);
    const health = await healthResp.json();
    assert.equal(health.ok, true);
    assert.equal(typeof health.configured, "boolean");
    assert.ok(health.models.TEXT);
    assert.equal(JSON.stringify(health).includes("AIza"), false);

    const invalidResp = await fetch(`${srv.baseUrl}/api/gemini/dev-tool`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool: "unknown-tool", input: "hello" })
    });
    assert.equal(invalidResp.status, 400);
    const invalid = await invalidResp.json();
    assert.equal(invalid.ok, false);
  } finally {
    await srv.close();
  }
});

test("Git OAuth router enforces status shape, strict Origin on logout, and HTTP 200 popup error on invalid state", async () => {
  const { createGitOAuthRouter } = await import("../core/oauth/git-oauth.js");
  const srv = await startTestApp("/", createGitOAuthRouter());
  try {
    const statusResp = await fetch(`${srv.baseUrl}/api/auth/status`);
    assert.equal(statusResp.status, 200);
    const status = await statusResp.json();
    assert.equal(status.ok, true);
    assert.equal(typeof status.github.configured, "boolean");
    assert.equal(typeof status.gitlab.configured, "boolean");
    assert.equal(status.github.connected, false);
    assert.equal(status.gitlab.connected, false);

    // Cross-origin logout MUST be rejected with 403
    const badOriginResp = await fetch(`${srv.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example"
      },
      body: JSON.stringify({ provider: "github" })
    });
    assert.equal(badOriginResp.status, 403);

    // Same-origin logout succeeds
    const goodOriginResp = await fetch(`${srv.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: srv.baseUrl
      },
      body: JSON.stringify({ provider: "github" })
    });
    assert.equal(goodOriginResp.status, 200);

    // Invalid CSRF state callback MUST return HTTP 200 popup close HTML (never 502/503)
    const cbResp = await fetch(`${srv.baseUrl}/auth/callback?code=fake&state=tampered`);
    assert.equal(cbResp.status, 200);
    const cbHtml = await cbResp.text();
    assert.match(cbHtml, /data-ok="false"/);
    assert.match(cbHtml, /data-provider="github"/);
    assert.match(cbHtml, /Invalid or expired OAuth state/);
    assert.match(cbHtml, /<script src="\/assets\/oauth-popup\.js" defer><\/script>/);
    assert.doesNotMatch(cbHtml, /<script>\s*\(/);
  } finally {
    await srv.close();
  }
});

test("Public feeds RSS parser safely extracts titles, HTTPS links, and strips HTML", async () => {
  const { parseRssOrAtom } = await import("../core/http/public-feeds.js");
  const xml = `<?xml version="1.0"?>
    <rss version="2.0"><channel>
      <item>
        <title><![CDATA[New 2026 Electric Motorcycle Battery Tech]]></title>
        <link>https://electrek.co/2026/ev-moto</link>
        <description>&lt;p&gt;Faster &lt;b&gt;charging&lt;/b&gt; for commuters.&lt;/p&gt;</description>
        <pubDate>Mon, 01 Dec 2026 08:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Unsafe JS Link</title>
        <link>javascript:alert(1)</link>
      </item>
    </channel></rss>`;
  const items = parseRssOrAtom(xml, { id: "electrek", name: "Electrek", topic: "ev" });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "New 2026 Electric Motorcycle Battery Tech");
  assert.equal(items[0].link, "https://electrek.co/2026/ev-moto");
  assert.equal(items[0].snippet, "Faster charging for commuters.");
});

test("Studio Modules UI wires Dynamic Inspector, Commerce Margin Comparator, Crypto Sim, and Voice Mic Consent", () => {
  const dom = new JSDOM(HTML, { url: "https://motorboy.test/", runScripts: "outside-only" });
  try {
    dom.window.fetch = async (url) => {
      if (String(url).includes("/api/owner-sync/status")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            pinConfigured: true,
            pinSource: "claimed",
            unlocked: false,
            lockedOut: false,
            retryAfterSeconds: 0,
            revision: 0,
            updatedAt: null
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          github: { configured: false, connected: false, login: null },
          gitlab: { configured: false, connected: false, login: null }
        })
      };
    };
    dom.window.eval(STUDIO_MODULES_JS);

    // 0. Owner 6-Digit PIN UI renders cleanly and strips non-digits
    const pinInput = dom.window.document.querySelector("#ownerPinInput");
    assert.ok(pinInput);
    pinInput.value = "12a3b45678";
    pinInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    assert.equal(pinInput.value, "123456");

    // 1. Dynamic Module Detail Inspector switches cleanly across all 12 modules
    const picker = dom.window.document.querySelector("#moduleDetailPicker");
    picker.value = "commerce";
    picker.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.equal(dom.window.document.querySelector("#moduleDetailTitle").textContent, "Commerce & Deals");
    assert.equal(dom.window.document.querySelector("#moduleDetailId").textContent, "COM-DLS-005");
    assert.equal(dom.window.document.querySelector("#moduleDetailStateBadge").textContent, "LIVE MODULE");

    // 2. Commerce & Deals adds item and computes margin automatically
    assert.equal(dom.window.document.querySelector("#commerceCount").textContent, "03");
    dom.window.document.querySelector("#commercePartName").value = "หัวเทียน NGK Iridium";
    dom.window.document.querySelector("#commerceSku").value = "NGK-CR7EIX";
    dom.window.document.querySelector("#commerceSupplier").value = "BKK Racing";
    dom.window.document.querySelector("#commerceCost").value = "250";
    dom.window.document.querySelector("#commerceSell").value = "400";
    dom.window.document.querySelector("#commerceStock").value = "10";
    dom.window.document.querySelector("#commerceForm").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(dom.window.document.querySelector("#commerceCount").textContent, "04");
    assert.match(dom.window.document.querySelector("#commerceTableBody").textContent, /หัวเทียน NGK Iridium/);
    assert.match(dom.window.document.querySelector("#commerceTableBody").textContent, /37\.5%/);

    // 3. Crypto Lab Power Cost Simulator updates live
    const watts = dom.window.document.querySelector("#cryptoSimWatts");
    watts.value = "1000";
    watts.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    assert.match(dom.window.document.querySelector("#cryptoSimOutput").textContent, /24\.00 kWh\/วัน/);

    // 4. Live Conversation enforces explicit microphone consent before enabling Push-to-Talk
    const consent = dom.window.document.querySelector("#liveMicConsent");
    const recBtn = dom.window.document.querySelector("#liveRecordBtn");
    assert.equal(recBtn.disabled, true);
    consent.checked = true;
    consent.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.equal(recBtn.disabled, false);
  } finally {
    dom.window.close();
  }
});

test("Owner 6-digit PIN sync enforces first-run claim lock, Bearer auth, push/pull sync, revocation, and brute-force 429 lockout", async () => {
  const os = require("node:os");
  const { createOwnerPinSyncRouter } = require("../core/auth/owner-pin-sync.js");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mb-pin-test-"));
  const vaultFile = path.join(tmpDir, "owner-vault.json");

  const srv = await startTestApp(
    "/api/owner-sync",
    createOwnerPinSyncRouter({ dataFilePath: vaultFile, envProvider: () => ({}) })
  );
  try {
    // 1. Initial status shows unconfigured PIN
    const s0 = await (await fetch(`${srv.baseUrl}/api/owner-sync/status`)).json();
    assert.equal(s0.ok, true);
    assert.equal(s0.pinConfigured, false);
    assert.equal(s0.pinSource, "none");
    assert.equal(s0.unlocked, false);

    // 2. Unauthenticated pull & push MUST be rejected with 401
    const unauthPull = await fetch(`${srv.baseUrl}/api/owner-sync/pull`);
    assert.equal(unauthPull.status, 401);
    const unauthPush = await fetch(`${srv.baseUrl}/api/owner-sync/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: { workbenchProgress: ["m1:1"] } })
    });
    assert.equal(unauthPush.status, 401);

    // 3. Setup rejects non-6-digit or mismatched PIN
    const badFmt = await fetch(`${srv.baseUrl}/api/owner-sync/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "1234", confirmPin: "1234" })
    });
    assert.equal(badFmt.status, 400);

    const mismatch = await fetch(`${srv.baseUrl}/api/owner-sync/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "246810", confirmPin: "246811" })
    });
    assert.equal(mismatch.status, 400);

    // 4. First-run setup succeeds and issues working Bearer token
    const setupResp = await fetch(`${srv.baseUrl}/api/owner-sync/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "246810", confirmPin: "246810" })
    });
    assert.equal(setupResp.status, 201);
    const setupData = await setupResp.json();
    assert.equal(setupData.ok, true);
    assert.equal(setupData.pinSource, "claimed");
    assert.ok(setupData.token);

    // Raw PIN must NEVER be stored in plaintext on disk
    const storedRaw = fs.readFileSync(vaultFile, "utf8");
    assert.equal(storedRaw.includes("246810"), false);

    // 5. Second setup attempt MUST be permanently locked (409)
    const setupAgain = await fetch(`${srv.baseUrl}/api/owner-sync/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "999999", confirmPin: "999999" })
    });
    assert.equal(setupAgain.status, 409);

    // 6. Authenticated push & pull persist and sanitize studio collections
    const pushResp = await fetch(`${srv.baseUrl}/api/owner-sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${setupData.token}`
      },
      body: JSON.stringify({
        data: {
          workbenchProgress: ["m1:1", "m1:2"],
          commerceItems: [
            {
              id: "part-test-1",
              partName: "ผ้าเบรก Wave",
              sku: "WV-01",
              supplier: "BKK",
              costPrice: 120,
              sellPrice: 250,
              stockQty: 5,
              notes: "ok",
              updatedAt: Date.now()
            }
          ]
        }
      })
    });
    assert.equal(pushResp.status, 200);
    const pushData = await pushResp.json();
    assert.equal(pushData.revision, 1);
    assert.equal(pushData.counts.commerceItems, 1);

    const pullResp = await fetch(`${srv.baseUrl}/api/owner-sync/pull`, {
      headers: { Authorization: `Bearer ${setupData.token}` }
    });
    assert.equal(pullResp.status, 200);
    const pullData = await pullResp.json();
    assert.deepEqual(pullData.data.workbenchProgress, ["m1:1", "m1:2"]);
    assert.equal(pullData.data.commerceItems[0].partName, "ผ้าเบรก Wave");

    // 7. Lock immediately revokes the Bearer token
    const lockResp = await fetch(`${srv.baseUrl}/api/owner-sync/lock`, {
      method: "POST",
      headers: { Authorization: `Bearer ${setupData.token}` }
    });
    assert.equal(lockResp.status, 200);
    const afterLockPull = await fetch(`${srv.baseUrl}/api/owner-sync/pull`, {
      headers: { Authorization: `Bearer ${setupData.token}` }
    });
    assert.equal(afterLockPull.status, 401);

    // 8. Unlock succeeds with right PIN, then wrong PIN triggers 429 lockout on 5th failure
    const unlockOk = await fetch(`${srv.baseUrl}/api/owner-sync/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "246810" })
    });
    assert.equal(unlockOk.status, 200);

    for (let i = 1; i <= 4; i++) {
      const bad = await fetch(`${srv.baseUrl}/api/owner-sync/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: "000000" })
      });
      assert.equal(bad.status, 401);
    }
    const fifthFail = await fetch(`${srv.baseUrl}/api/owner-sync/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "000000" })
    });
    assert.equal(fifthFail.status, 429);

    // Even right PIN is rejected during active IP lockout
    const duringLockout = await fetch(`${srv.baseUrl}/api/owner-sync/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "246810" })
    });
    assert.equal(duringLockout.status, 429);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("OWNER_PIN environment secret overrides claimed PIN and disables web setup", async () => {
  const os = require("node:os");
  const { createOwnerPinSyncRouter } = require("../core/auth/owner-pin-sync.js");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mb-pin-env-"));
  const vaultFile = path.join(tmpDir, "owner-vault.json");

  const srv = await startTestApp(
    "/api/owner-sync",
    createOwnerPinSyncRouter({
      dataFilePath: vaultFile,
      envProvider: () => ({ OWNER_PIN: "739104" })
    })
  );
  try {
    const status = await (await fetch(`${srv.baseUrl}/api/owner-sync/status`)).json();
    assert.equal(status.pinConfigured, true);
    assert.equal(status.pinSource, "env");

    const setupBlocked = await fetch(`${srv.baseUrl}/api/owner-sync/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "111111", confirmPin: "111111" })
    });
    assert.equal(setupBlocked.status, 409);

    const unlockEnv = await fetch(`${srv.baseUrl}/api/owner-sync/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "739104" })
    });
    assert.equal(unlockEnv.status, 200);
    const unlocked = await unlockEnv.json();
    assert.equal(unlocked.pinSource, "env");
    assert.ok(unlocked.token);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("K-Line @smongrot/sdk router exposes read-only status, validates ECM-ID lookup, and passes real Bench ECU self-test", async () => {
  const { createKLineRouter } = require("../core/kline/routes.js");
  const srv = await startTestApp("/api/kline", createKLineRouter({ envProvider: () => ({}) }));
  try {
    const status = await (await fetch(`${srv.baseUrl}/api/kline/status`)).json();
    assert.equal(status.ok, true);
    assert.equal(status.sdk, "@smongrot/sdk");
    assert.equal(status.mode, "read-only");
    assert.equal(status.modelLookupConfigured, false);
    assert.equal(status.capabilities.ecuIdentity.supported, true);
    assert.equal(status.capabilities.liveDataRead.supported, true);
    assert.equal(status.capabilities.dtcRead.beta, true);
    assert.equal(status.capabilities.romRead.supported, false);
    assert.equal(status.capabilities.romRead.enabled, false);
    assert.equal(status.capabilities.romRead.researchHelperAvailable, true);
    assert.equal(status.capabilities.romRead.protocolResearch.profileGeometry.includes("no exact-match candidate"), true);
    assert.equal(status.capabilities.rawBinExport.enabled, false);
    assert.equal(status.capabilities.rawBinUpload.enabled, false);
    assert.equal(status.capabilities.romMetadataJsonExport.enabled, false);
    assert.equal(status.capabilities.profileCatalog.candidateCount, 4);
    assert.equal(status.capabilities.profileCatalog.nativeProfileCount, 0);
    assert.equal(status.capabilities.profileCatalog.romReadRangeInference, false);
    assert.equal(status.capabilities.dtcClear.enabled, false);
    assert.equal(status.capabilities.ecuWrite.enabled, false);
    assert.equal(status.capabilities.ecuFlash.enabled, false);
    assert.equal(status.capabilities.romWrite.enabled, false);
    assert.match(status.safety, /ROM READ and DTC CLEAR remain unsupported/);

    const candidateResponse = await fetch(`${srv.baseUrl}/api/kline/profile-candidates`);
    assert.equal(candidateResponse.status, 200);
    const candidateIndex = await candidateResponse.json();
    assert.equal(candidateIndex.ok, true);
    assert.equal(candidateIndex.sourceBranch, "main");
    assert.equal(candidateIndex.sourceRef, "651b64ec71415ffcabf10bb5663a33b2870ab339");
    assert.equal(candidateIndex.candidateCount, 4);
    assert.equal(candidateIndex.nativeProfileCount, 0);
    assert.equal(candidateIndex.autoMatch, false);
    assert.equal(candidateIndex.profileCompatibilityConfirmed, false);
    assert.equal(candidateIndex.romReadRangeInference, false);
    assert.equal(candidateIndex.binaryContentReturned, false);
    assert.match(candidateIndex.sourceIndexUrl, /MOTORBOY-STUDIO-PROFILE-INDEX\.csv$/);
    assert.deepEqual(candidateIndex.candidates.map((candidate) => candidate.candidateRomId), ["K0FA103", "K1MA101", "K2EA103", "X58M101"]);
    assert.ok(candidateIndex.candidates.every((candidate) => candidate.profileStatus === "draft_candidate_unverified"));
    assert.ok(candidateIndex.candidates.every((candidate) => candidate.romReadRange === null));
    assert.ok(candidateIndex.candidates.every((candidate) => !Object.hasOwn(candidate, "bin_paths")));

    // No route exists for unsupported ROM read, DTC clear, or raw file upload.
    for (const path of ["/read-rom", "/dtc/clear", "/rom-upload"]) {
      const response = await fetch(`${srv.baseUrl}/api/kline${path}`, { method: "POST" });
      assert.equal(response.status, 404, `${path} must remain unavailable`);
    }

    // Invalid ECM-ID format rejected cleanly with 400
    const badLookup = await fetch(`${srv.baseUrl}/api/kline/lookup-model?ecmId=not-hex!!`);
    assert.equal(badLookup.status, 400);

    // Valid ECM-ID without API key returns safe offline response
    const okLookup = await (await fetch(`${srv.baseUrl}/api/kline/lookup-model?ecmId=0104780D01`)).json();
    assert.equal(okLookup.ok, true);
    assert.equal(okLookup.configured, false);
    assert.equal(okLookup.model, null);

    // Real @smongrot/sdk FakeEcuTransport Bench Self-Test
    const benchResp = await fetch(`${srv.baseUrl}/api/kline/bench-test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ makerHint: "keihin" })
    });
    assert.equal(benchResp.status, 200);
    const bench = await benchResp.json();
    assert.equal(bench.ok, true);
    assert.equal(bench.sdk, "@smongrot/sdk");
    assert.equal(bench.identity.ecmId, "0104780D01");
    assert.equal(bench.live.fields.rpm.status, "ok");
    assert.equal(bench.live.fields.rpm.value, 3566);
    assert.equal(bench.dtc.beta, true);
    assert.equal(bench.badChecksums, 0);
  } finally {
    await srv.close();
  }
});

test("Free-Tier Quota Tracker and Local AI Answer Cache track daily counts and serve cached replies at 0 AI quota", () => {
  const dom = new JSDOM(HTML, { url: "https://motorboy.test/", runScripts: "outside-only" });
  try {
    dom.window.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, pinConfigured: false, pinSource: "none", unlocked: false, github: {}, gitlab: {} })
    });
    dom.window.eval(STUDIO_MODULES_JS);

    const quota = dom.window.MotorBoyQuota;
    assert.ok(quota);
    quota.setCachedAnswer("หัวเทียน Wave 125 ใช้เบอร์อะไร", "NGK CPR6EA-9");
    assert.equal(quota.getCachedAnswer("  หัวเทียน Wave 125 ใช้เบอร์อะไร  "), "NGK CPR6EA-9");
    quota.recordAiCall();
    quota.recordCacheHit();
    quota.recordSync();

    const summary = quota.getSummary();
    assert.equal(summary.aiCalls, 1);
    assert.equal(summary.aiCacheHits, 1);
    assert.equal(summary.cloudSyncs, 1);
    assert.equal(summary.cacheEntries, 1);
    assert.match(dom.window.document.querySelector("#freeQuotaMini").textContent, /AI 1 · Cache 1 · Sync 1/);
  } finally {
    dom.window.close();
  }
});

test("MotorBoy Generator V.3 ULTRA enforces 2 Masters, 8 outfits, identity lock, shorthand translation, and 7-point checklist", () => {
  const dom = new JSDOM(HTML, {
    url: "https://motorboy.test/",
    runScripts: "outside-only"
  });
  try {
    dom.window.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, github: {}, gitlab: {} })
    });
    dom.window.eval(STUDIO_MODULES_JS);

    const v3 = dom.window.MotorBoyMascotV3;
    assert.ok(v3, "window.MotorBoyMascotV3 is exposed");
    assert.equal(Object.keys(v3.OUTFITS).length, 8);

    // Default Master 2 poster image & locked identity formula
    assert.equal(v3.getState().master, "2");
    assert.match(dom.window.document.querySelector("#mascotMasterImg2").src, /assets\/mascot\/rcmb-master2\.png$/);
    assert.match(v3.IDENTITY_LOCK, /Black watch on left wrist/i);
    assert.match(v3.IDENTITY_LOCK, /Black-Red-White color only/i);
    assert.match(v3.NEGATIVE_PROMPT, /deformed hands, extra fingers/i);

    // Shorthand translation test matching the exact V.3 example
    dom.window.document.querySelector("#mascotShorthandInput").value = "ชุดไทยโบราณ ท่างัดยาง ถือเหล็กงัดยาง ฉากอู่ซ่อม";
    dom.window.document.querySelector("#mascotTranslateBtn").click();

    const state = v3.getState();
    assert.equal(state.master, "1");
    assert.equal(state.outfitId, "7");
    assert.equal(state.pose, "นั่งยองงัดยาง");
    assert.equal(state.prop, "เหล็กงัดยาง");
    assert.equal(state.scene, "อู่ซ่อม MotorBoy Racing Team");
    assert.equal(state.textOverlay, "none");

    const formula = dom.window.document.querySelector("#mascotFormulaOutput").value;
    assert.match(formula, /MASTER: 1/);
    assert.match(formula, /7 ชุดไทยโบราณ/);
    assert.match(formula, /POSE: นั่งยองงัดยาง/);
    assert.match(formula, /PROP: เหล็กงัดยาง/);
    assert.match(formula, /TEXT OVERLAY: none/);

    // Auto-check 7/7 passes
    const validation = v3.validate();
    assert.equal(validation.ok, true);
    assert.equal(validation.passedCount, 7);
    assert.equal(dom.window.document.querySelector("#mascotChecklistStatus").textContent, "7/7 READY");

    // Switching back to Master 2 via button restores RCMB Poster preset
    dom.window.document.querySelector("#mascotApplyPosterTextBtn").click();
    assert.equal(v3.getState().master, "2");
    assert.equal(v3.getState().outfitId, "2");
    assert.match(dom.window.document.querySelector("#mascotTextInput").value, /RCMB AI MASCOT/);
  } finally {
    dom.window.close();
  }
});



