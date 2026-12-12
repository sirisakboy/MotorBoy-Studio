"use strict";

const crypto = require("node:crypto");
const { validateStudyUrl } = require("./allowlist");
const { createPinnedDispatcher, resolvePublicAddresses } = require("./network");
const { extractReadable } = require("./extract");

const MAX_BYTES = 1_500_000;
const DEFAULT_TIMEOUT_MS = 15_000;

async function cancelResponse(response) {
  try {
    await response?.body?.cancel?.();
  } catch {
    // Best-effort cancellation when the response will not be consumed.
  }
}

async function readBodyLimited(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    await cancelResponse(response);
    return { tooLarge: true };
  }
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
      try { await reader.cancel(); } catch { /* ignore */ }
      return { tooLarge: true };
    }
    text += decoder.decode(value, { stream: true });
  }
  return { text: text + decoder.decode() };
}

function awaitWithAbort(promise, signal) {
  if (signal.aborted) return Promise.reject(new Error("aborted"));
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  return Promise.race([promise, aborted]).finally(() => signal.removeEventListener("abort", onAbort));
}

async function fetchSinglePage(targetUrl, { fetchImpl, timeoutMs, allowlist, dnsLookup }) {
  const validated = validateStudyUrl(targetUrl, allowlist);
  if (!validated.ok) return validated;
  const url = validated.url;
  const controller = new AbortController();
  const boundedTimeoutMs = Math.max(1_000, Math.min(30_000, Math.floor(Number(timeoutMs) || DEFAULT_TIMEOUT_MS)));
  const timeout = setTimeout(() => controller.abort("timeout"), boundedTimeoutMs);
  if (typeof timeout.unref === "function") timeout.unref();
  let dispatcher = null;

  try {
    const resolution = await awaitWithAbort(
      resolvePublicAddresses(new URL(url).hostname, { dnsLookup }),
      controller.signal
    );
    if (!resolution.ok) return { ...resolution, url };
    dispatcher = createPinnedDispatcher(new URL(url).hostname, resolution.addresses);

    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; MotorBoyStudio-StudyLibrary/1.0)",
        "Accept-Language": "th, en;q=0.9"
      },
      credentials: "omit",
      redirect: "manual",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
      dispatcher
    });

    if (response.status >= 300 && response.status < 400) {
      await cancelResponse(response);
      return { ok: false, error: "redirect_blocked", status: response.status, url };
    }
    if (!response.ok) {
      await cancelResponse(response);
      return { ok: false, error: "study_fetch_http_error", status: response.status, url };
    }
    const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (contentType && !["text/html", "text/plain", "application/xhtml+xml"].includes(contentType)) {
      await cancelResponse(response);
      return { ok: false, error: "unsupported_content_type", contentType, url };
    }
    const body = await readBodyLimited(response, MAX_BYTES);
    if (body.tooLarge) return { ok: false, error: "study_page_too_large", url };
    const extracted = extractReadable(body.text, { contentType: contentType || "text/html" });
    return {
      ok: true,
      url,
      title: extracted.title || url,
      text: extracted.text,
      excerpt: extracted.excerpt,
      words: extracted.words
    };
  } catch {
    return {
      ok: false,
      error: controller.signal.aborted ? "study_fetch_timeout" : "study_fetch_network_error",
      url
    };
  } finally {
    clearTimeout(timeout);
    if (dispatcher) {
      try { await dispatcher.close(); } catch { /* Best-effort cleanup after the one-page request. */ }
    }
  }
}

async function fetchStudyPage(rawUrl, {
  allowlist,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  dnsLookup
} = {}) {
  const validated = validateStudyUrl(rawUrl, allowlist);
  if (!validated.ok) return validated;
  if (typeof fetchImpl !== "function") return { ok: false, error: "study_fetch_unavailable" };

  const primary = await fetchSinglePage(validated.url, { fetchImpl, timeoutMs, allowlist, dnsLookup });
  if (!primary.ok) return primary;
  const text = `[Page: ${primary.title}]\n${primary.text}`;
  if (!text || (primary.words < 20 && primary.text.length < 60)) {
    return { ok: false, error: "not_enough_readable_text", url: validated.url, title: primary.title };
  }

  return {
    ok: true,
    url: validated.url,
    origin: validated.origin,
    path: validated.path,
    source: validated.source,
    title: primary.title || validated.source.name,
    text,
    excerpt: primary.excerpt,
    characters: text.length,
    words: primary.words,
    crawledUrls: [validated.url],
    contentType: "text/html",
    contentHash: crypto.createHash("sha256").update(text, "utf8").digest("hex"),
    fetchedAt: new Date().toISOString()
  };
}

module.exports = {
  MAX_BYTES,
  fetchStudyPage,
  readBodyLimited
};
