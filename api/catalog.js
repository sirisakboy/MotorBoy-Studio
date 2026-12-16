"use strict";

// Consolidated serverless endpoints. Public URLs stay stable through vercel.json
// rewrites; keeping Git OAuth and Dropbox here avoids exceeding the Hobby function limit.
const express = require("express");
const cookieParser = require("cookie-parser");
const { createGitOAuthRouter } = require("../core/oauth/git-oauth");
const atlasHandler = require("../core/http/atlas");
const marketDataHandler = require("../core/http/market-data");
const pluginHandler = require("../core/http/plugins");
const dropboxHandler = require("../core/http/dropbox");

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
  if (route === "dropbox") return dropboxHandler(req, res);
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.end(JSON.stringify({ error: "not_found" }));
  return undefined;
};

module.exports.atlasHandler = atlasHandler;
module.exports.marketDataHandler = marketDataHandler;
module.exports.pluginHandler = pluginHandler;
module.exports.dropboxHandler = dropboxHandler;
module.exports.oauthApp = oauthApp;
