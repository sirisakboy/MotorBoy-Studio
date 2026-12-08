# Dual Sandbox Architecture

## Runtime separation

- `browser-local` is the existing default sandbox. Browser tools remain local and do not gain host-shell access.
- `vercel-linux` is a separate, optional Linux microVM adapter for jobs explicitly marked `requiresLinux: true`.
- Linux-required jobs are rejected when the Vercel adapter is disabled or quota evidence is missing/stale. They are never silently downgraded to a browser runtime.
- The Vercel adapter remains disabled until account entitlement, current free-plan quotas, billing safeguards, and provider integration are verified.

## Quota policy

- Operational ceiling: 90% of each provider-reported monthly quota.
- Reserved headroom: 10%; it is never available to jobs.
- Quotas are tracked independently by resource; no resource can borrow another resource's unused allowance.
- Unknown, invalid, or stale quota snapshots fail closed.
- Monthly review target: every 30 days. Snapshots older than 35 days are stale and block new Linux jobs.
- No paid overage, automatic plan upgrade, or billing fallback.
- One concurrent Linux sandbox, 10-minute job timeout, one retry maximum, stop when idle.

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
- Use repository-scoped workspaces, network allowlists, bounded job duration, and audit logs.
- USB, serial, TTL, K-Line, FTDI, CH340, and other physical hardware remain local-agent capabilities; cloud Linux does not provide access to a user's USB device.
- The browser sandbox remains the fallback only for tools that are actually compatible with browser execution. Linux-required work must stop if its Linux runtime is unavailable.
