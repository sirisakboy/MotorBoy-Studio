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

## Current implementation boundary

This change introduces a fail-closed dispatcher and contracts only. It does not register a production executor, provision a queue, create storage volumes, or claim 24/7 availability. Browser Local remains a browser execution environment and is not a persistent server runtime.
