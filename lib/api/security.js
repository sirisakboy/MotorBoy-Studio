"use strict";

const crypto = require("node:crypto");

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function bearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== "string") return "";
  const match = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(header);
  return match ? match[1] : "";
}

function authenticate(req, res, secretName = "MOTORBOY_TOOL_API_KEY") {
  const expected = process.env[secretName];
  if (typeof expected !== "string" || expected.length < 32) {
    res.status(503).json({ error: "service_not_configured" });
    return false;
  }
  if (!safeEqual(bearerToken(req), expected)) {
    res.setHeader("WWW-Authenticate", "Bearer");
    res.status(401).json({ error: "unauthorized" });
    return false;
  }
  return true;
}

function applySecurityHeaders(res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Vary", "Origin");
}

function applyCors(req, res) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  const forwardedHost = req.headers?.["x-forwarded-host"] || req.headers?.host || "";
  const forwardedProto = req.headers?.["x-forwarded-proto"] || "https";
  const sameOrigin = forwardedHost && origin === `${forwardedProto}://${forwardedHost}`;
  const allowed = (process.env.MOTORBOY_ALLOWED_ORIGINS || "")
    .split(",").map((item) => item.trim()).filter(Boolean);
  if (!sameOrigin && !allowed.includes(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Max-Age", "600");
  return true;
}

function parseJsonBody(req, maxBytes = 65536) {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const error = new Error("invalid_json_body");
    error.statusCode = 400;
    throw error;
  }
  if (Buffer.byteLength(JSON.stringify(body), "utf8") > maxBytes) {
    const error = new Error("payload_too_large");
    error.statusCode = 413;
    throw error;
  }
  return body;
}

function prepareRequest(req, res) {
  applySecurityHeaders(res);
  if (!applyCors(req, res)) {
    res.status(403).json({ error: "origin_not_allowed" });
    return false;
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return false;
  }
  return true;
}

module.exports = {
  safeEqual, bearerToken, authenticate, applySecurityHeaders,
  applyCors, parseJsonBody, prepareRequest
};
