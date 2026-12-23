# Clarify-Then-Compare Mode (Text → Clean Text → Two Adapters)

## Purpose

A separate Text-to-Text mode for shaky, unpolished, or fast-typing input. The local normalizer converts it into a literal structured prompt, then two adapters answer the same cleaned prompt so the operator can compare behavior:

- **cheap-local (`cheap-local`)** — deterministic, conservative local adapter. It only restates available facts, preserves identifiers, and asks for missing information; it cannot invent diagnosis, price, or parts.
- **expensive (`expensive`)** — existing Gemini text adapter, available only when `GEMINI_API_KEY` is configured. Without a key the route reports `available: false`; it never fabricates an expensive answer.

The comparison metrics describe **response patterns** (latency, entity retention, hedging, certainty phrases, unknown requests, structure). They are not a technical-truth score.

## Endpoints

| Route | Body | Result |
|---|---|---|
| `POST /api/clarify/analyze` | `{text}` | Normalized text, intent, entities, ambiguities, ready-to-use `cleanPrompt` |
| `POST /api/clarify/compare` | `{text, expensive?: true}` | Plan + both adapter results + neutral metric comparison |
| `GET /api/clarify/health` | — | Capability probe |

Rate limits per IP: analyze 40/min, compare 20/min.

## Normalizer pipeline (`core/clarify/normalizer.js`)

1. Noise removal: NFKC, zero-width markers, repeated punctuation, long stutter repeats, filler words.
2. Intent scoring: repair, question, comparison, status, greeting, free-text.
3. Entity preservation: OEM names, part codes/latin runs, numeric measurements; these tokens must survive into the cleaned prompt unchanged.
4. Ambiguity detection: missing vehicle/part, missing side, vague quality word, missing price subject, incomplete two-subject comparison.
5. Clean prompt with explicit rules: no invented facts, ask when data is missing, preserve technical identifiers, separate facts from advice.

## Metric definition

| Metric | Meaning |
|---|---|
| `latencyMs` | Wall-clock of that adapter call |
| `chars` / `sentenceHints` | Output size and rough density |
| `entitiesKept` / `entitiesTotal` | Preserved OEM/part-code tokens from the plan |
| `unknownRequests` | Explicit “need more information” markers |
| `hedgingPhrases` | Soft/probabilistic phrasing count |
| `certaintyClaims` | Strong-commitment phrase count (review against evidence) |
| `structuredLines` | Numbered/bulleted/labeled lines |

## Observed usage hypothesis

Cheap literal adapters tend to stay close to provided facts and request missing data; larger adapters can produce smoother, more socially polished answers but may assert beyond supplied evidence. This mode makes that difference observable per prompt rather than relying on impression alone. Do not treat a fluent, confident answer as evidence; check every technical claim against workshop records.

## Privacy and scope

- No audio collection; text remains in the request and UI.
- The expensive adapter calls the configured provider only when the key exists.
- Add a second cheap backend (small hosted model) behind `expensiveAnswer`'s sibling function when a real provider key policy exists; keep `available:false` semantics for missing configuration.
