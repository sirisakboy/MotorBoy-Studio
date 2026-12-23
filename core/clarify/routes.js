"use strict";

// Clarify-Then-Compare endpoints.
// POST /analyze   noisy text -> cleaned literal prompt plan (no model call)
// POST /compare   run local literal adapter and (when configured) expensive adapter
// GET  /health    capability probe

const express = require("express");
const { applyIntegrationRateLimit } = require("../integrations/rate-limit");
const { analyzeClarify } = require("./normalizer");
const { cheapLocalAnswer, expensiveAnswer, compareRuns } = require("./adapters");

function createClarifyRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "32kb" }));

  function limited(req, res, fingerprint, limit) {
    const result = applyIntegrationRateLimit(req, { fingerprint, rateLimitPerMinute: limit });
    if (!result.ok) {
      res.status(429).json({ ok: false, error: "rate_limited", retryAfter: result.retryAfter });
      return false;
    }
    return true;
  }

  router.post("/analyze", (req, res) => {
    if (!limited(req, res, "clarify-analyze", 40)) return;
    const text = String(req.body?.text || "");
    if (!text.trim()) {
      return res.status(400).json({ ok: false, error: "text_required", message: "กรุณาพิมพ์ข้อความที่ต้องการปรับก่อน" });
    }
    const plan = analyzeClarify(text);
    return res.json({ ok: true, plan });
  });

  router.post("/compare", async (req, res) => {
    if (!limited(req, res, "clarify-compare", 20)) return;
    const text = String(req.body?.text || "");
    if (!text.trim()) {
      return res.status(400).json({ ok: false, error: "text_required", message: "กรุณาพิมพ์ข้อความที่ต้องการเปรียบเทียบก่อน" });
    }
    const plan = analyzeClarify(text);
    const wantExpensive = req.body?.expensive !== false;
    const [cheapResult, expensiveResult] = await Promise.all([
      Promise.resolve(cheapLocalAnswer(plan)),
      wantExpensive ? expensiveAnswer(plan.cleanPrompt) : Promise.resolve({
        adapter: "expensive", available: false, model: null, reason: "expensive adapter disabled by request", text: "", latencyMs: 0
      })
    ]);
    const comparison = compareRuns(plan, cheapResult, expensiveResult);
    return res.json({
      ok: true,
      plan,
      results: { cheap: cheapResult, expensive: expensiveResult },
      comparison
    });
  });

  router.get("/health", (_req, res) => {
    res.json({ ok: true, mode: "clarify-then-compare", adapters: ["cheap-local", "expensive-on-key"] });
  });

  return router;
}

module.exports = { createClarifyRouter };
