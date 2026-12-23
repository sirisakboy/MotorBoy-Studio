# Supabase Edge Functions Runbook

## Surface in this repo

- `supabase/functions/studio-catalog-sync/index.ts` — syncs catalog entries from allowed GitHub repos (`sirisakboy/love-u`, `sirisakboy/file`) into Supabase PostgREST; it counts files, never executes skill scripts or ECU binaries.

## Prerequisites

1. Supabase CLI installed and linked:
   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   ```
2. Local env file `supabase/.env.local` (never committed) containing function secrets listed below.

## Required secrets

| Secret | Purpose |
|---|---|
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` or service key | PostgREST write access for the catalog |
| `GITHUB_TOKEN` | Raised rate limit for the two allowed repos; anonymous fallback possible but flaky on large batches |
| `CATALOG_SYNC_SHARED_SECRET` | Callers must send `Authorization: Bearer <CATALOG_SYNC_SHARED_SECRET>`; reject otherwise |

## Deploy

```bash
supabase functions deploy studio-catalog-sync --project-ref <project-ref>
supabase secrets set --project-ref <project-ref> GITHUB_TOKEN=... CATALOG_SYNC_SHARED_SECRET=...
```

## Verify after deploy

```bash
curl -sS -X POST "$SUPABASE_URL/functions/v1/studio-catalog-sync" \
  -H "Authorization: Bearer $CATALOG_SYNC_SHARED_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"repos":["sirisakboy/love-u"],"dryRun":true}'
```

Expected: HTTP 200, JSON summary with processed skill counts; unauthenticated call must return 401. Repeat with `dryRun:false` only after the dry-run summary looks correct.

## Type safety (deferred hardening)

There is no `supabase/tsconfig.json` yet. When added, CI should run:

```bash
npx tsc --noEmit -p supabase/tsconfig.json
```

until then, keep the function dependency-free and run `deno check` (or the CLI's type step) locally before deploy.

## Rollback

1. `supabase functions deploy studio-catalog-sync --project-ref <project-ref>` from the previous Git commit (CLI always deploys working-tree source, so revert the file first).
2. Keep the previous catalog table intact; the function writes rows but does not drop tables.
3. If a bad write occurred, remove rows by `sourceRepo` and sync commit timestamp from the last good run.

## Guardrails

- Only the two allowlisted repos may be requested; the function enforces this server-side.
- Restricted dual-use subdirectories are filtered before insert; do not remove the lists without a security review.
