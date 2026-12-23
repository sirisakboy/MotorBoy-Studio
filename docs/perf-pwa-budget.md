# Performance & PWA Budget

## PWA cache release convention

- `sw.js` uses `CACHE_NAME = "motorboy-studio-v<N>"`. Every shipped change that edits a precached asset (HTML, CSS, JS, images) must **bump N by 1 in the same commit**.
- Test guard: `tests/deployment-config.test.cjs` and `tests/static-ui-flags.test.cjs` validate the version format and that every precache entry exists.
- Stale-while-revalidate stays for navigation; precache entries are replaced wholesale on install — do not add `cache.put()` entries that outlive the new version.

## Size budget (initial mobile load, offline-first app)

| Budget | Target |
|---|---|
| HTML + core CSS + core JS (first screen) | ≤ 150 KB gzip-equivalent |
| Lab modules loaded on demand | ≤ 80 KB each, lazy on feature open |
| Pyodide/WASM runtime | Never in initial precache; lazy fetch on first Python tool use |
| Images (brand/rider) | WebP/AVIF preferred; each ≤ 120 KB |
| Service worker payload | ≤ 25 KB |

Measuring:

```bash
du -b assets/*.js assets/*.css index.html sw.js manifest.webmanifest | sort -n
```

Review any new asset pushing a lab over 80 KB before merge; prefer splitting or deferring the fetch.

## Runtime perf notes

- Polling loops (crypto, news, mascot status) must pause when their tab is hidden (`document.visibilityState`) and back off after errors.
- DOM renders inside feature panels should debounce; full-list re-renders on every poll are banned after the modularization plan lands (`frontend-modularization-plan.md`).
- Generated clients (`build:firebase`, `build:kline`, `atlas:build`) are build outputs; keep them deterministic and exclude hand edits.

## CI checks to add when budget is enforced

1. Total precache bytes assertion in a Node script (list files from `sw.js`, sum sizes, fail over cap).
2. Lighthouse CI (mobile preset) with performance ≥ 85, accessibility ≥ 90 on the landing route; non-blocking initially, blocking after two green runs.

## Current known heavy areas

- `assets/app.js` (~3,912 lines) and `assets/studio-modules.js` (~2,074 lines) ship on every page load; split per `frontend-modularization-plan.md` before adding new runtime code there.
- `assets/pyodide/` stays out of the main bundle and out of `sw.js` precache.
