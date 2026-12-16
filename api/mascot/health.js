"use strict";

const source = require("../../vendor/motorboy-shop/SOURCE.json");
const { getMascotBrandHealth } = require("../../core/mascot/brand");

module.exports = function mascotHealth(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }

  const geminiConfigured = Boolean(String(process.env.GEMINI_API_KEY || "").trim());
  const pollinationsConfigured = Boolean(String(process.env.POLLINATIONS_API_KEY || "").trim());
  const publicAiEnabled = process.env.MOTORBOY_MASCOT_DISABLE_PUBLIC_AI !== "1";

  res.statusCode = 200;
  res.end(JSON.stringify({
    ok: true,
    status: "ok",
    app: "MotorBoy Studio AI",
    runtime: process.env.VERCEL === "1" ? "vercel-node" : "node",
    brand: getMascotBrandHealth(),
    source: {
      repository: source.repository,
      commit: source.commit,
      mode: "vendored-serverless-bundle"
    },
    chat: {
      endpoint: "/api/mascot/chat",
      protocol: "sse",
      textInput: true,
      imageInput: true,
      imageLimits: {
        maxImages: 1,
        maxBytes: 2 * 1024 * 1024,
        mimeTypes: ["image/jpeg", "image/png", "image/webp"]
      },
      audioVideoInput: false,
      departments: ["money", "estimate", "vision", "ev", "shop", "general"]
    },
    ai: {
      geminiKeyConfigured: geminiConfigured,
      geminiKeySource: geminiConfigured ? "server" : "none",
      workersAiReady: false,
      workersAiNote: "Cloudflare Workers AI binding is not available in the Vercel adapter",
      publicAiFallback: {
        enabled: publicAiEnabled,
        networkRequired: publicAiEnabled,
        keyConfigured: pollinationsConfigured,
        disableEnv: "MOTORBOY_MASCOT_DISABLE_PUBLIC_AI=1"
      },
      offline: {
        id: "offline-isan",
        model: "Local-0.1",
        ready: true,
        language: "th-Isan"
      },
      cascade: [
        ...(geminiConfigured ? ["gemini"] : []),
        ...(publicAiEnabled ? ["public-ai-when-allowed-and-online"] : []),
        "offline-isan"
      ]
    }
  }));
};
