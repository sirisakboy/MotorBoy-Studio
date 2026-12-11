"use strict";

const express = require("express");
const { consumeRateLimit, requestIp } = require("../agent/http");

const CRYPTO_COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=thb,usd&include_24hr_change=true";
const MEMPOOL_FEES_URL = "https://mempool.space/api/v1/fees/recommended";
const MEMPOOL_HEIGHT_URL = "https://mempool.space/api/blocks/tip/height";

const PUBLIC_RSS_FEEDS = Object.freeze([
  {
    id: "visordown",
    name: "Visordown Motorcycles",
    topic: "motorcycle",
    url: "https://www.visordown.com/rss.xml"
  },
  {
    id: "electrek",
    name: "Electrek EV & Mobility",
    topic: "ev",
    url: "https://electrek.co/feed/"
  },
  {
    id: "huggingface-blog",
    name: "Hugging Face AI Blog",
    topic: "ai",
    url: "https://huggingface.co/blog/feed.xml"
  },
  {
    id: "github-blog",
    name: "GitHub Engineering Blog",
    topic: "ai",
    url: "https://github.blog/feed/"
  }
]);

function decodeXmlEntities(text) {
  return String(text || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    if (u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

function extractTag(block, tagName) {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = block.match(regex);
  return match ? match[1] : "";
}

function parseRssOrAtom(xml, source) {
  const items = [];
  const rssBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of rssBlocks.slice(0, 6)) {
    const title = decodeXmlEntities(extractTag(block, "title")).slice(0, 180);
    const link = safeHttpsUrl(decodeXmlEntities(extractTag(block, "link")));
    const pubDate = decodeXmlEntities(extractTag(block, "pubDate")).slice(0, 64);
    const snippet = decodeXmlEntities(extractTag(block, "description")).slice(0, 260);
    if (title && link) {
      items.push({
        title,
        link,
        publishedAt: pubDate || null,
        snippet,
        sourceId: source.id,
        sourceName: source.name,
        topic: source.topic
      });
    }
  }
  if (items.length > 0) return items;

  const atomBlocks = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  for (const block of atomBlocks.slice(0, 6)) {
    const title = decodeXmlEntities(extractTag(block, "title")).slice(0, 180);
    const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
    const link = safeHttpsUrl(hrefMatch ? hrefMatch[1] : decodeXmlEntities(extractTag(block, "link")));
    const pubDate = decodeXmlEntities(extractTag(block, "updated") || extractTag(block, "published")).slice(0, 64);
    const snippet = decodeXmlEntities(extractTag(block, "summary") || extractTag(block, "content")).slice(0, 260);
    if (title && link) {
      items.push({
        title,
        link,
        publishedAt: pubDate || null,
        snippet,
        sourceId: source.id,
        sourceName: source.name,
        topic: source.topic
      });
    }
  }
  return items;
}

async function fetchWithTimeout(url, accept = "application/json") {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Accept: accept,
      "User-Agent": "MotorBoy-Studio-ReadOnly/1.0"
    },
    signal: AbortSignal.timeout(6500)
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

function createPublicFeedsRouter() {
  const router = express.Router();

  router.get("/crypto/overview", async (req, res) => {
    const rate = consumeRateLimit(`crypto:${requestIp(req)}`, Date.now(), 30, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))));
      return res.status(429).json({ ok: false, error: "rate_limited" });
    }

    const [pricesRes, feesRes, heightRes] = await Promise.allSettled([
      fetchWithTimeout(CRYPTO_COINGECKO_URL, "application/json").then((r) => r.json()),
      fetchWithTimeout(MEMPOOL_FEES_URL, "application/json").then((r) => r.json()),
      fetchWithTimeout(MEMPOOL_HEIGHT_URL, "text/plain").then((r) => r.text())
    ]);

    const prices = pricesRes.status === "fulfilled" ? pricesRes.value : null;
    const fees = feesRes.status === "fulfilled" ? feesRes.value : null;
    const blockHeight = heightRes.status === "fulfilled" ? Number(String(heightRes.value).trim()) : null;

    if (!prices && !fees && !Number.isFinite(blockHeight)) {
      return res.status(502).json({
        ok: false,
        error: "public_crypto_upstream_unavailable",
        message: "ไม่สามารถเชื่อมต่อข้อมูลสาธารณะจาก CoinGecko และ mempool.space ได้ในขณะนี้"
      });
    }

    return res.json({
      ok: true,
      mode: "read-only-public",
      updatedAt: new Date().toISOString(),
      prices: prices
        ? {
            bitcoin: prices.bitcoin || null,
            ethereum: prices.ethereum || null,
            solana: prices.solana || null
          }
        : null,
      bitcoinNetwork: {
        blockHeight: Number.isFinite(blockHeight) ? blockHeight : null,
        fastestFeeSatVb: Number.isFinite(Number(fees?.fastestFee)) ? Number(fees.fastestFee) : null,
        halfHourFeeSatVb: Number.isFinite(Number(fees?.halfHourFee)) ? Number(fees.halfHourFee) : null,
        hourFeeSatVb: Number.isFinite(Number(fees?.hourFee)) ? Number(fees.hourFee) : null
      },
      sources: [
        { name: "CoinGecko Public API", ok: Boolean(prices) },
        { name: "mempool.space Public API", ok: Boolean(fees || Number.isFinite(blockHeight)) }
      ],
      disclaimer: "ข้อมูลเครือข่ายและราคาสาธารณะแบบอ่านอย่างเดียวเพื่อการศึกษาเท่านั้น ไม่ใช่คำแนะนำการลงทุนและไม่มีการเชื่อมต่อกระเป๋าหรือเครื่องขุด"
    });
  });

  router.get("/news/feeds", async (req, res) => {
    const rate = consumeRateLimit(`news:${requestIp(req)}`, Date.now(), 25, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))));
      return res.status(429).json({ ok: false, error: "rate_limited" });
    }

    const topic = String(req.query.topic || "all").toLowerCase();
    const selectedFeeds = topic === "all"
      ? PUBLIC_RSS_FEEDS
      : PUBLIC_RSS_FEEDS.filter((f) => f.topic === topic);

    if (!selectedFeeds.length) {
      return res.status(400).json({ ok: false, error: "invalid_topic" });
    }

    const results = await Promise.allSettled(
      selectedFeeds.map(async (source) => {
        const resp = await fetchWithTimeout(source.url, "application/rss+xml, application/atom+xml, application/xml, text/xml");
        const xml = await resp.text();
        return { source, items: parseRssOrAtom(xml.slice(0, 350_000), source) };
      })
    );

    const items = [];
    const sources = [];
    for (let i = 0; i < selectedFeeds.length; i += 1) {
      const source = selectedFeeds[i];
      const settled = results[i];
      if (settled.status === "fulfilled") {
        sources.push({ id: source.id, name: source.name, topic: source.topic, ok: true, count: settled.value.items.length });
        items.push(...settled.value.items);
      } else {
        sources.push({ id: source.id, name: source.name, topic: source.topic, ok: false, count: 0 });
      }
    }

    return res.json({
      ok: true,
      topic,
      updatedAt: new Date().toISOString(),
      items: items.slice(0, 18),
      sources,
      policy: "Read-only allowlisted RSS/Atom feeds with source provenance links; no crawling or form submission."
    });
  });

  return router;
}

module.exports = {
  createPublicFeedsRouter,
  parseRssOrAtom
};
