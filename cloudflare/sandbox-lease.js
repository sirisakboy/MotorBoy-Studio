import { DurableObject } from "cloudflare:workers";

const MAX_TTL_SECONDS = 2700;

export class SandboxLease extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS sandbox_leases (" +
        "resource TEXT PRIMARY KEY, " +
        "lease_id TEXT NOT NULL UNIQUE, " +
        "expires_at INTEGER NOT NULL, " +
        "updated_at INTEGER NOT NULL)"
      );
    });
  }

  async acquireLease({ leaseId, resource, ttlSeconds }) {
    if (typeof leaseId !== "string" || !leaseId ||
        typeof resource !== "string" || !resource ||
        !Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_TTL_SECONDS) {
      throw new TypeError("invalid lease request");
    }

    const now = Date.now();
    const expiresAt = now + ttlSeconds * 1000;
    const rows = this.ctx.storage.sql.exec(
      "INSERT INTO sandbox_leases (resource, lease_id, expires_at, updated_at) " +
      "VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(resource) DO UPDATE SET " +
      "lease_id = excluded.lease_id, expires_at = excluded.expires_at, updated_at = excluded.updated_at " +
      "WHERE sandbox_leases.expires_at <= ? RETURNING lease_id",
      resource, leaseId, expiresAt, now, now
    ).toArray();

    return rows.length === 1 && rows[0].lease_id === leaseId;
  }

  async releaseLease({ leaseId }) {
    if (typeof leaseId !== "string" || !leaseId) {
      throw new TypeError("leaseId is required");
    }
    const rows = this.ctx.storage.sql.exec(
      "DELETE FROM sandbox_leases WHERE lease_id = ? RETURNING lease_id",
      leaseId
    ).toArray();
    return rows.length === 1;
  }
}