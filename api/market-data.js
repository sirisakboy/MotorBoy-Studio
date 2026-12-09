"use strict";

// Read-only, allowlisted market/revenue data connectors for the Finance Lab.
// The browser chooses a provider and symbol, never an arbitrary URL. Provider
// API keys stay server-side and are never returned to the caller.
const { consumeRateLimit, requestIp } = require("../core/agent/http");

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8_000;
const PROVIDERS = Object.freeze({
  coingecko: Object.freeze({
    name: "CoinGecko",
    assets: "crypto",
    auth: "none",
    env: "",
    symbolPattern: /^[a-z0-9-]{2,64}$/,
    symbolHint: "bitcoin"
  }),
  binance: Object.freeze({
    name: "Binance",
    assets: "crypto",
    auth: "none",
    env: "",
    symbolPattern: /^[A-Z0-9]{4,20}$/,
    symbolHint: "BTCUSDT"
  }),
  alphavantage: Object.freeze({
    name: "Alpha Vantage",
    assets: "stocks / fx / crypto",
    auth: "server-key",
    env: "ALPHAVANTAGE_API_KEY",
    symbolPattern: /^[A-Za-z0-9.-]{1,20}$/,
    symbolHint: "IBM"
  }),
  twelvedata: Object.freeze({
    name: "Twelve Data",
    assets: "stocks / fx / crypto",
    auth: "server-key",
    env: "TWELVEDATA_API_KEY",
    symbolPattern: /^[A-Za-z0-9./-]{1,24}$/,
    symbolHint: "AAPL"
  })
});

function send(res, status, payload, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", status === 200 ? "public, max-age=300, s-maxage=300" : "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(payload === undefined ? "" : JSON.stringify(payload));
}

function isConfigured(provider, env) {
  if (!provider.env) return true;
  return typeof env[provider.env] === "string" && env[provider.env].trim().length >= 8;
}

function publicProviders(env) {
  return Object.entries(PROVIDERS).map(([id, provider]) => ({
    id,
    name: provider.name,
    assets: provider.assets,
    auth: provider.auth,
    configured: isConfigured(provider, env),
    symbolHint: provider.symbolHint,
    readOnly: true
  }));
}

function cleanSymbol(provider, value) {
  const symbol = String(value || "").trim();
  return provider.symbolPattern.test(symbol) ? symbol : "";
}

