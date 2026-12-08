# Execution Provider Readiness

Last reviewed: 2026-12-08

## Decision

Only `browser-local` remains enabled. Providers that could not be opened or verified from the connected environment were removed from the active routing path so they do not consume implementation time or appear available.

| Provider | Probe result | Decision |
|---|---|---|
| Browser Local | Six browser tools and local PWA are functional | **Keep enabled** |
| GitHub Codespaces | Authenticated as `sirisakboy`; inventory returned 0 Codespaces. A create attempt failed with `you cannot create codespaces with that repository`; billing usage returned HTTP 404. No Codespace was created. | **Disabled** |
| Cloudflare Dynamic Workers | No connected Cloudflare account or API credentials; `wrangler whoami` reports unauthenticated. Entitlement and quota are unverified. | **Disabled** |
| Cloudflare Containers | No connected Cloudflare account, container entitlement, storage binding, or quota telemetry. | **Disabled** |
| Vercel Sandbox | SDK 5.2.0 install succeeded, but a real `Sandbox.create` failed with `LocalOidcContextError` because OIDC credentials were unavailable; no sandbox was created. | **Disabled** |

Disabled providers remain fail-closed in `core/sandbox/policy.json`. Supplying optimistic booleans cannot enable them: the policy itself must be changed only after a new live entitlement, quota, and execution probe passes.

## Re-test gate

A provider may be re-enabled only when all of the following are true:

1. A real isolated workload starts and completes a fixed read-only command.
2. The workload is stopped and its usage is recorded.
3. Entitlement and current quota come from an authoritative account API.
4. Durable usage storage and an atomic concurrency lease are configured.
5. Authentication, authorization, audit logging, and spend limits are active.
6. Integration tests pass against the provider runtime.
