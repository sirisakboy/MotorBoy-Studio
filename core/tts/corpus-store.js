"use strict";

// Durable append-only corpus for Isan TTS study samples.
// Privacy stance: no audio bytes, no browser identifiers; text is stored as a
// SHA-256 hash unless the caller explicitly sets includeText. Lines are JSONL
// so future dialects can live in sibling files without schema changes.

const fs = require("node:fs");
const path = require("node:path");
const { validateSample, sampleTextHash, MAX_TEXT_CHARS } = require("./pipeline");

function defaultRoot() {
  return path.resolve(__dirname, "..", "..", "data", "tts-corpus");
}

function monthFile(root, now = new Date()) {
  const stamp = now.toISOString().slice(0, 7);
  return path.join(root, `isan-${stamp}.jsonl`);
}

function buildSampleRecord(input) {
  const text = String(input.text || "").slice(0, MAX_TEXT_CHARS);
  const includeText = input.consent === true && input.includeText === true;
  return {
    schemaVersion: 1,
    source: "rcmb-tts",
    dialect: "isan",
    level: input.level || "ultrathink",
    textHash: sampleTextHash(text),
    includeText,
    text: includeText ? text : undefined,
    tokenCount: Number.isInteger(input.tokenCount) ? input.tokenCount : 0,
    isanHits: Number.isInteger(input.isanHits) ? input.isanHits : 0,
    voiceName: String(input.voiceName || "").slice(0, 80),
    voiceLang: String(input.voiceLang || "th-TH").slice(0, 24),
    utteranceMs: Number.isFinite(input.utteranceMs) ? Math.max(0, Math.round(input.utteranceMs)) : 0,
    boundaryCount: Number.isInteger(input.boundaryCount) ? input.boundaryCount : 0,
    rating: Number.isInteger(input.rating) ? input.rating : null,
    feedback: String(input.feedback || "").slice(0, 500),
    planHash: String(input.planHash || "").slice(0, 128),
    createdAt: new Date().toISOString()
  };
}

function appendSample(input, options = {}) {
  const root = options.root || process.env.TTS_CORPUS_DIR || defaultRoot();
  const record = buildSampleRecord(input);
  const validation = validateSample(record);
  if (!validation.ok) {
    return { ok: false, status: 400, errors: validation.errors, record: null };
  }
  fs.mkdirSync(root, { recursive: true });
  const file = monthFile(root, options.now);
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`, "utf8");
  return { ok: true, status: 201, file, record };
}

function readCorpusSummary(root = defaultRoot()) {
  if (!fs.existsSync(root)) return { files: 0, lines: 0, ratings: 0 };
  const files = fs.readdirSync(root).filter((name) => name.endsWith(".jsonl"));
  let lines = 0;
  let ratings = 0;
  for (const name of files) {
    const content = fs.readFileSync(path.join(root, name), "utf8");
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      lines += 1;
      try {
        const row = JSON.parse(line);
        if (Number.isInteger(row.rating)) ratings += 1;
      } catch {
        // Malformed historical lines do not block new appends.
      }
    }
  }
  return { files: files.length, lines, ratings, root };
}

module.exports = { buildSampleRecord, appendSample, readCorpusSummary, defaultRoot };
