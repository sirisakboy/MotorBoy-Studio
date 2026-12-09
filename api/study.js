"use strict";

// Consolidated Study Library endpoints. Public URLs stay stable through
// vercel.json rewrites; individual operations are routed by the `route` query.
const statusHandler = require("../core/http/study/status");
const sourcesHandler = require("../core/http/study/sources");
const runHandler = require("../core/http/study/run");
const knowledgeHandler = require("../core/http/study/knowledge");
const workerHandler = require("../core/http/study/worker");

const ROUTES = {
  status: statusHandler,
  sources: sourcesHandler,
  run: runHandler,
  knowledge: knowledgeHandler,
  worker: workerHandler
};

module.exports = function studyHandler(req, res) {
  let route = "";
  try {
    route = new URL(req.url, "http://localhost").searchParams.get("route") || "";
  } catch {
    route = "";
  }
  const handler = ROUTES[route];
  if (handler) return handler(req, res);
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.end(JSON.stringify({ error: "not_found" }));
  return undefined;
};

module.exports.statusHandler = statusHandler;
module.exports.sourcesHandler = sourcesHandler;
module.exports.runHandler = runHandler;
module.exports.knowledgeHandler = knowledgeHandler;
module.exports.workerHandler = workerHandler;