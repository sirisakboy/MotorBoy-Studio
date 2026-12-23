# Frontend Modularization Plan (Phase 3 roadmap)

## Current state

| File | Lines | Role |
|---|---|---|
| `assets/app.js` | ~3,912 | Global init, UI wiring, panels, tools, polling |
| `assets/studio-modules.js` | ~2,074 | Module registry, feature panels, lab tools |
| `assets/motorboy-api-client.js` | 233 | Shared API v1 client (already extracted) |
| Remaining `assets/*.js` | one lab/feature each | Mostly standalone scripts loaded via `<script>` |

There is **no bundler**; the page loads plain global scripts. Refactors must preserve that constraint: no `import`/`export` syntax in browser files unless the whole loading model changes.

## Goals

1. Cut `app.js` under ~1,200 lines by responsibility, not by forced bundling.
2. Route every `fetch(...)` call through one client surface so error handling, auth headers and retries match.
3. Keep every existing test green after each step; regression test `tests/static-ui-flags.test.cjs` guards removed references.

## Split candidates (safe order)

1. **`assets/ui/flags.js`** — hidden/disabled feature markers and `setFeatureEnabled()` registry.
2. **`assets/ui/dom.js`** — `$`, `$$`, `el()`, toast and panel helpers currently repeated inside `app.js`.
3. **`assets/data/atlas.js`** — Atlas inventory loaders (reuse the generated Atlas JSON, no duplicated fetch).
4. **`assets/data/crypto-news.js`** — unify duplicated crypto/news polling from `app.js` and `studio-modules.js` into one module.
5. **`assets/labs/`** — move per-lab initializers (finance, model, vision, translation, game lab) one file at a time.
6. **`app.js` shell** — init orchestration only; calls module `boot()` functions in order.

## Adoption rule

- New file attaches to `window.MotorBoy.<Module>`; old globals kept as thin aliases for one release.
- Each PR moves **one module**, adds or extends its test, and leaves a `// legacy alias` comment.
- Never merge module movement with behavior fixes in the same commit.

## Rejected for now

- Switching to Vite/esbuild: would change Vercel build, cache hashes and offline Pyodide loading; revisit only after bundle budget (see `perf-pwa-budget.md`) fails twice.
- Rewriting to a framework: no framework boundary exists today; risk outweighs benefit.

## Acceptance criteria

- `assets/app.js` ≤ 1,200 lines; every fetch outside `motorboy-api-client.js` counted in a CI grep check.
- Full test suite stays green; `npm run build` unchanged in output list.
- No new third-party runtime dependency.
