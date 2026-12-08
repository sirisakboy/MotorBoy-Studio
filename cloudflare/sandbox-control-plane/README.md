# MotorBoy Sandbox Control Plane

This Worker stores the global sandbox lease, verified quota snapshot, usage reservations, committed usage, and replay-protection nonces in one SQLite-backed Durable Object.

## Safety defaults

- No arbitrary shell or command execution API is exposed.
- All routes require HMAC authentication; quota snapshot updates require a separate admin secret.
- Requests are timestamp-bound and nonce-protected against replay.
- One global lease is allowed. Lease TTL is capped at 45 minutes.
- Quota snapshots must be verified, fresh (35 days maximum), sourced from HTTPS, and include the provider billing period and all resource limits.
- Each resource is capped independently at 90%; 10% remains reserved.
- Usage is reserved before Sandbox creation and committed idempotently afterward.
- Unknown or invalid quota state fails closed.

## Deployment is intentionally deferred

1. Confirm the Cloudflare account and plan are eligible for SQLite-backed Durable Objects.
2. Review the Wrangler configuration and create the SQLite-backed namespace using the declared migration.
3. Set MB_SANDBOX_CONTROL_SECRET and MB_SANDBOX_ADMIN_SECRET through the platform secret manager. Use independent high-entropy values.
4. Deploy the Worker and configure the Vercel server-side client with its base URL and control secret.
5. Populate the quota snapshot only from the live Vercel account dashboard and official plan limits.
6. Keep the Vercel Sandbox adapter disabled until authentication, quota, plan eligibility, billing limits, and end-to-end tests have passed.

No Cloudflare resource is created and no Sandbox VM is started by repository tests.
