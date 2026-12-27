"use strict";

// Consolidated serverless endpoints. Public URLs stay stable through vercel.json
// rewrites; keeping Git OAuth and Dropbox here avoids exceeding the Hobby function limit.
const express = require("express");
const cookieParser = require("cookie-parser");
const { createGitOAuthRouter } = require("../core/oauth/git-oauth");
const { createOwnerPinSyncRouter } = require("../core/auth/owner-pin-sync");
const { createKLineRouter } = require("../core/kline/routes");
const { createGeminiRouter } = require("../core/gemini/routes");
const { createPublicFeedsRouter } = require("../core/http/public-feeds");
const { createIsanTtsRouter } = require("../core/tts/routes");
const { createClarifyRouter } = require("../core/clarify/routes");
const { createT2TOfflineRouter } = require("../core/t2t-bot/routes");
const { createHuggingFaceRouter } = require("../core/huggingface/routes");
const atlasHandler = require("../core/http/atlas");
const marketDataHandler = require("../core/http/market-data");
const pluginHandler = require("../core/http/plugins");
const dropboxHandler = require("../core/http/dropbox");
const authHandler = require("../core/http/auth");
const apiTokenAdminHandler = require("../core/api-tokens/admin");
const productLicenseAdminHandler = require("../core/product-licenses/admin");
const productLicenseApiHandler = require("../core/product-licenses/activation");
const { createApiTokenGateway } = require("../core/api-tokens/gateway");
const mascotChatHandler = require("./mascot/chat");
const studyKnowledgeHandler = require("../core/http/study/knowledge");
const studyStatusHandler = require("../core/http/study/status");
const studySourcesHandler = require("../core/http/study/sources");
const studyRunHandler = require("../core/http/study/run");

function oauthBodyParser(req, res, next) {
  if (req.body === undefined) return express.json({ limit: "64kb" })(req, res, next);
  if (Buffer.isBuffer(req.body) || typeof req.body === "string") {
    const raw = req.body.toString("utf8");
    if (Buffer.byteLength(raw) > 64 * 1024) return res.status(413).json({ ok: false, error: "request_too_large" });
    try { req.body = JSON.parse(raw); }
    catch { return res.status(400).json({ ok: false, error: "invalid_json" }); }
  }
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ ok: false, error: "invalid_json" });
  }
  try {
    if (Buffer.byteLength(JSON.stringify(req.body)) > 64 * 1024) {
      return res.status(413).json({ ok: false, error: "request_too_large" });
    }
  } catch {
    return res.status(400).json({ ok: false, error: "invalid_json" });
  }
  return next();
}

const oauthApp = express();
oauthApp.disable("x-powered-by");
oauthApp.set("trust proxy", true);
oauthApp.use(cookieParser());
oauthApp.use(oauthBodyParser);
oauthApp.use(createGitOAuthRouter({ parseBody: false }));

const OAUTH_ROUTE_PATHS = new Set([
  "/api/auth/github/url",
  "/api/auth/gitlab/url",
  "/api/auth/status",
  "/api/auth/logout",
  "/api/git/repos",
  "/api/git/inspect",
  "/api/git/create-issue",
  "/auth/callback",
  "/auth/callback/",
  "/auth/gitlab/callback",
  "/auth/gitlab/callback/"
]);

// Supplemental routers forwarded through the consolidated catalog function.
// Keeping them inside this one function avoids additional Vercel Hobby functions.
const supplementalApp = express();
supplementalApp.disable("x-powered-by");
supplementalApp.set("trust proxy", true);
supplementalApp.use(cookieParser());
supplementalApp.use("/api/owner-sync", createOwnerPinSyncRouter());
supplementalApp.use("/api/kline", createKLineRouter());
supplementalApp.use("/api/gemini", createGeminiRouter());
supplementalApp.use("/api/tts", createIsanTtsRouter());
supplementalApp.use("/api/clarify", createClarifyRouter());
supplementalApp.use("/api/t2t", createT2TOfflineRouter());
supplementalApp.use("/api/huggingface", createHuggingFaceRouter());
supplementalApp.use("/api", createPublicFeedsRouter());

const SUPPLEMENTAL_PREFIXES = ["/api/owner-sync", "/api/kline", "/api/gemini", "/api/crypto", "/api/news", "/api/tts", "/api/clarify", "/api/t2t", "/api/huggingface"];

const integrationApiHandler = createApiTokenGateway({
  mascotChatHandler,
  supplementalApp,
  studyKnowledgeHandler,
  studyStatusHandler,
  studySourcesHandler,
  studyRunHandler
});

function sendCatalogNotFound(res) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.end(JSON.stringify({ ok: false, error: "not_found" }));
}


module.exports = function catalogHandler(req, res) {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    url = new URL("/", "http://localhost");
  }
  const route = url.searchParams.get("route") || "";
  if (route === "oauth") {
    const targetPath = url.searchParams.get("path") || "";
    if (!OAUTH_ROUTE_PATHS.has(targetPath)) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.end(JSON.stringify({ ok: false, error: "not_found" }));
      return undefined;
    }
    const query = new URLSearchParams(url.searchParams);
    query.delete("route");
    query.delete("path");
    req.url = `${targetPath}${query.size ? `?${query.toString()}` : ""}`;
    return oauthApp(req, res);
  }
  if (route === "atlas") return atlasHandler(req, res);
  if (route === "market-data") return marketDataHandler(req, res);
  if (route === "plugins") return pluginHandler(req, res);
  if (route === "auth") return authHandler(req, res);
  if (route === "dropbox") return dropboxHandler(req, res);
  if (route === "api-tokens") return apiTokenAdminHandler(req, res);
  if (route === "product-license-admin") return productLicenseAdminHandler(req, res);
  if (route === "product-license-api") return productLicenseApiHandler(req, res);
  if (route === "integration-api") return integrationApiHandler(req, res);
  if (route === "supplemental") {
    const targetPath = url.searchParams.get("path") || "";
    const allowed = SUPPLEMENTAL_PREFIXES.some((prefix) => targetPath === prefix || targetPath.startsWith(`${prefix}/`));
    if (!allowed) {
      sendCatalogNotFound(res);
      return undefined;
    }
    const query = new URLSearchParams(url.searchParams);
    query.delete("route");
    query.delete("path");
    req.url = `${targetPath}${query.size ? `?${query.toString()}` : ""}`;
    return supplementalApp(req, res);
  }
  sendCatalogNotFound(res);
  return undefined;
};

module.exports.atlasHandler = atlasHandler;
module.exports.marketDataHandler = marketDataHandler;
module.exports.pluginHandler = pluginHandler;
module.exports.authHandler = authHandler;
module.exports.dropboxHandler = dropboxHandler;
module.exports.apiTokenAdminHandler = apiTokenAdminHandler;
module.exports.productLicenseAdminHandler = productLicenseAdminHandler;
module.exports.productLicenseApiHandler = productLicenseApiHandler;
module.exports.integrationApiHandler = integrationApiHandler;
module.exports.oauthApp = oauthApp;
module.exports.supplementalApp = supplementalApp;
