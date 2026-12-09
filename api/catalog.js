"use strict";

// Consolidated read-only catalog endpoints. Public URLs stay stable through
// vercel.json rewrites; combining them keeps Hobby deployments under the
// serverless-function count limit.
const atlasHandler = require("../core/http/atlas");
const marketDataHandler = require("../core/http/market-data");
const pluginHandler = require("../core/http/plugins");

module.exports = function catalogHandler(req, res) {
  let route = "";
  try {
    route = new URL(req.url, "http://localhost").searchParams.get("route") || "";
  } catch {
    route = "";
  }
  if (route === "atlas") return atlasHandler(req, res);
  if (route === "market-data") return marketDataHandler(req, res);
  if (route === "plugins") return pluginHandler(req, res);
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.end(JSON.stringify({ error: "not_found" }));
  return undefined;
};

module.exports.atlasHandler = atlasHandler;
module.exports.marketDataHandler = marketDataHandler;
module.exports.pluginHandler = pluginHandler;