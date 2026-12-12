"use strict";

const { header } = require("./auth");

function parseAllowedOrigins(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { ok: true, origins: new Set() };
  if (Buffer.byteLength(raw, "utf8") > 16_384) return { ok: false, reason: "integration_cors_invalid" };
  const entries = raw.split(",").map((origin) => origin.trim()).filter(Boolean);
  if (entries.length > 100) return { ok: false, reason: "integration_cors_invalid" };
  const origins = new Set();
  for (const entry of entries) {
    if (entry === "*" || entry === "null" || entry.includes("*")) return { ok: false, reason: "integration_cors_invalid" };
    let parsed;
    try {
      parsed = new URL(entry);
    } catch {
      return { ok: false, reason: "integration_cors_invalid" };
    }
    const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
    if (
      (parsed.protocol !== "https:" && !(isLocal && parsed.protocol === "http:")) ||
      parsed.username || parsed.password || parsed.pathname !== "/" ||
      parsed.search || parsed.hash || parsed.origin !== entry
    ) {
      return { ok: false, reason: "integration_cors_invalid" };
    }
    origins.add(parsed.origin);
  }
  return { ok: true, origins };
}

function appendVary(res, value) {
  const prior = res.getHeader?.("Vary") || res.getHeader?.("vary") || "";
  const values = String(prior).split(",").map((item) => item.trim()).filter(Boolean);
  if (!values.some((item) => item.toLowerCase() === value.toLowerCase())) values.push(value);
  res.setHeader("Vary", values.join(", "));
}

function applyCors(req, res, env = process.env) {
  appendVary(res, "Origin");
  const origin = header(req, "origin").trim();
  if (!origin) return { ok: true, origin: "" };

  const config = parseAllowedOrigins(env.MOTORBOY_API_CORS_ORIGINS);
  if (!config.ok) return { ok: false, status: 503, reason: config.reason };
  if (!config.origins.has(origin)) return { ok: false, status: 403, reason: "integration_origin_not_allowed" };

  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key");
  res.setHeader("Access-Control-Expose-Headers", "X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset");
  res.setHeader("Access-Control-Max-Age", "600");
  return { ok: true, origin };
}

module.exports = { parseAllowedOrigins, applyCors };
