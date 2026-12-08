# Online Sandbox Runtime and Storage Contract

## Objective

The web application is a control-plane client. It must not claim that a sandbox is online merely because the static site or API endpoint responds. A platform executor must pass a fresh health check and accept a durable job submission.

## Runtime planes

- **Control plane:** authenticates requests, validates tool metadata, evaluates provider entitlement/quota, selects a sandbox, and tracks job identifiers.
- **Execution plane:** provider-specific adapters accept jobs into a durable queue and expose job status. A request handler is not a persistent worker.
- **Storage plane:** each provider reports its actual volume capacity, used bytes, available bytes, storage class, and measurement time. No provider capacity is hard-coded in the common dispatcher.

## Adapter contract

A registered executor must implement:

- `health() -> { status: "ready" | "healthy", checkedAt }`
- `submit({ jobId, idempotencyKey, toolId, payload, requirements }, context) -> { accepted: true, jobId, status: "queued" | "running" }`
- `getJobStatus(jobId) -> { jobId, status }`
- `getStorageStatus() -> platform-measured storage report` when storage is used or exposed.

Storage reports identify `provider`, `volumeId`, `storageClass` (`persistent` or `ephemeral`), `capacityMode` (`fixed` or `unbounded`), `usedBytes`, and `measuredAt`. Fixed-capacity providers must report `capacityBytes`; the common layer calculates available bytes. Unbounded object stores report no fabricated capacity and leave `availableBytes` null. Their metered billing allowances must be enforced separately by the provider quota adapter (for example, GB-month usage is not the same as free disk bytes). Unknown, stale, inconsistent, or missing reports fail closed.

## 24/7 behavior

The web/API control plane may be request-driven. Long-running work must be accepted by a provider-managed durable queue/workflow and continue independently of the browser session and originating HTTP request. The browser polls job status; it does not keep the job alive.

Availability is not guaranteed by this contract. Production readiness additionally requires a deployed queue/worker, durable job state, persistent storage, authentication, authorization, rate limits, audit events, retries with idempotency, recovery/dead-letter handling, monitoring, and tested backups.

## Recommended Cloudflare deployment profile

This is the preferred edge/control-plane layout, subject to fresh account-level entitlement and quota verification:

- **Workers + Static Assets:** serve the web console and API entrypoint. This is request-driven infrastructure, not an always-running Linux host.
- **Queues:** accept bounded background jobs and decouple browser requests from execution. Consumers must be idempotent because delivery is at-least-once; configure retry and dead-letter handling. Keep each consumer invocation within the current platform wall-time limit.
- **Workflows:** use for multi-step jobs that must persist progress, retry individual steps, wait, and resume. A workflow step can have unlimited wall time, but CPU and other runtime limits still apply.
- **D1:** store job metadata, state transitions, ownership, and audit references. Treat its plan limits as a separate database quota, not as the workspace disk.
- **R2:** store persistent project files, artifacts, and backups. Model it as `capacityMode: "unbounded"` rather than inventing a fixed bucket capacity. Enforce its included GB-month and operation allowances through a separate provider quota snapshot.
- **Cloudflare Sandbox SDK / Containers:** use only for Linux shell, filesystem, and container workloads after account-level entitlement, current limits, and storage bindings have been verified. It remains disabled in the current policy until that check passes.

Current published Free-plan reference values are not account telemetry. The provider adapter must read the user's actual plan and usage before enabling a route. In particular, R2's included GB-month allowance is a billing metric, not a hard physical bucket size. D1's database storage is a separate quota. Never combine these units into one generic storage number.

## Runtime duration is not uptime

A website can be served continuously while individual execution environments start on demand. Queue consumers have a bounded invocation duration; multi-step jobs should use Workflows or an always-on external runner when their lifecycle exceeds that bound. A browser tab, open HTTP request, or `waitUntil()` must never be the only mechanism keeping important work alive.

## Current implementation boundary

This change introduces a fail-closed dispatcher and contracts only. It does not register a production executor, provision a queue, create storage volumes, or claim 24/7 availability. Browser Local remains a browser execution environment and is not a persistent server runtime.
