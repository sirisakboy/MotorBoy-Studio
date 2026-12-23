"use strict";

// Offline Isan TTS analysis pipeline.
// No provider call and no token budget: linguistic analysis runs locally,
// speech synthesis is expected from the browser SpeechSynthesis surface.
// Current dialect scope: Isan (Northeastern Thai) only. Other dialects and
// languages enter as metadata warnings, not synthesized dialect profiles.

const crypto = require("node:crypto");
const { SORTED_MATCHERS, lookup } = require("./isan-lexicon");

const LEVELS = Object.freeze({ fast: 1, standard: 2, ultrathink: 3 });
const MAX_TEXT_CHARS = 2000;
const FORBIDDEN_SAMPLE_FIELDS = ["audio", "audioBase64", "blob", "media", "voiceBlob", "wav"];

const THAI_IDENTIFIER = /[\u0E01-\u0E5B]/g;
const LATIN_IDENTIFIER = /[A-Za-z0-9][A-Za-z0-9._-]*/g;

function normalizeIsanText(raw) {
  const text = String(raw ?? "")
    .normalize("NFKC")
    .replace(/\r\n?/g, " ")
    .replace(/\t+/g, " ")
    .replace(/[ \u00A0]+/g, " ")
    .trim();
  return text.slice(0, MAX_TEXT_CHARS);
}

function segmentTokens(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const probe = SORTED_MATCHERS.find((entry) => text.startsWith(entry.w, i));
    if (probe) {
      tokens.push({
        raw: probe.w,
        start: i,
        end: i + probe.w.length,
        kind: "isan",
        gloss: probe.gloss,
        en: probe.en,
        rtgs: probe.rtgs,
        matchKind: probe.kind
      });
      i += probe.w.length;
      continue;
    }

    const rest = text.slice(i);
    let match;
    if ((match = rest.match(/^[A-Za-z0-9][A-Za-z0-9._-]*/)) ) {
      tokens.push({ raw: match[0], start: i, end: i + match[0].length, kind: "latin" });
      i += match[0].length;
      continue;
    }
    if ((match = rest.match(/^[\u0E01-\u0E5B]+/))) {
      const known = lookup(match[0]);
      tokens.push({
        raw: match[0],
        start: i,
        end: i + match[0].length,
        kind: known ? "isan" : "thai",
        gloss: known ? known.gloss : undefined,
        rtgs: known ? known.rtgs : undefined
      });
      i += match[0].length;
      continue;
    }
    if ((match = rest.match(/^\s+/))) {
      tokens.push({ raw: match[0], start: i, end: i + match[0].length, kind: "space" });
      i += match[0].length;
      continue;
    }
    const ch = rest[0];
    tokens.push({ raw: ch, start: i, end: i + 1, kind: "punct" });
    i += 1;
  }
  return tokens;
}

function dialectSignal(tokens, rawText) {
  const hits = tokens.filter((token) => token.kind === "isan");
  const particleHits = hits.filter((token) => token.matchKind === "particle" || token.matchKind === "polite");
  const visibleChars = tokens.filter((t) => t.kind !== "space").reduce((sum, t) => sum + t.raw.length, 0);
  const hitChars = hits.reduce((sum, t) => sum + t.raw.length, 0);
  const coverage = visibleChars > 0 ? hitChars / visibleChars : 0;
  const score = Math.min(1, coverage + particleHits.length * 0.04);
  return {
    code: "isan",
    detected: score >= 0.06,
    score: Number(score.toFixed(4)),
    coverage: Number(coverage.toFixed(4)),
    hitCount: hits.length,
    particleCount: particleHits.length,
    hits: hits.map((token) => ({ raw: token.raw, gloss: token.gloss, rtgs: token.rtgs })),
    latinIdentifiers: [...rawText.matchAll(LATIN_IDENTIFIER)].map((m) => m[0]).slice(0, 12)
  };
}

function clausePlan(text, tokens) {
  const clauses = text.split(/([.!?,;:]|\s+\/\s+)/).map((part) => part.trim()).filter(Boolean);
  return clauses.map((clause, index) => {
    const endsQuestion = /[?]|(บ่$)|ได๋ใหม่$|ไหม่?$/.test(clause);
    const hasPoliteParticle = tokens.some((token) => (
      token.start >= 0 &&
      token.kind === "isan" &&
      (token.matchKind === "polite" || token.matchKind === "particle") &&
      clause.includes(token.raw)
    ));
    const hasIdentifier = LATIN_IDENTIFIER.test(clause);
    return {
      index,
      text: clause,
      rate: hasIdentifier ? 0.95 : hasPoliteParticle ? 0.98 : 1.0,
      pitch: endsQuestion ? 1.08 : hasPoliteParticle ? 1.02 : 1.0,
      emphasis: hasIdentifier,
      pauseAfterMs: endsQuestion ? 420 : hasPoliteParticle ? 260 : 180
    };
  });
}

