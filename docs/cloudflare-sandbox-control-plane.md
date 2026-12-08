# Cloudflare Sandbox Control Plane

## Scope

This layer supplies durable storage and a distributed lease client to the existing Vercel Sandbox adapter. It does not create Vercel sandboxes, enable Linux jobs, or provision Cloudflare resources.

## Bindings

The eventual Cloudflare Worker must provide:

- \`SANDBOX_DB\`: D1 binding containing the schema in \`migrations/0001_sandbox_control_plane.sql\`.
- \`SANDBOX_LEASES\`: Durable Object namespace exposing RPC methods \`acquireLease({ leaseId, resource, ttlSeconds })\` and \`releaseLease({ leaseId })\`.

Use a dedicated D1 database and a dedicated SQLite-backed Durable Object namespace. Do not reuse the existing trading-engine Durable Object or unrelated application databases.

## D1 store

\`core/sandbox/cloudflare-store.js\` implements:

- verified quota snapshot persistence and retrieval;
- idempotent usage records keyed by a caller-provided idempotency key;
- monthly usage aggregation for CPU, memory, creations, transfer, reads, and writes;
- lifetime aggregation for snapshot and drive storage.

The usage writer conservatively records the larger of estimated and measured values for each resource. Duplicate idempotency keys do not add a second usage record.

Quota snapshots are accepted only when fully verified, sourced from HTTPS, timestamped, and populated with all eight quota dimensions. Missing quota evidence remains unverified and must continue to fail closed.

## Distributed lease

The lease client uses deterministic Durable Object routing and delegates atomic lease ownership to the namespace's object implementation. The object must persist the lease in SQLite, reject a second active lease, permit replacement only after expiry, and release only when the supplied lease ID matches the current owner.

The 45-minute TTL remains longer than the maximum ten-minute job duration to protect against worker termination and delayed cleanup.

## Deployment gate

This code is provider-binding-ready but is not deployed. Before activation:

1. Provision the dedicated D1 database and Durable Object namespace in the selected Cloudflare account.
2. Implement and test the Durable Object RPC class using SQLite transactions.
3. Bind both resources to a private Worker endpoint.
4. Add authentication and strict job authorization before exposing any endpoint.
5. Run integration tests against Cloudflare's Workers runtime.
6. Keep Vercel Sandbox disabled until its separate entitlement and quota gates are approved.

No API endpoint may accept arbitrary shell commands. The only executable jobs remain the fixed diagnostic allowlist in \`core/sandbox/vercel-adapter.js\`.
