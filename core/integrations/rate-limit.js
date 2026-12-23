"use strict";

const { header } = require("./auth");

const buckets = new Map();
const MAX_BUCKETS = 10000;
const MAX_FORWARDED_FOR = 256;
const SWEEP_INTERVAL_MS = 60_000;
let nextSweepAt = 0;

function readIp(req, env = process.env) {
  // Platform-set headers are safe to trust. A caller-controlled X-Forwarded-For
  // must only be honored behind an explicitly trusted proxy (TRUST_FORWARDED_FOR=true),
  // otherwise an attacker rotates that header to bypass per-IP buckets.
  const platform = header(req, "x-real-ip").trim() ||
    header(req, "x-vercel-forwarded-for").split(",")[0].trim();
  if (/^[0-9a-f:.]{2,64}$/i.test(platform)) return platform;
  if (String(env.TRUST_FORWARDED_FOR || "") === "true") {
    const forwarded = header(req, "x-forwarded-for").slice(0, MAX_FORWARDED_FOR);
    const first = forwarded.split(",")[0].trim();
    if (/^[0-9a-f:.]{2,64}$/i.test(first)) return first;
  }
  const direct = typeof req?.ip === "string" ? req.ip : "";
  return /^[0-9a-f:.]{2,64}$/i.test(direct) ? direct : "unknown";
}

function applyIntegrationRateLimit(req, auth, {
  now = Date.now(),
  store = buckets,
  env = process.env,
  maxBuckets = MAX_BUCKETS
} = {}) {
  if (now >= nextSweepAt) {
    for (const [key, bucket] of store) {
      if (bucket.resetAt <= now) store.delete(key);
    }
    nextSweepAt = now + SWEEP_INTERVAL_MS;
  }

  const ip = readIp(req, env);
  const fingerprint = auth?.fingerprint || "anonymous";
  const limit = Math.min(600, Math.max(1, Number(auth?.rateLimitPerMinute) || 60));
  const windowMs = 60_000;
  const bucketKey = `${fingerprint}:${ip}`;
  let bucket = store.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    if (store.size >= maxBuckets && !store.has(bucketKey)) {
      const firstKey = store.keys().next().value;
      if (firstKey !== undefined) store.delete(firstKey);
    }
    bucket = { count: 0, resetAt: now + windowMs };
    store.set(bucketKey, bucket);
  }
  bucket.count += 1;
  const remaining = Math.max(0, limit - bucket.count);
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  return {
    ok: bucket.count <= limit,
    limit,
    remaining,
    resetAt: bucket.resetAt,
    retryAfter
  };
}

module.exports = { applyIntegrationRateLimit, readIp };
