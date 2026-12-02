"use strict";

const { prepareRequest } = require("../lib/api/security");
const { getPool } = require("../lib/api/db");

module.exports = async function health(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  let database = "not_configured";
  if (process.env.DATABASE_URL) {
    try {
      await getPool().query("SELECT 1");
      database = "connected";
    } catch {
      database = "unavailable";
    }
  }
  const ready = database === "connected";
  return res.status(ready ? 200 : 503).json({
    service: "motorboy-studio-api",
    status: ready ? "ok" : "degraded",
    database,
    timestamp: new Date().toISOString()
  });
};
