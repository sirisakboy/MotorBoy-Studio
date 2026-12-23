# RCMB Isan TTS — Ultrathink Offline Voice Analysis

## Scope

- Dialect supported in this version: **Thai-Isan (อีสาน) only**.
- Synthesis engine: browser **SpeechSynthesis** (`th-TH` base voice + local prosody plan); there is no Isan BCP-47 tag, so the pipeline labels the plan with `dialectTag: "iso"` and tunes rate/pitch/pauses locally.
- Provider posture: **no external model call on this path** (`provider: null`, `offline: true`); it does not consume Gemini/API tokens. The existing `/api/gemini/voice-turn` remains the separate token-backed voice feature.

## Endpoints

| Route | Purpose |
|---|---|
| `POST /api/tts/plan` | Body `{text, level}`; returns ultrathink linguistic plan. Levels: `fast`, `standard`, `ultrathink` (default). |
| `POST /api/tts/sample` | Consent-gated corpus append; rejects without `consent: true`; rejects any audio field. |
| `GET /api/tts/corpus` | JSONL file/line/rating summary. |
| `GET /api/tts/health` | Capability probe (`dialect: "isan"`, `offline: true`). |

Rate limits (per IP, fail-open): plan 30/min, sample 60/min.

## Ultrathink pipeline (`core/tts/pipeline.js`)

1. **Orthography** — NFKC normalization, max 2,000 chars, character/latin-identifier inventory.
2. **Lexicon** — longest-match against the seed Isan lexicon (`core/tts/isan-lexicon.js`), coverage %, particle hits.
3. **Prosody** — clause splitting; question rise, polite-particle softening, slower part-number reading, pause after clause.
4. **Corpus readiness** — schema preview and expansion notes for future regional languages.

Fast level keeps orthography only; standard adds lexicon and prosody.

## Corpus contract (`data/tts-corpus/isan-YYYY-MM.jsonl`)

Stored per sample:

- `textHash` (SHA-256) always; raw `text` only when `includeText: true` and consent given.
- `level`, `tokenCount`, `isanHits`, `voiceName`, `voiceLang`, `utteranceMs`, `boundaryCount`, optional `rating` 1–5, free-text `feedback`, `planHash`.
- Forbidden fields: `audio`, `audioBase64`, `blob`, `media`, `voiceBlob`, `wav`. No audio bytes ever leave the device through this endpoint.

## Roadmap to other regional languages

The record schema already carries `dialect`; adding a sibling lexicon under `core/tts/<dialect>-lexicon.js` and a dialect selector covers another language without changing the route contract. Isan remains the only enabled profile until its coverage and rating baseline are stable.

## Verification map

- Pure pipeline/schema/store tests: `tests/isan-tts.test.cjs`
- Static UI/reference regression: `tests/static-ui-flags.test.cjs`
- Route mount appears in boot smoke and local `GET /api/tts/health`

## Open tuning items

- Expand the seed lexicon from real shop transcripts (ratings + feedback samples).
- Add per-word override table for words the base Thai voice mispronounces (e.g. technical/clutch terms).
- Once a second dialect is added, introduce a dialect-coverage dashboard from `/api/tts/corpus`.
