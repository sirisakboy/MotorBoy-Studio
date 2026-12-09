# Git-backed Skill MCP and Catalog Sync

## Architecture

```
GitHub (canonical)                 Supabase (query/index)                 MCP clients
sirisakboy/love-u  --sync-->       studio_skills (849)          -->      prompts/list + prompts/get
sirisakboy/file    --metadata-->   studio_ecu_files (376)       -->      tools + resources
                                   studio_import_runs (audit)
```

- The Git repositories remain canonical for skill instructions and ECU binaries.
- Supabase stores searchable metadata, hashes, provenance, duplicate links, and
  import history. ECU binary copies created: **0**.
- Skill scripts are counted but never copied or executed.
- Retrieval/knowledge does not train model weights. The Python/Go training
  pipeline remains a separate, future approval-gated stage.

## MCP surface

`POST /api/mcp` now advertises `tools`, `prompts`, and `resources` capabilities.

Tools:

- `motorboy_skill_menu` — collections, subdomains, categories, and counts.
- `motorboy_skill_catalog_search` — search skill metadata.
- `motorboy_skill_catalog_get` — get a skill by exact name or UUID; markdown is
  opt-in and bounded.
- `motorboy_ecu_file_search` — search the GitHub-backed ECU metadata catalogue.
- `motorboy_ecu_file_get` — get one ECU metadata record by UUID.
- `motorboy_catalog_status` — counts, last sync, and storage mode.

Prompts (the skill menu):

- `prompts/list` — cursor-paginated skill menu, 100 entries per page.
- `prompts/get` — returns the skill instructions as a bounded reference prompt
  with source repo, commit, path, SHA-256, category, and a disabled execution
  policy. Optional `task` argument is limited to 2,000 characters.

Resources:

- `motorboy://catalog/status`
- `motorboy://skills/menu`
- `motorboy://skills/{id}`
- `motorboy://ecu/{id}`

All skill/ECU MCP surfaces are read-only. Unconfigured deployments fail closed
with `studio_catalog_store_not_configured`.

## Sync paths

### 1. Supabase Edge Function + pg_cron (production default)

`supabase/functions/studio-catalog-sync/index.ts` is a self-contained Deno
function. It:

1. Resolves the source commit through the GitHub API.
2. Downloads the repository tarball from codeload.github.com.
3. Parses skill frontmatter/content and ECU metadata/hashes.
4. Upserts to Supabase and archives removed paths (`is_present=false`).
5. Writes an audit row to `studio_import_runs`.

Security properties:

- Only `sirisakboy/love-u` and `sirisakboy/file` are accepted.
- `STUDIO_SYNC_TOKEN` is required and compared in constant time.
- Supabase's injected `SUPABASE_SERVICE_ROLE_KEY` is used server-side only.
- `GITHUB_TOKEN` is optional (higher GitHub API rate limits); never expose it to
  browser code.
- Requests larger than 32 KB and invalid refs/actions are rejected.

Manual invocation:

```bash
curl -X POST "$SUPABASE_URL/functions/v1/studio-catalog-sync" \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -H "x-sync-token: $STUDIO_SYNC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"sync","dryRun":false}'
```

`action` may be `sync`, `skills`, `ecu`, or `status`. Use `dryRun:true` to
inspect counts without writes. The function returns the resolved commit and
per-repository summaries.

`migrations/0009_catalog_sync_scheduler.sql` installs:

- private `studio_sync_config` (RLS, no anon/authenticated grants),
- `invoke_studio_catalog_sync()` (service-role only), and
- a daily 01:45 UTC pg_cron job.

Insert the per-project config once (see the migration header) so the scheduled
job can call the function. The cron job can be inspected with:

```sql
select jobname, schedule, active from cron.job where jobname = 'studio-catalog-sync';
select public.invoke_studio_catalog_sync();
```

### 2. GitHub Actions (manual/CI equivalent)

`.github/workflows/sync-studio-catalogs.yml` runs the same Node importer on a
GitHub runner. Configure repository secrets:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Run **Sync Studio catalogs** from the Actions tab, or trigger a
`repository_dispatch` event of type `studio-catalog-sync`. It supports
`dry_run`, `skills_ref`, and `ecu_ref`, and uploads the inventory summary as an
artifact. Keep either this workflow manual or disable the pg_cron job if you
do not want duplicate daily import runs.

## Verification

```sql
select public.studio_catalog_stats();
select public.studio_skill_menu();
select * from public.list_studio_skills('', '', '', 10, 0);
select source_kind, status, source_repo, source_ref, stats
from public.studio_import_runs order by started_at desc limit 5;
```

Expected baseline for the current Git heads:

| Repository | Commit | Result |
|---|---|---|
| love-u | `ad833cb7509b` | 849 skills, 3 collections, execution disabled |
| file | `1d2c5e521b4d` | 376 ECU files, 297 unique contents, 65 duplicate groups / 144 files |

The scheduled function updates these counts only when Git changes.

## Known limitations

- GitHub API rate limits may prevent commit resolution on shared egress IPs.
  The tarball sync still works and records the ref; set `GITHUB_TOKEN` on the
  function for reliable commit provenance.
- The edge function copies its parser from `core/catalogs/*.js` for standalone
  deployment. Keep both implementations aligned when changing classification
  or inference rules; tests compare their expected counts.
- Skills are reference prompts, not an executable agent runtime. MCP clients
  must still enforce their own safety and approval policies.