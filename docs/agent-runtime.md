# Agent Runtime and Durable Tool Execution

Last updated: 2026-12-08

## Current architecture

```text
Operator / scheduler
  -> authenticated Vercel Function API
  -> Supabase Postgres durable queue
  -> leased worker invocation
  -> server-side Agent Runtime
  -> OpenAI-compatible model (Vercel AI Gateway by default)
  -> allowlisted read-only Tool Execution Bridge
  -> persisted result, tool trace, and audit events
```

The browser remains the only enabled code sandbox. Codespaces, Cloudflare, and Vercel Sandbox were probed and are disabled; see [provider-readiness.md](./provider-readiness.md). The agent runtime does not expose a shell, filesystem, SSH, arbitrary network fetch, or host binary execution.

## Server APIs

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/agent/status` | `GET` | Provider, tool, and execution-boundary status |
| `/api/agent/run` | `POST` | Authenticated synchronous agent run |
| `/api/agent/jobs` | `POST` | Enqueue a durable job with an idempotency key |
| `/api/agent/jobs?id=<uuid>` | `GET` | Read job state, result, and event trace |
| `/api/agent/jobs` | `PATCH` | Approve a job with `{ "id": "...", "action": "approve" }` |
| `/api/agent/worker` | `GET` / `POST` | Authenticated scheduler endpoint that claims and executes one job |

All endpoints require `Authorization: Bearer <token>`. The operator APIs use `MOTORBOY_AGENT_API_TOKEN`; the worker uses `MOTORBOY_AGENT_WORKER_SECRET` or Vercel's `CRON_SECRET`. Tokens must be at least 32 characters.

Example enqueue request:

```json
{
  "idempotencyKey": "repair-intake-2026-12-08-0001",
  "messages": [
    { "role": "user", "content": "Validate this JSON and summarize the result: {\"job\":42}" }
  ],
  "toolNames": ["json_validate"],
  "maxAttempts": 3
}
```

The response includes a durable job id. Poll `GET /api/agent/jobs?id=<id>` until `status` is `succeeded` or `failed`. A repeated enqueue with the same idempotency key returns the same job rather than creating duplicate work.

Data-changing tools require `requiresApproval` and cannot be claimed until an authenticated operator sends the approval request. Unknown tool names fail closed. At present every exposed tool is read-only:

- `dtc_lookup`
- `vin_inspect`
- `json_validate`
- `text_encode`
- `sha256_checksum`
- `catalog_health`

## Model provider

The provider is an OpenAI-compatible Chat Completions client with bounded requests, no redirects, timeouts, response-size limits, and server-only credentials.

### Vercel AI Gateway (default deployment configuration)

- `AI_PROVIDER_AUTH_MODE=vercel-oidc`
- `AI_PROVIDER_MODEL=openai/gpt-5-mini`
- The runtime reads the per-request `x-vercel-oidc-token` header.
- OIDC credentials are only sent to `https://ai-gateway.vercel.sh`.
- No model API key is needed when the Vercel project has OIDC enabled.

An API-key mode remains available for a different OpenAI-compatible HTTPS provider. See `.env.example`.

## Durable storage

The dedicated Supabase project is `motorboy-agent-runtime` (`whomuaclbjixxnttpdbs`). The schema is in `migrations/0002_agent_runtime.sql` and provides:

- `agent_jobs`: idempotent queue, approval state, leases, attempts, results, and errors
- `agent_job_events`: append-only tool/runtime trace
- `agent_audit_events`: append-only security and lifecycle audit log
- atomic `FOR UPDATE SKIP LOCKED` job claims
- lease expiry recovery with bounded retry/backoff
- completion and failure guarded by a matching lease id
- RLS with no anon/authenticated policies; only the service role can execute queue RPCs

`SUPABASE_SERVICE_ROLE_KEY`, `MOTORBOY_AGENT_API_TOKEN`, `MOTORBOY_AGENT_WORKER_SECRET`, and `CRON_SECRET` are stored as sensitive Vercel environment variables. `.env` files are ignored by Git.

## Worker scheduling

A Supabase `pg_cron` + `pg_net` scheduler checks once per minute and only calls the worker when an eligible queued job exists. The worker bearer token is stored in Supabase Vault; idle minutes make no HTTP request. A daily Vercel Cron entry in `vercel.json` is also configured as a fallback. For interactive work, invoke the worker immediately after enqueueing instead of waiting for the next minute.

The scheduler setup is in `migrations/0003_agent_scheduler.sql`. Replace the Vault placeholder before applying it to another project. A job is only reported successful after the worker has persisted the final model answer, tool trace, usage, and audit event.

## Security controls

- Timing-safe bearer authentication for operator and worker APIs
- Per-instance rate limiting, body limits, and no-store responses
- Strict user/assistant conversation input; callers cannot spoof system or tool messages
- Tool names are selected from a server-side allowlist, not from model-provided URLs or commands
- Tool arguments are bounded and parsed as JSON; unknown tools fail closed
- Data-changing tool policy requires approval before the queue can claim a job
- Provider redirects are blocked and upstream error bodies are not returned
- OIDC tokens are never returned by status APIs or written to logs
- The service-role key stays server-side
- No arbitrary shell, package install, SSH, host filesystem, or container execution is exposed

The current rate limiter is per warm serverless instance. A shared distributed limiter is still required before exposing the API to many users or multiple regions.


## Deployment status (2026-12-08)

PR #29 (runtime) and PR #30 (scheduler) are merged into `main`. The branch preview built successfully with five serverless functions. The subsequent production deployment was **rate-limited by Vercel** (`api-deployments-free-per-day`, retry in 24 hours), so the new APIs are not yet live on the production alias. No deployment was retried through another path.

Before treating the production runtime as operational, verify:

1. The latest `main` deployment is `READY`.
2. `GET /api/agent/status` returns the configured provider without exposing secrets.
3. An authenticated enqueue reaches `succeeded` with a stored tool trace.
4. Supabase `cron.job` is active and Vercel Cron remains enabled.

## Validation

`npm test` covers the provider adapter, runtime tool loop, allowlisted tools, durable queue/store adapter, authentication, approval, worker behavior, and a full mocked end-to-end run where the agent receives work, calls `json_validate`, stores the result, and reports success. Live Supabase SQL probes verified enqueue, claim, completion, and privilege boundaries.
