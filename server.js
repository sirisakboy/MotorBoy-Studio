"use strict";

const path = require("node:path");
const express = require("express");
const { initializeFirebaseAdmin } = require("./core/integrations/firebase-admin");
const cookieParser = require("cookie-parser");

const catalogHandler = require("./api/catalog");
const studyHandler = require("./api/study");
const mcpHandler = require("./api/mcp");
const mascotChatHandler = require("./api/mascot/chat");
const mascotHealthHandler = require("./api/mascot/health");
const runtimeInventoryHandler = require("./api/runtime-inventory");
const dropboxHandler = require("./core/http/dropbox");
const toolsExecuteHandler = require("./api/tools/execute");
const agentJobsHandler = require("./api/agent/jobs");
const agentRunHandler = require("./api/agent/run");
const agentStatusHandler = require("./api/agent/status");
const agentWorkerHandler = require("./api/agent/worker");
const { createGeminiRouter } = require("./core/gemini/routes");
const { createPublicFeedsRouter } = require("./core/http/public-feeds");
const { createGitOAuthRouter } = require("./core/oauth/git-oauth");
const { createOwnerPinSyncRouter } = require("./core/auth/owner-pin-sync");
const { createKLineRouter } = require("./core/kline/routes");
const { createIsanTtsRouter } = require("./core/tts/routes");
const { createClarifyRouter } = require("./core/clarify/routes");
const { createT2TOfflineRouter } = require("./core/t2t-bot/routes");
const { createHuggingFaceRouter } = require("./core/huggingface/routes");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use(cookieParser());

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(self), serial=(self), bluetooth=(self)"
  );
  next();
});

function wrapHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

function rewriteRoute(routeName, handler) {
  return (req, res, next) => {
    const url = new URL(req.originalUrl || req.url, "http://localhost");
    url.searchParams.set("route", routeName);
    req.url = `${url.pathname}${url.search}`;
    Promise.resolve(handler(req, res)).catch(next);
  };
}

// Rewritten routes matching vercel.json
app.all("/api/atlas", rewriteRoute("atlas", catalogHandler));
app.all("/api/market-data", rewriteRoute("market-data", catalogHandler));
app.all("/api/plugins", rewriteRoute("plugins", catalogHandler));
app.all("/api/auth", rewriteRoute("auth", catalogHandler));
app.all("/api/api-tokens", rewriteRoute("api-tokens", catalogHandler));
app.all("/api/product-licenses", rewriteRoute("product-license-admin", catalogHandler));
app.all(/^\/api\/product-license\/(?:activate|check)$/, rewriteRoute("product-license-api", catalogHandler));
app.all("/api/mcp/health", rewriteRoute("health", mcpHandler));
app.all("/api/study/status", rewriteRoute("status", studyHandler));
app.all("/api/study/sources", rewriteRoute("sources", studyHandler));
app.all("/api/study/run", rewriteRoute("run", studyHandler));
app.all("/api/study/knowledge", rewriteRoute("knowledge", studyHandler));
app.all("/api/study/worker", rewriteRoute("worker", studyHandler));

// Direct serverless handler routes
app.all(/^\/api\/v1(?:\/.*)?$/, rewriteRoute("integration-api", catalogHandler));
app.all("/api/catalog", wrapHandler(catalogHandler));
app.all("/api/study", wrapHandler(studyHandler));
app.all("/api/mcp", wrapHandler(mcpHandler));
app.all("/api/mascot/chat", wrapHandler(mascotChatHandler));
app.all("/api/mascot/health", wrapHandler(mascotHealthHandler));
app.all("/api/runtime-inventory", wrapHandler(runtimeInventoryHandler));
app.all("/api/dropbox", wrapHandler(dropboxHandler));
app.all("/api/tools/execute", wrapHandler(toolsExecuteHandler));
app.all("/api/agent/jobs", wrapHandler(agentJobsHandler));
app.all("/api/agent/run", wrapHandler(agentRunHandler));
app.all("/api/agent/status", wrapHandler(agentStatusHandler));
app.all("/api/agent/worker", wrapHandler(agentWorkerHandler));

// Phase 0–3 modular routers (Gemini Server Proxy, Public Feeds, GitHub/GitLab OAuth, Owner 6-Digit PIN Sync, K-Line @smongrot/sdk)
app.use("/api/owner-sync", createOwnerPinSyncRouter());
app.use("/api/kline", createKLineRouter());
app.use("/api/gemini", createGeminiRouter());
app.use("/api/tts", createIsanTtsRouter());
app.use("/api/clarify", createClarifyRouter());
app.use("/api/t2t", createT2TOfflineRouter());
app.use("/api/huggingface", createHuggingFaceRouter());
app.use("/api", createPublicFeedsRouter());
app.get("/auth/supabase/callback", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.use(createGitOAuthRouter());

app.use("/api", (_req, res) => {
  res.status(404).json({ ok: false, error: "not_found" });
});

// Public static assets & PWA shell
app.get("/", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.get("/index.html", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.get("/manifest.webmanifest", (_req, res) => res.sendFile(path.join(ROOT, "manifest.webmanifest")));
app.get("/firebase-applet-config.json", (_req, res) => {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.sendFile(path.join(ROOT, "firebase-applet-config.json"));
});
app.get("/sw.js", (_req, res) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.sendFile(path.join(ROOT, "sw.js"));
});
app.get("/atlas/project-index.json", (_req, res) => res.sendFile(path.join(ROOT, "atlas", "project-index.json")));
app.get("/study/allowlist.json", (_req, res) => res.sendFile(path.join(ROOT, "study", "allowlist.json")));
app.get("/study/source-catalog.json", (_req, res) => res.sendFile(path.join(ROOT, "study", "source-catalog.json")));
app.use("/assets", express.static(path.join(ROOT, "assets")));
app.use("/icons", express.static(path.join(ROOT, "icons")));

app.use((err, _req, res, _next) => {
  console.error("[server] unhandled error:", err?.message || err);
  if (res.headersSent) return;
  res.status(500).json({ ok: false, error: "internal_server_error" });
});

if (require.main === module) {
  const firebaseAdmin = initializeFirebaseAdmin();
  if (!firebaseAdmin.ok && firebaseAdmin.reason !== "firebase_admin_not_configured") {
    console.warn(`[server] Firebase Admin was not initialized: ${firebaseAdmin.reason}`);
  }
  app.listen(PORT, HOST, () => {
    console.log(`MotorBoy Studio server listening on http://${HOST}:${PORT}`);
  });
}

module.exports = app;
