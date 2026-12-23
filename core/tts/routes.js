"use strict";

// RCMB Isan TTS endpoints.
// POST /plan    local ultrathink linguistic plan (no model provider, no token cost)
// POST /sample  consent-gated JSONL corpus append (metadata only, no audio bytes)
// GET  /corpus  study summary counts
// GET  /health  capability probe

const path = require("node:path");
const express = require("express");
const { applyIntegrationRateLimit } = require("../integrations/rate-limit");
const { analyzeUltrathink, MAX_TEXT_CHARS } = require("./pipeline");
const { appendSample, readCorpusSummary } = require("./corpus-store");

function createIsanTtsRouter() {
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

  router.post("/plan", (req, res) => {
    if (!limited(req, res, "isan-tts-plan", 30)) return;
    const text = String(req.body?.text || "");
    if (!text.trim()) {
      return res.status(400).json({ ok: false, error: "text_required", message: "กรุณาพิมพ์ข้อความภาษาอีสานก่อนวิเคราะห์" });
    }
    if (text.length > MAX_TEXT_CHARS) {
      return res.status(413).json({ ok: false, error: "text_too_long", maxChars: MAX_TEXT_CHARS });
    }
    const level = typeof req.body?.level === "string" ? req.body.level : "ultrathink";
    const plan = analyzeUltrathink(text, level);
    return res.json({ ok: true, plan });
  });

  router.post("/sample", (req, res) => {
    if (!limited(req, res, "isan-tts-sample", 60)) return;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (body.consent !== true) {
      return res.status(400).json({
        ok: false,
        error: "consent_required",
        message: "ต้องติกรับเงื่อนไขก่อนบันทึกตัวอย่างคู่ข้อความ–แผนเสียง"
      });
    }
    const result = appendSample(body);
    if (!result.ok) {
      return res.status(result.status).json({ ok: false, errors: result.errors });
    }
    return res.status(201).json({ ok: true, file: path.basename(result.file) });
  });

  router.get("/corpus", (_req, res) => {
    res.json({ ok: true, summary: readCorpusSummary() });
  });

  router.get("/health", (_req, res) => {
    res.json({ ok: true, dialect: "isan", scope: "isan-only", offline: true, provider: null });
  });

  return router;
}

module.exports = { createIsanTtsRouter };
