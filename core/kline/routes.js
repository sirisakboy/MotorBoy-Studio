"use strict";

const express = require("express");
const KLINE_CAPABILITIES = require("./capabilities.js");
const {
  SOURCE_REPO,
  SOURCE_BRANCH,
  SOURCE_REF,
  SOURCE_INDEX_URL,
  getHondaProfileCandidates
} = require("./honda-profile-candidates.js");

const ECM_ID_PATTERN = /^[0-9A-Fa-f]{8,16}$/;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

// Keep the advertised SDK version in sync with package.json instead of hardcoding.
let sdkVersion = "0.1.3";
try {
  sdkVersion = require("@smongrot/sdk/package.json").version || sdkVersion;
} catch {
  // dependency missing in a stripped checkout: keep the documented fallback
}

// Bench live frame from @smongrot/sdk official README (Honda K-Line 10400 8N1 read-only trace)
const BENCH_LIVE_REPLIES = Object.freeze({
  "72 07 72 17 00 0F EF": "02 15 72 17 00 0D EE 67 45 F8 0A FF FF FF FF 7D 0C 0D A8 55 28"
});

let sdkPromise = null;
function loadSmongrotSdk() {
  if (!sdkPromise) {
    sdkPromise = import("@smongrot/sdk");
  }
  return sdkPromise;
}

function createKLineRouter(options = {}) {
  const router = express.Router();
  const envProvider = typeof options.envProvider === "function" ? options.envProvider : () => process.env;
  const modelCache = new Map(); // ecmId -> { model, expiresAt }

  function getApiKey() {
    return String(envProvider()?.SMONGROT_API_KEY || "").trim();
  }

  function getCachedModel(ecmId) {
    const entry = modelCache.get(ecmId);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      modelCache.delete(ecmId);
      return undefined;
    }
    return entry.model;
  }

  function setCachedModel(ecmId, model) {
    if (modelCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = modelCache.keys().next().value;
      if (oldestKey) modelCache.delete(oldestKey);
    }
    modelCache.set(ecmId, { model, expiresAt: Date.now() + CACHE_TTL_MS });
  }

  router.use(express.json({ limit: "64kb" }));
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    next();
  });

  // GET /api/kline/status — shared read-only K-Line capability summary.
  router.get("/status", (_req, res) => {
    const apiKeyConfigured = Boolean(getApiKey());
    return res.json({
      ok: true,
      sdk: "@smongrot/sdk",
      version: sdkVersion,
      mode: "read-only",
      transports: ["webserial", "bench-self-test"],
      modelLookupConfigured: apiKeyConfigured,
      capabilities: KLINE_CAPABILITIES,
      safety: "ROM READ and DTC CLEAR remain unsupported; no write, erase, recovery, flash, or ROM WRITE frames are exposed"
    });
  });

  // GET /api/kline/profile-candidates — recent Honda source-index metadata only.
  // Candidate ROM IDs are not the real ECU ID and never provide a read range.
  router.get("/profile-candidates", (_req, res) => {
    const candidates = getHondaProfileCandidates();
    return res.json({
      ok: true,
      sourceRepo: SOURCE_REPO,
      sourceBranch: SOURCE_BRANCH,
      sourceRef: SOURCE_REF,
      sourceIndexUrl: SOURCE_INDEX_URL,
      status: "unverified source-inventory candidates; not native ECU compatibility profiles",
      candidateCount: candidates.length,
      nativeProfileCount: 0,
      autoMatch: false,
      profileCompatibilityConfirmed: false,
      romReadRangeInference: false,
      binaryContentReturned: false,
      candidates
    });
  });

  // GET /api/kline/lookup-model?ecmId=0104780D01 — Server-side proxy for smongrotApi (keeps key out of browser)
  router.get("/lookup-model", async (req, res) => {
    const rawId = String(req.query?.ecmId || "").trim().toUpperCase();
    if (!ECM_ID_PATTERN.test(rawId)) {
      return res.status(400).json({
        ok: false,
        error: "invalid_ecm_id",
        message: "ECM-ID ต้องเป็นเลขฐานสิบหก 8–16 หลัก เช่น 0104780D01"
      });
    }

    const apiKey = getApiKey();
    if (!apiKey) {
      return res.json({
        ok: true,
        ecmId: rawId,
        configured: false,
        cached: false,
        model: null,
        message: "อ่าน ECM-ID, ค่าสด และ DTC ตามขอบเขต read-only ของ SDK ได้โดยไม่ใช้ API key; ROM/calibration read และ DTC clear ยังไม่รองรับ (หากต้องการชื่อรุ่นจาก ECM-ID ให้ตั้งค่า SMONGROT_API_KEY)"
      });
    }

    const cached = getCachedModel(rawId);
    if (cached !== undefined) {
      return res.json({
        ok: true,
        ecmId: rawId,
        configured: true,
        cached: true,
        model: cached
      });
    }

    try {
      const sdk = await loadSmongrotSdk();
      let apiError = null;
      const client = sdk.smongrotApi({
        apiKey,
        timeoutMs: 5000,
        onError: (err) => {
          apiError = err?.code || err?.message || "API_ERROR";
        }
      });
      const model = await client.lookupModel(rawId);
      if (!apiError) {
        setCachedModel(rawId, model);
      }
      return res.json({
        ok: true,
        ecmId: rawId,
        configured: true,
        cached: false,
        model,
        warning: apiError
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: "lookup_failed",
        message: err?.message || "Model lookup failed"
      });
    }
  });

  // POST /api/kline/bench-test — Runs real @smongrot/sdk protocol verification using FakeEcuTransport
  router.post("/bench-test", async (req, res) => {
    try {
      const sdk = await loadSmongrotSdk();
      const makerHintRaw = String(req.body?.makerHint || "").toLowerCase();
      const makerHint = makerHintRaw === "keihin" || makerHintRaw === "shindengen" ? makerHintRaw : undefined;

      const fake = new sdk.FakeEcuTransport({
        bench: true,
        replies: BENCH_LIVE_REPLIES
      });

      const session = await sdk.connect(fake, {
        makerHint,
        sleep: async () => {}
      });

      let identity = null;
      let liveFrame = null;
      let dtc = null;
      try {
        identity = await session.identify();
        for await (const frame of session.live()) {
          liveFrame = frame;
          break;
        }
        dtc = await session.dtc.read(makerHint ? { maker: makerHint } : undefined);
      } finally {
        await session.close();
      }

      return res.json({
        ok: true,
        mode: "bench-self-test",
        sdk: "@smongrot/sdk",
        identity,
        live: liveFrame,
        dtc,
        framesWritten: fake.writes.length,
        badChecksums: fake.badChecksumWrites.length
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: "bench_test_failed",
        message: err?.message || "K-Line bench self-test failed"
      });
    }
  });

  return router;
}

module.exports = {
  createKLineRouter
};
