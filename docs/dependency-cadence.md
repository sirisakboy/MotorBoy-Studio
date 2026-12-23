# Dependency Cadence

## Policy

| Tier | Cadence | Action |
|---|---|---|
| Production runtime deps (`dependencies`) | Monthly, patch/minor only in regular window | Test full suite; commit lockfile change alone |
| Dev tooling (eslint, test, build) | Monthly; major upgrades in a dedicated branch | Review release notes; keep Node engine aligned |
| Security advisories | Within 7 days of report | `npm audit`, targeted patch, rerun suite |
| `engines.node` | Track current active LTS; repo floor is `>=24.12.0` (`.nvmrc`) | Bump floor only when CI and Vercel both support it |

## Monthly procedure

```bash
npm outdated
npm audit --omit=dev
npm install <pkg>@<verified-version>
npm run lint && npm run check:migrations && npm test && npm run build
```

Rules:

- One dependency family per commit; never batch unrelated upgrades.
- Lockfile (`package-lock.json`) always committed with the package change.
- No upgrades inside a hotfix release unless the advisory is critical.
- Record outcome in the release note: version before → after, suite result.

## Current watch items

- `eslint` line currently 10.x with `@eslint/js` 9.x flat config; keep the plugin set minimal until recommended rules tighten (see `eslint.config.mjs`).
- K-Line SDK version is read dynamically from its package (`core/kline/routes.js`); do not hardcode again.
- Pyodide and vendor bundles are copied, not npm-managed; bumping them is a manual assets PR and must update `sw.js` cache name in the same change.

## Removal over addition

When a new dependency is proposed, first check `assets/motorboy-api-client.js` and `core/integrations/` for an existing implementation; unused packages are removed in the next cleanup window rather than left dormant.
