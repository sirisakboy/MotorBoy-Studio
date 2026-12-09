"use strict";

const BLOCK_TAGS = /<\/(?:p|div|section|article|main|h[1-6]|li|tr|blockquote|pre|br)\s*>/gi;
const DROP_BLOCKS = /<(script|style|noscript|svg|template|iframe|form|button|nav|footer|header|aside)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

function decodeEntities(value) {
  const named = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    hellip: "…"
  };
  return String(value || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === "#") {
      const hex = entity[1]?.toLowerCase() === "x";
      const number = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(number) || number < 0 || number > 0x10ffff) return match;
      try {
        return String.fromCodePoint(number);
      } catch {
        return match;
      }
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/\r/g, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractReadable(source, { contentType = "text/html", maxChars = 120_000 } = {}) {
  const raw = String(source || "").slice(0, 2_000_000);
  const plain = /^text\/plain\b/i.test(contentType);
  let title = "";
  let text = raw;
  if (!plain) {
    const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(raw);
    title = normalizeText(decodeEntities(titleMatch?.[1] || "")).slice(0, 300);
    text = raw
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(DROP_BLOCKS, " ")
      .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_match, _level, content) => `\n\n${content}\n\n`)
      .replace(/<li\b[^>]*>/gi, "\n• ")
      .replace(BLOCK_TAGS, "\n")
      .replace(/<[^>]+>/g, " ");
  }
  const normalized = normalizeText(decodeEntities(text)).slice(0, maxChars);
  const lines = normalized.split("\n").map((line) => line.trim()).filter(Boolean);
  const excerpt = lines.join(" ").slice(0, 500);
  return {
    title,
    text: lines.join("\n"),
    excerpt,
    characters: lines.join("\n").length,
    words: (lines.join(" ").match(/[\p{L}\p{N}]+/gu) || []).length
  };
}

module.exports = {
  decodeEntities,
  normalizeText,
  extractReadable
};
