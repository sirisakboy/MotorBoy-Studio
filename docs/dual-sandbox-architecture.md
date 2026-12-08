# Dual Sandbox Architecture

## Runtime separation

- `browser-local` is the existing default sandbox. Browser tools remain local and do not gain host-shell access.
- `vercel-linux` is a separate, optional Linux microVM adapter for jobs explicitly marked `requiresLinux: true`.
- Linux-required jobs are rejected when the Vercel adapter is disabled or quota evidence is missing/stale. They are never silently downgraded to a browser runtime.
- The Vercel adapter remains disabled until account entitlement, current free-plan quotas, billing safeguards, durable usage storage, and provider integration are verified.

## Quota policy

- Operational ceiling: 90% of each provider-reported monthly quota.
- Reserved headroom: 10%; it is never available to jobs.
- Quotas are tracked independently by resource; no resource can borrow another resource's unused allowance.
- Unknown, invalid, or stale quota snapshots fail closed.
- Monthly review target: every 30 days. Snapshots older than 35 days are stale and block new Linux jobs.
- No paid overage, automatic plan upgrade, or billing fallback.
- One concurrent Linux sandbox, 10-minute job timeout, no automatic retries, stop when idle.
- The adapter reserves conservatively for the full 10-minute maximum: 600 active CPU seconds, 1/3 GB-hour of 2 GB provisioned memory, one creation, and 0.01 GB transfer.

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
- `limits`: provider-confirmed values for `activeCpuSeconds`, `memoryGbHours`, `creations`, `dataTransferGb`, and `snapshotStorageGb`
- `sourceUrl` and billing period metadata for auditability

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