function analyzeUltrathink(rawText, level = "ultrathink") {
  const normalized = normalizeIsanText(rawText);
  const resolvedLevel = LEVELS[level] ? level : "ultrathink";
  const tokens = segmentTokens(normalized);
  const dialect = dialectSignal(tokens, normalized);
  const utterances = clausePlan(normalized, tokens);

  const characterStats = {
    chars: normalized.length,
    thaiChars: (normalized.match(THAI_IDENTIFIER) || []).length,
    latinTokens: dialect.latinIdentifiers.length,
    clauseCount: utterances.length
  };

  const passes = [];
  passes.push({
    name: "orthography",
    depth: LEVELS[resolvedLevel] >= 1 ? "normalization and character inventory" : "skipped",
    findings: [
      `normalized ${characterStats.chars} characters`,
      `${characterStats.thaiChars} Thai characters, ${characterStats.latinTokens} preserved identifier(s)`
    ]
  });
  if (LEVELS[resolvedLevel] >= 2) {
    passes.push({
      name: "lexicon",
      depth: "seed Isan lexicon matching",
      findings: [
        `${dialect.hitCount} lexicon hit(s), coverage ${(dialect.coverage * 100).toFixed(1)}%`,
        dialect.detected ? "Isan discourse markers present" : "no strong Isan marker; standard Thai read-through applied"
      ]
    });
    passes.push({
      name: "prosody",
      depth: "clause-level rate, pitch and pause plan",
      findings: [`${utterances.length} clause utterance(s) planned locally`]
    });
  }
  if (LEVELS[resolvedLevel] >= 3) {
    passes.push({
      name: "corpus-readiness",
      depth: "sample schema preview for dialect corpus expansion",
      findings: [
        "no audio bytes are collected; text plan metadata and feedback only",
        "record can be reused for other regional languages by adding lexicon files under core/tts/"
      ]
    });
  }

  const warnings = [];
  if (!normalized) warnings.push("empty_text");
  if (normalized && characterStats.thaiChars === 0) warnings.push("no_thai_script");
  if (normalized && !dialect.detected) warnings.push("isan_markers_low_coverage");
  if (normalized.length >= MAX_TEXT_CHARS) warnings.push("truncated_to_max_length");

  return {
    ok: true,
    dialect: dialect.code,
    scope: "isan-only",
    level: resolvedLevel,
    offline: true,
    provider: null,
    tokens: resolvedLevel === "fast" ? undefined : tokens.filter((t) => t.kind !== "space"),
    dialectSignal: dialect,
    characterStats,
    passes,
    speech: {
      engine: "browser-speechsynthesis",
      voice: {
        lang: "th-TH",
        dialectTag: "iso",
        note: "BCP-47 has no Isan code; th-TH base voice plus local prosody plan approximates Isan delivery.",
        preferredVoices: ["th-TH", "th"]
      },
      utterances
    },
    stats: {
      tokenCount: tokens.filter((t) => t.kind !== "space").length,
      isanHits: dialect.hitCount,
      coverage: dialect.coverage
    },
    warnings,
    generatedAt: new Date().toISOString()
  };
}

function sampleTextHash(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

function validateSample(record) {
  const errors = [];
  if (!record || typeof record !== "object" || Array.isArray(record)) return { ok: false, errors: ["record_must_be_object"] };
  if (record.schemaVersion !== 1) errors.push("schemaVersion_must_be_1");
  if (record.source !== "rcmb-tts") errors.push("source_must_be_rcmb_tts");
  if (record.dialect !== "isan") errors.push("dialect_must_be_isan");
  if (!LEVELS[record.level]) errors.push("level_invalid");
  if (typeof record.voiceName !== "string" || record.voiceName.length > 80) errors.push("voiceName_invalid");
  if (record.rating !== null && (!Number.isInteger(record.rating) || record.rating < 1 || record.rating > 5)) errors.push("rating_must_be_1_to_5");
  if (typeof record.feedback !== "string" || record.feedback.length > 500) errors.push("feedback_invalid");
  if (!Number.isInteger(record.tokenCount) || record.tokenCount < 0) errors.push("tokenCount_invalid");
  if (!Number.isInteger(record.isanHits) || record.isanHits < 0) errors.push("isanHits_invalid");
  if (typeof record.textHash !== "string" || !/^[a-f0-9]{64}$/.test(record.textHash)) errors.push("textHash_invalid");
  if (record.includeText) {
    if (typeof record.text !== "string" || record.text.length > MAX_TEXT_CHARS) errors.push("text_invalid_when_includeText");
  }
  for (const field of FORBIDDEN_SAMPLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(record, field)) errors.push(`forbidden_field_${field}`);
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(String(record.createdAt || ""))) errors.push("createdAt_invalid");
  return { ok: errors.length === 0, errors };
}

module.exports = {
  LEVELS,
  MAX_TEXT_CHARS,
  normalizeIsanText,
  segmentTokens,
  analyzeUltrathink,
  sampleTextHash,
  validateSample
};
