# Dependency Audit Snapshot (release hardening)

## Production runtime dependencies

| Package | Role | Note |
|---|---|---|
| `express` | Server/catalog router | Keep on active LTS-compatible line |
| `@google/genai` | Optional Gemini client | Only invoked when `GEMINI_API_KEY` exists |
| `firebase`, `firebase-admin` | Client/admin integration | Admin stays server-side; never bundle keys to browser |
| `@smongrot/sdk` | K-Line adapter | Version read dynamically at runtime |
| `cookie-parser` | Cookie parsing | Small middleware |
| `quickjs-emscripten`, `@jitl/quickjs-*` | Sandbox experiments | Current main path does not execute remote code; watch advisories closely |
| `sucrase` | Build-time transpile helper | dev-adjacent; audit with dev window |
| `undici` | HTTP client helpers | Prefer global `fetch` in new code; prune if unused |

## Audit procedure

- Local mirror registries (e.g. `npmmirror.com`) may return `NOT_IMPLEMENTED` for `npm audit`; this is a registry limitation, not a clean bill of health.
- CI step `Production dependency audit (informational)` runs on GitHub's registry with `--audit-level=high` and is non-blocking until a policy decides to block on high advisories.
- Before every release window run locally against the official registry:

```bash
npm audit --omit=dev --audit-level=high
npm outdated --omit=dev
```

- Patch/minor production upgrades go through the monthly cadence in `docs/dependency-cadence.md`; major upgrades land on a dedicated branch with full `npm test` and boot smoke.

## Release watch list

1. QuickJS/sandbox packages: remove or move `experimental/` if the dual-runtime decision drops them (see `docs/sandbox-runtime-status.md`).
2. Firebase bundles: confirm generated client size and that admin code never reaches `assets/`.
3. `@smongrot/sdk`: lock only through runtime `require(...package.json)`, never hardcode a version string in routes.
4. New features in this branch (`core/tts`, `core/clarify`, `core/t2t-bot`) add zero production dependencies.

## Current policy status

- Blocking gate: tests, syntax, ESLint errors, migration sequence, build, boot smoke.
- Non-blocking: dependency audit output, outdated report, Lighthouse budget.
