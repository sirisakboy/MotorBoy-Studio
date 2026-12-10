"use strict";

const crypto = require("node:crypto");
const { validateStudyUrl } = require("./allowlist");
const { extractReadable } = require("./extract");

const MAX_BYTES = 1_500_000;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_CRAWL_PAGES = 4;

async function readBodyLimited(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { tooLarge: true };
  if (!response.body || typeof response.body.getReader !== "function") {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > limit) return { tooLarge: true };
    return { text: buffer.toString("utf8") };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return { tooLarge: true };
    }
    text += decoder.decode(value, { stream: true });
  }
  return { text: text + decoder.decode() };
}

function extractLinks(html, baseUrl) {
  const links = new Set();
  const base = new URL(baseUrl);
  const regex = /<a\b[^>]*\bhref=["']([^"'#\s]+)["'][^>]*>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    try {
      const resolved = new URL(match[1], base);
      if (resolved.protocol === "https:" && resolved.origin === base.origin) {
        resolved.hash = "";
        const href = resolved.href;
        if (!/\.(png|jpg|jpeg|gif|webp|svg|pdf|zip|tar|gz|mp3|mp4|avi)$/i.test(resolved.pathname)) {
          links.add(href);
        }
      }
    } catch {
      // ignore invalid URLs
    }
  }
  return [...links];
}

function isSameDomainRedirect(fromUrl, toUrl) {
  try {
    const from = new URL(fromUrl);
    const to = new URL(toUrl);
    if (to.protocol !== "https:") return false;
    const stripWww = (host) => host.toLowerCase().replace(/^www\./, "");
    return stripWww(from.hostname) === stripWww(to.hostname);
  } catch {
    return false;
  }
}

async function fetchSinglePage(targetUrl, { fetchImpl, timeoutMs, allowlist, redirectsLeft = 2 }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("timeout"), Math.max(1_000, Math.min(30_000, timeoutMs)));
  if (typeof timeout.unref === "function") timeout.unref();
  let response;
  try {
    response = await fetchImpl(targetUrl, {
      method: "GET",
      headers: {
        "Accept": "text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; MotorBoyStudio-StudyLibrary/1.0)",
        "Accept-Language": "th, en;q=0.9"
      },
      credentials: "omit",
      redirect: "manual",
      referrerPolicy: "no-referrer",
      signal: controller.signal
    });
  } catch {
    return {
      ok: false,
      error: controller.signal.aborted ? "study_fetch_timeout" : "study_fetch_network_error",
      url: targetUrl
    };
  } finally {
    clearTimeout(timeout);
  }

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (location && redirectsLeft > 0) {
      let resolvedHref = "";
      try {
        resolvedHref = new URL(location, targetUrl).href;
      } catch {
        resolvedHref = "";
      }
      if (resolvedHref && isSameDomainRedirect(targetUrl, resolvedHref)) {
        const revalidated = validateStudyUrl(resolvedHref, allowlist);
        if (revalidated.ok) {
          return fetchSinglePage(revalidated.url, {
            fetchImpl,
            timeoutMs,
            allowlist,
            redirectsLeft: redirectsLeft - 1
          });
        }
      }
      return {
        ok: false,
        error: "redirect_blocked",
        status: response.status,
        url: targetUrl,
        redirectUrl: resolvedHref || null
      };
    }
    return { ok: false, error: "redirect_blocked", status: response.status, url: targetUrl };
  }
  if (!response.ok) return { ok: false, error: "study_fetch_http_error", status: response.status, url: targetUrl };
  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType && !["text/html", "text/plain", "application/xhtml+xml"].includes(contentType)) {
    return { ok: false, error: "unsupported_content_type", contentType, url: targetUrl };
  }
  const body = await readBodyLimited(response, MAX_BYTES);
  if (body.tooLarge) return { ok: false, error: "study_page_too_large", url: targetUrl };
  const extracted = extractReadable(body.text, { contentType: contentType || "text/html" });
  return {
    ok: true,
    url: targetUrl,
    title: extracted.title || targetUrl,
    text: extracted.text,
    excerpt: extracted.excerpt,
    words: extracted.words,
    rawHtml: body.text
  };
}

async function fetchStudyPage(rawUrl, {
  allowlist,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  const validated = validateStudyUrl(rawUrl, allowlist);
  if (!validated.ok) return validated;
  if (typeof fetchImpl !== "function") return { ok: false, error: "study_fetch_unavailable" };

  // Fetch primary page
  const primary = await fetchSinglePage(validated.url, { fetchImpl, timeoutMs, allowlist });
  if (!primary.ok) return primary;

  const finalUrl = primary.url || validated.url;
  const allTexts = [`[Page: ${primary.title}]\n${primary.text}`];
  let totalWords = primary.words;
  const crawledUrls = [finalUrl];

  // Discover and crawl linked sub-pages (multi-page study traversal, bounded timeout)
  const discoveredLinks = extractLinks(primary.rawHtml, finalUrl)
    .filter((link) => link !== finalUrl)
    .slice(0, MAX_CRAWL_PAGES);

  if (discoveredLinks.length > 0) {
    const subTimeoutMs = Math.min(timeoutMs, 5_000);
    const subPages = await Promise.all(
      discoveredLinks.map((link) => fetchSinglePage(link, { fetchImpl, timeoutMs: subTimeoutMs, allowlist, redirectsLeft: 1 }))
    );
    for (const sub of subPages) {
      if (sub.ok && sub.text && (sub.words >= 10 || sub.text.length >= 60)) {
        allTexts.push(`\n\n[Linked Page: ${sub.title} (${sub.url})]\n${sub.text}`);
        totalWords += sub.words;
        crawledUrls.push(sub.url);
      }
    }
  }

  const combinedText = allTexts.join("\n");
  if (!combinedText || (totalWords < 20 && primary.text.length < 60)) {
    return { ok: false, error: "not_enough_readable_text", url: finalUrl, title: primary.title };
  }

  return {
    ok: true,
    url: finalUrl,
    origin: validated.origin,
    path: validated.path,
    source: validated.source,
    title: primary.title || validated.source.name,
    text: combinedText,
    excerpt: primary.excerpt,
    characters: combinedText.length,
    words: totalWords,
    crawledUrls,
    contentType: "text/html",
    contentHash: crypto.createHash("sha256").update(combinedText, "utf8").digest("hex"),
    fetchedAt: new Date().toISOString()
  };
}

module.exports = {
  MAX_BYTES,
  fetchStudyPage,
  readBodyLimited,
  extractLinks
};