function normalizePoints(points) {
  const byTime = new Map();
  for (const point of points) {
    const ms = Date.parse(point?.t);
    const close = Number(point?.close);
    if (!Number.isFinite(ms) || !Number.isFinite(close) || close <= 0) continue;
    byTime.set(ms, { t: new Date(ms).toISOString(), close });
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map((entry) => entry[1])
    .slice(-2_000);
}

function recent(points, days) {
  const cutoff = Date.now() - days * 86_400_000;
  return points.filter((point) => Date.parse(point.t) >= cutoff);
}

function isoFromMilliseconds(value) {
  const milliseconds = Number(value);
  if (!Number.isFinite(milliseconds)) return "";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) return { ok: false, status: 502, reason: "upstream_http_error" };
    const declared = Number(response.headers?.get?.("content-length") || 0);
    if (declared > MAX_RESPONSE_BYTES) return { ok: false, status: 502, reason: "upstream_response_too_large" };
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      return { ok: false, status: 502, reason: "upstream_response_too_large" };
    }
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      return { ok: false, status: 502, reason: "upstream_invalid_json" };
    }
  } catch {
    return { ok: false, status: 504, reason: "upstream_unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

async function loadProvider(id, symbol, days, env) {
  if (id === "coingecko") {
    const url = new URL(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(symbol)}/market_chart`);
    url.searchParams.set("vs_currency", "usd");
    url.searchParams.set("days", String(days));
    url.searchParams.set("interval", "daily");
    const result = await fetchJson(url);
    if (!result.ok) return result;
    const prices = Array.isArray(result.value?.prices) ? result.value.prices : [];
    return {
      ok: true,
      points: normalizePoints(prices.map((row) => ({
        t: isoFromMilliseconds(row?.[0]),
        close: row?.[1]
      })))
    };
  }

  if (id === "binance") {
    const url = new URL("https://api.binance.com/api/v3/klines");
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", "1d");
    url.searchParams.set("limit", String(Math.min(1_000, days + 1)));
    const result = await fetchJson(url);
    if (!result.ok) return result;
    const rows = Array.isArray(result.value) ? result.value : [];
    return {
      ok: true,
      points: normalizePoints(rows.map((row) => ({
        t: isoFromMilliseconds(row?.[0]),
        close: row?.[4]
      })))
    };
  }

  if (id === "alphavantage") {
    const url = new URL("https://www.alphavantage.co/query");
    url.searchParams.set("function", "TIME_SERIES_DAILY");
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("outputsize", "compact");
    url.searchParams.set("apikey", env.ALPHAVANTAGE_API_KEY.trim());
    const result = await fetchJson(url);
    if (!result.ok) return result;
    const series = result.value?.["Time Series (Daily)"];
    if (!series || typeof series !== "object" || Array.isArray(series)) {
      return { ok: false, status: 502, reason: "upstream_schema_or_quota" };
    }
    return {
      ok: true,
      points: recent(normalizePoints(Object.entries(series).map(([date, row]) => ({
        t: `${date}T00:00:00.000Z`,
        close: row?.["4. close"]
      }))), days)
    };
  }

  if (id === "twelvedata") {
    const url = new URL("https://api.twelvedata.com/time_series");
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", "1day");
    url.searchParams.set("outputsize", String(Math.min(1_000, days + 1)));
    url.searchParams.set("timezone", "UTC");
    url.searchParams.set("apikey", env.TWELVEDATA_API_KEY.trim());
    const result = await fetchJson(url);
    if (!result.ok) return result;
    const rows = Array.isArray(result.value?.values) ? result.value.values : null;
    if (!rows || result.value?.status === "error") {
      return { ok: false, status: 502, reason: "upstream_schema_or_quota" };
    }
    return {
      ok: true,
      points: recent(normalizePoints(rows.map((row) => ({
        t: `${String(row?.datetime || "").slice(0, 10)}T00:00:00.000Z`,
        close: row?.close
      }))), days)
    };
  }

  return { ok: false, status: 400, reason: "unknown_provider" };
}

module.exports = async function marketData(req, res) {
  if (req.method !== "GET") {
    send(res, 405, { ok: false, error: "method_not_allowed" }, { Allow: "GET" });
    return;
  }

  const rate = consumeRateLimit(`market-data:${requestIp(req)}`, Date.now(), 20, 60_000);
  if (!rate.allowed) {
    send(res, 429, { ok: false, error: "rate_limited" }, {
      "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000)))
    });
    return;
  }

  const url = new URL(req.url || "/", "http://motorboy.local");
  if (url.searchParams.get("providers") === "1") {
    send(res, 200, {
      ok: true,
      readOnly: true,
      providers: publicProviders(process.env),
      note: "Public or server-key market data only. No order, payment, or trading endpoint is exposed."
    });
    return;
  }

  const id = String(url.searchParams.get("provider") || "").toLowerCase();
  const provider = PROVIDERS[id];
  if (!provider) {
    send(res, 400, { ok: false, error: "unknown_provider" });
    return;
  }
  if (!isConfigured(provider, process.env)) {
    send(res, 503, { ok: false, error: "provider_not_configured" });
    return;
  }
  const symbol = cleanSymbol(provider, url.searchParams.get("symbol"));
  if (!symbol) {
    send(res, 400, { ok: false, error: "invalid_symbol" });
    return;
  }
  const requestedDays = Number.parseInt(url.searchParams.get("days") || "180", 10);
  const days = Number.isFinite(requestedDays) ? Math.min(1_000, Math.max(30, requestedDays)) : 180;

  const result = await loadProvider(id, symbol, days, process.env);
  if (!result.ok) {
    send(res, result.status || 502, { ok: false, error: result.reason || "upstream_error" });
    return;
  }
  if (result.points.length < 2) {
    send(res, 502, { ok: false, error: "upstream_empty_series" });
    return;
  }

  send(res, 200, {
    ok: true,
    provider: id,
    providerName: provider.name,
    symbol,
    interval: "1d",
    currency: id === "coingecko" ? "USD" : null,
    delayed: true,
    readOnly: true,
    fetchedAt: new Date().toISOString(),
    points: result.points,
    note: "Market data may be delayed. This endpoint cannot place orders or move funds."
  });
};

module.exports.PROVIDERS = PROVIDERS;
module.exports.normalizePoints = normalizePoints;
module.exports.cleanSymbol = cleanSymbol;
module.exports.publicProviders = publicProviders;
