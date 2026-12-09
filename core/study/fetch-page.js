"use strict";

const crypto = require("node:crypto");
const { validateStudyUrl } = require("./allowlist");
const { extractReadable } = require("./extract");

const MAX_BYTES = 1_500_000;
const DEFAULT_TIMEOUT_MS = 15_000;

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

async function fetchStudyPage(rawUrl, {
  allowlist,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  const validated = validateStudyUrl(rawUrl, allowlist);
  if (!validated.ok) return validated;
  if (typeof fetchImpl !== "function") return { ok: false, error: "study_fetch_unavailable" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("timeout"), Math.max(1_000, Math.min(30_000, timeoutMs)));
  if (typeof timeout.unref === "function") timeout.unref();
  let response;
  try {
    response = await fetchImpl(validated.url, {
      method: "GET",
      headers: {
        "Accept": "text/html, text/plain;q=0.9, application/xhtml+xml;q=0.8",
        "User-Agent": "MotorBoyStudio-StudyLibrary/1.0 (read-only; allowlisted)",
        "Accept-Language": "th, en;q=0.8"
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
      url: validated.url
    };
  } finally {
    clearTimeout(timeout);
  }

  if (response.status >= 300 && response.status < 400) {
    return { ok: false, error: "redirect_blocked", status: response.status, url: validated.url };
  }
  if (!response.ok) return { ok: false, error: "study_fetch_http_error", status: response.status, url: validated.url };
  if (typeof response.url === "string" && response.url && response.url !== validated.url) {
    return { ok: false, error: "response_url_changed", url: validated.url };
  }
  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["text/html", "text/plain", "application/xhtml+xml"].includes(contentType)) {
    return { ok: false, error: "unsupported_content_type", contentType, url: validated.url };
  }
  const body = await readBodyLimited(response, MAX_BYTES);
  if (body.tooLarge) return { ok: false, error: "study_page_too_large", url: validated.url };
  const extracted = extractReadable(body.text, { contentType });
  if (!extracted.text || extracted.words < 20) {
    return { ok: false, error: "not_enough_readable_text", url: validated.url, title: extracted.title };
  }
  return {
    ok: true,
    url: validated.url,
    origin: validated.origin,
    path: validated.path,
    source: validated.source,
    title: extracted.title || validated.source.name,
    text: extracted.text,
    excerpt: extracted.excerpt,
    characters: extracted.characters,
    words: extracted.words,
    contentType,
    contentHash: crypto.createHash("sha256").update(extracted.text, "utf8").digest("hex"),
    fetchedAt: new Date().toISOString()
  };
}

module.exports = {
  MAX_BYTES,
  fetchStudyPage,
  readBodyLimited
};
