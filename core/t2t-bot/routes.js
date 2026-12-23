"use strict";

// Offline-first T2T Bot routes. The online clarify-compare router remains the
// fallback when a model comparison is explicitly requested.

const express = require("express");
const { applyIntegrationRateLimit } = require("../integrations/rate-limit");
const { interpretOffline } = require("./interpreter");

function createT2TOfflineRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "32kb" }));

  function limited(req, res) {
    const result = applyIntegrationRateLimit(req, { fingerprint: "t2t-offline", rateLimitPerMinute: 40 });
    if (!result.ok) {
      res.status(429).json({ ok: false, error: "rate_limited", retryAfter: result.retryAfter });
      return false;
    }
    return true;
  }

  function handleInterpret(req, res) {
    const text = String(req.body?.text || "");
    if (!text.trim()) {
      return res.status(400).json({ ok: false, error: "text_required", message: "กรุณาพิมพ์ข้อความที่ต้องการตีความก่อน" });
    }
    const level = typeof req.body?.level === "string" ? req.body.level : "ultrathink";
    return res.json({ ok: true, result: interpretOffline(text, level) });
  }

  router.post("/interpret", (req, res) => {
    if (!limited(req, res)) return;
    handleInterpret(req, res);
  });
  router.post("/reply", (req, res) => {
    if (!limited(req, res)) return;
    handleInterpret(req, res);
  });
  router.get("/fallback", (_req, res) => {
    res.json({
      ok: true,
      fallback: {
        mode: "clarify-compare",
        endpoint: "/api/clarify/compare",
        defaultOffline: true,
        requiresProviderKey: true
      }
    });
  });
  router.get("/health", (_req, res) => {
    res.json({ ok: true, mode: "t2t-offline", online: false, levels: ["fast", "standard", "ultrathink"] });
  });

  return router;
}

module.exports = { createT2TOfflineRouter };
