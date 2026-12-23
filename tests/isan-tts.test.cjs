"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  normalizeIsanText,
  segmentTokens,
  analyzeUltrathink,
  sampleTextHash,
  validateSample,
  MAX_TEXT_CHARS
} = require("../core/tts/pipeline");
const { ENTRIES } = require("../core/tts/isan-lexicon");
const { appendSample, buildSampleRecord, readCorpusSummary } = require("../core/tts/corpus-store");

test("seed Isan lexicon has stable required metadata", () => {
  assert.ok(ENTRIES.length >= 60, `expected at least 60 seed entries, got ${ENTRIES.length}`);
  for (const entry of ENTRIES) {
    assert.ok(entry.w && entry.gloss && entry.en && entry.rtgs && entry.kind, entry.w);
    assert.ok(entry.w.length <= 24, `long lexicon headword: ${entry.w}`);
  }
  const words = new Set(ENTRIES.map((entry) => entry.w));
  assert.equal(words.size, ENTRIES.length, "lexicon headwords must be unique");
});

test("normalization trims, collapses spaces and preserves Latin identifiers", () => {
  assert.equal(normalizeIsanText("  บ่เป็นไร\r\nเจ้า   CVT  Roller   "), "บ่เป็นไร เจ้า CVT Roller");
  assert.ok(normalizeIsanText("a".repeat(MAX_TEXT_CHARS + 10)).length <= MAX_TEXT_CHARS);
});

test("ultrathink plan returns four analysis passes and Isan signal", () => {
  const plan = analyzeUltrathink("บ่เป็นไรเจ้า ผ้าเบรกเบิ่ด ออกตัวช้า เท่าไรบ่", "ultrathink");
  assert.equal(plan.ok, true);
  assert.equal(plan.dialect, "isan");
  assert.equal(plan.scope, "isan-only");
  assert.equal(plan.offline, true);
  assert.equal(plan.provider, null);
  assert.equal(plan.passes.length, 4);
  assert.equal(plan.passes[0].name, "orthography");
  assert.ok(plan.dialectSignal.detected);
  assert.ok(plan.stats.isanHits >= 3);
  assert.ok(plan.speech.utterances.length >= 1);
  assert.equal(plan.speech.voice.lang, "th-TH");
  assert.equal(plan.speech.voice.dialectTag, "iso");
  assert.ok(plan.speech.utterances.some((item) => item.emphasis === false));
});

test("level fast reduces passes; standard returns lexicon and prosody", () => {
  const fast = analyzeUltrathink("สิไปซ่อม", "fast");
  assert.equal(fast.passes.length, 1);
  const standard = analyzeUltrathink("สิไปซ่อม", "standard");
  assert.equal(standard.passes.length, 3);
  assert.equal(standard.level, "standard");
});

test("plans flag empty, non-Thai and long inputs without crashing", () => {
  const empty = analyzeUltrathink("   ", "ultrathink");
  assert.ok(empty.warnings.includes("empty_text"));
  const latin = analyzeUltrathink("CVT Roller Weight timing chain slack", "standard");
  assert.ok(latin.warnings.includes("no_thai_script"));
  assert.ok(latin.warnings.includes("isan_markers_low_coverage"));
});

test("segmentation marks Isan hits, Thai runs and preserved identifiers", () => {
  const tokens = segmentTokens("เจ้าตรวจเช็ค Timing Chain Slack บ่ดี");
  const kinds = new Set(tokens.map((token) => token.kind));
  assert.ok(kinds.has("latin"));
  assert.ok(tokens.some((token) => token.kind === "isan" && token.raw === "บ่ดี"));
  assert.ok(tokens.some((token) => token.kind === "latin" && token.raw === "Timing"));
});

test("sample schema accepts metadata only and forbids audio fields", () => {
  const valid = buildSampleRecord({
    consent: true,
    level: "ultrathink",
    text: "บ่เป็นไรเจ้า",
    tokenCount: 7,
    isanHits: 3,
    voiceName: "Google ภาษาไทย",
    voiceLang: "th-TH",
    utteranceMs: 1820,
    boundaryCount: 5,
    rating: 4,
    feedback: "ฟังชัด",
    planHash: "fnv1a-demo"
  });
  const ok = validateSample(valid);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.ok, true);
  assert.equal(valid.text, undefined, "default stores only the hash");
  assert.match(valid.textHash, /^[a-f0-9]{64}$/);

  const withAudio = { ...valid, audioBase64: "AAAA" };
  assert.equal(validateSample(withAudio).ok, false);
  const badRating = { ...valid, rating: 9 };
  assert.equal(validateSample(badRating).ok, false);
  const badHash = { ...valid, textHash: "short" };
  assert.equal(validateSample(badHash).ok, false);
});

test("corpus store appends JSONL lines and summarizes counts", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "isan-tts-"));
  const first = appendSample({ consent: true, text: "เจ้าคักแป๊บเดียว", rating: 5, tokenCount: 4, isanHits: 2 }, { root });
  assert.equal(first.ok, true);
  const second = appendSample({ consent: true, text: "บ่เคยได้ยิน", rating: null, tokenCount: 4, isanHits: 2 }, { root });
  assert.equal(second.ok, true);
  const summary = readCorpusSummary(root);
  assert.equal(summary.lines, 2);
  assert.equal(summary.ratings, 1);
  const rejected = appendSample({ consent: true, rating: 9, tokenCount: 0, isanHits: 0 }, { root });
  assert.equal(rejected.ok, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("hash function is stable SHA-256", () => {
  assert.equal(sampleTextHash("บ่เป็นไร"), sampleTextHash("บ่เป็นไร"));
  assert.notEqual(sampleTextHash("บ่เป็นไร"), sampleTextHash("เป็นไรบ่"));
});
