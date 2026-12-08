# Dual Sandbox Architecture

## Runtime separation

- `browser-local` is the existing default sandbox. Browser tools remain local and do not gain host-shell access.
- `vercel-linux` is a separate, optional Linux microVM adapter for jobs explicitly marked `requiresLinux: true`.
- Linux-required jobs are rejected when the Vercel adapter is disabled or quota evidence is missing/stale. They are never silently downgraded to a browser runtime.
- The Vercel adapter remains disabled until account entitlement, current free-plan quotas, billing safeguards, durable usage storage, and provider integration are verified.

## Quota policy

- Operational ceiling: 90% of each provider-reported quota, including separate monthly and lifetime dimensions.
- Reserved headroom: 10%; it is never available to jobs.
- Quotas are tracked independently by resource; no resource can borrow another resource's unused allowance. Monthly counters reset only at the provider billing-cycle boundary; lifetime storage counters do not reset monthly.
- Unknown, invalid, or stale quota snapshots fail closed.
- Review target: every 30 days. Use the exact usage window shown in the Vercel dashboard (Hobby Sandbox usage may reset 30 days after first use); snapshots older than 35 days are stale and block new Linux jobs.
- Hobby usage beyond included quotas is paused by Vercel until its reset window; MotorBoy independently stops at 90%. No paid overage, automatic plan upgrade, or billing fallback is permitted.
- Vercel Hobby is restricted to personal or non-commercial use. If this system is used for commercial/shop operations, do not activate the Hobby Sandbox adapter; plan eligibility must be confirmed first.
- One concurrent Linux sandbox, 10-minute job timeout, no automatic retries, stop when idle.
- The adapter reserves conservatively for the full 10-minute maximum: 600 active CPU seconds, 1/3 GB-hour of 2 GB provisioned memory, one creation, and 0.01 GB transfer.

### Current published Hobby quota dimensions (verify against the account before activation)

| Resource | Provider allowance | Period | MotorBoy ceiling |
|---|---:|---|---:|
| Active CPU | 5 hours | Monthly | 4.5 hours |
| Provisioned Memory | 420 GB-hours | Monthly | 378 GB-hours |
| Sandbox Creations | 5,000 | Monthly | 4,500 |
| Sandbox Data Transfer | 20 GB | Monthly | 18 GB |
| Snapshot Storage | 15 GB | Lifetime | 13.5 GB |
| Drive Storage | 15 GB | Lifetime | 13.5 GB |
| Drive Reads | 30 GB | Monthly | 27 GB |
| Drive Writes | 30 GB | Monthly | 27 GB |

Hobby also documents a 45-minute maximum session, 10 concurrent sandboxes, 4-vCPU/8-GB resource ceiling, and 1,000 control-plane requests per minute. MotorBoy's internal caps remain one concurrent sandbox, one vCPU, and ten minutes per job. The quota guard tracks the monthly/lifetime dimensions; concurrency and runtime are enforced as separate hard limits.

## Adapter contract

`core/sandbox/vercel-adapter.js` is a provider-injected adapter. It does not create a VM unless explicitly enabled and supplied with all required dependencies:
- SDK-backed `createSandbox`
- verified quota snapshot reader
- durable monthly usage reader and writer
- distributed lease acquisition and release
- explicit enablement flag

Only fixed diagnostic jobs are currently allowlisted: Node, Python, Git, and npm version checks. No arbitrary command string or shell input is accepted. The adapter uses one vCPU, a 10-minute timeout, `networkPolicy: "deny-all"`, and `persistent: false`.

The distributed lease must be backed by a durable atomic store, not process memory. Its TTL is 45 minutes. If VM shutdown or usage accounting fails, the adapter intentionally retains the lease until expiry to avoid starting a second VM while the first may still be active. A quota-rejected job releases its lease without recording consumption.

The current implementation is an isolated, mock-testable adapter contract. It is not yet wired to a public API endpoint, UI terminal, real Vercel account, or live SDK factory. Do not mark Linux execution as available until those integrations and authentication controls are implemented and verified.

## Provider quota snapshot contract

A verified snapshot must include:
- `status: "verified"`
- `verifiedAt`: ISO-8601 timestamp
- `limits`: provider-confirmed values for `activeCpuSeconds`, `memoryGbHours`, `creations`, `dataTransferGb`, `snapshotStorageGb`, `driveStorageGb`, `driveReadsGb`, and `driveWritesGb`
- `sourceUrl`, `periodStart`, and `periodEnd` for auditability; the guard rejects snapshots without valid HTTPS source and period metadata

Do not copy historical or estimated plan values into production configuration. Populate the snapshot only after checking the current account dashboard and official Vercel limits/pricing documentation. If Vercel changes the quota model, update the resource mapping and tests before enabling the adapter.

## Monthly review procedure

1. Check current account entitlements and actual usage in Vercel.
2. Cross-check the official pricing and limits documentation.
3. Record the source URL, timestamp, billing period, and raw provider limits.
4. Recalculate 90% caps and confirm the 10% reserve.
5. Run quota-policy tests and review any renamed/removed quota dimensions.
6. Keep the adapter disabled if any quota cannot be verified.

## Security boundaries

- A Vercel Sandbox is an isolated VM, not the production host.
- Never pass production secrets or unrestricted deployment credentials into jobs.
- Use repository-scoped workspaces, network allowlists only when a job requires them, bounded job duration, and audit logs.
- USB, serial, TTL, K-Line, FTDI, CH340, and other physical hardware remain local-agent capabilities; cloud Linux does not provide access to a user's USB device.
- The browser sandbox remains the fallback only for tools that are actually compatible with browser execution. Linux-required work must stop if its Linux runtime is unavailable.

## Phase 3: durable control plane

The first durable-control-plane implementation lives in `cloudflare/sandbox-control-plane/` and uses one SQLite-backed Cloudflare Durable Object as the serialization point for the global lease and quota ledger.

- The Worker accepts only signed server-to-server requests. HMAC-SHA256 signatures cover timestamp, one-time nonce, HTTP method, path, and SHA-256 body digest.
- Control requests and quota-administration requests use separate secrets. Secrets are configured through the platform secret manager and are never committed.
- Nonces are persisted for five minutes to reject replayed requests.
- The Durable Object stores the global lease, verified quota snapshot, pending reservations, committed usage, and replay nonces in durable storage. Read-modify-write operations run in a storage transaction.
- A usage reservation requires the active lease and checks every quota dimension against the 90% ceiling before VM creation. Reservations are idempotent by reservation ID.
- Committed usage is recorded as the greater of the conservative reservation and any observed actual usage. If actual usage is higher than reserved, the ledger marks an overrun; it does not hide or discard the higher value.
- Reservations inherit the 45-minute lease expiry. If the caller disappears before final accounting, the next control-plane transaction reconciles the expired reservation as fully consumed and clears the expired lease; it never silently frees reserved quota.
- The Vercel adapter now reserves usage before calling the Sandbox factory and commits it after the VM stop attempt. If reservation outcome, VM shutdown, or accounting is uncertain, the lease is retained until its 45-minute TTL.
- The Worker exposes only lease, quota, and usage-ledger operations. It does not expose shell, command, file, or arbitrary execution routes.

Deployment remains deliberately disabled. The Worker has not been deployed, secrets have not been created, no Durable Object namespace has been provisioned, and no Sandbox VM has been started. The remaining Phase 3 work is end-to-end validation of the client/Worker contract, deployment configuration review, authentication integration, and operational recovery tests.
