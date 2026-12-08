"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandboxControlPlaneClient } = require("../core/sandbox/control-plane-client.js");

class MemoryStorage {
  constructor() { this.values = new Map(); this.tail = Promise.resolve(); }
  async transaction(callback) {
    const previous = this.tail;
    let release;
    this.tail = new Promise(resolve => { release = resolve; });
    await previous;
    try { return await callback(); } finally { release(); }
  }
  async get(key) {
    const value = this.values.get(key);
    return value === undefined ? undefined : structuredClone(value);
  }
  async put(key,value) { this.values.set(key,structuredClone(value)); }
}

function makeSnapshot(overrides = {}) {
  const start = new Date(Date.now() - 86400000).toISOString();
  const end = new Date(Date.now() + 30 * 86400000).toISOString();
  return {
    status: "verified",
    verifiedAt: new Date().toISOString(),
    sourceUrl: "https://vercel.com/docs/sandbox/pricing",
    periodStart: start,
    periodEnd: end,
    limits: {
      activeCpuSeconds: 10,
      memoryGbHours: 10,
      creations: 10,
      dataTransferGb: 10,
      snapshotStorageGb: 10,
      driveStorageGb: 10,
      driveReadsGb: 10,
      driveWritesGb: 10
    },
    ...overrides
  };
}

async function setup() {
  const { SandboxControlPlane } = await import("../cloudflare/sandbox-control-plane/src/index.mjs");
  const durable = new SandboxControlPlane({ storage: new MemoryStorage() }, {});
  const env = {
    MB_SANDBOX_CONTROL_SECRET: "c".repeat(48),
    MB_SANDBOX_ADMIN_SECRET: "a".repeat(48),
    SANDBOX_CONTROL: {
      idFromName: () => "global",
      get: () => ({ fetch: (input, init) => durable.fetch(input instanceof Request ? input : new Request(input, init)) })
    }
  };
  let nonce = 0;
  const client = createSandboxControlPlaneClient({
    baseUrl: "https://control.example.test",
    controlSecret: env.MB_SANDBOX_CONTROL_SECRET,
    adminSecret: env.MB_SANDBOX_ADMIN_SECRET,
    makeNonce: () => "nonce-" + String(++nonce).padStart(20,"0"),
    fetchImpl: (url,init) => fetchWorker(url,init,env)
  });
  return { client, env, durable };
}

async function fetchWorker(url,init,env) {
  const worker = await import("../cloudflare/sandbox-control-plane/src/index.mjs");
  return worker.default.fetch(new Request(url,init),env);
}

test("signed control-plane client stores snapshot and reserves usage under an active lease", async () => {
  const { client } = await setup();
  const snapshot = makeSnapshot();
  const saved = await client.updateQuotaSnapshot(snapshot);
  assert.equal(saved.ok,true);

  const acquired = await client.acquireLease({ leaseId:"lease-0123456789abcdef", ttlSeconds:60 });
  assert.equal(acquired.ok,true);
  const leaseId = acquired.lease.leaseId;

  const reservation = await client.reserveUsage({
    reservationId:"reserve-0123456789",
    jobId:"node-version",
    leaseId,
    requested:{ activeCpuSeconds:8.9, creations:1 }
  });
  assert.equal(reservation.ok,true);

  const duplicate = await client.reserveUsage({
    reservationId:"reserve-0123456789",
    jobId:"node-version",
    leaseId,
    requested:{ activeCpuSeconds:8.9, creations:1 }
  });
  assert.equal(duplicate.idempotent,true);

  await assert.rejects(
    client.reserveUsage({
      reservationId:"reserve-9876543210",
      jobId:"python-version",
      leaseId,
      requested:{ activeCpuSeconds:0.2 }
    }),
    error => error.code === "quota_limit_would_be_exceeded"
  );

  const committed = await client.commitUsage({ reservationId:"reserve-0123456789" });
  assert.equal(committed.ok,true);
  const quota = await client.readQuota();
  assert.equal(quota.usage["monthly:"+snapshot.periodStart+":"+snapshot.periodEnd].activeCpuSeconds,8.9);
});

test("control plane requires the matching global lease and rejects a second concurrent lease", async () => {
  const { client } = await setup();
  const first = await client.acquireLease({ leaseId:"lease-first-0123456789", ttlSeconds:60 });
  assert.equal(first.ok,true);

  await assert.rejects(
    client.acquireLease({ leaseId:"lease-second-0123456789", ttlSeconds:60 }),
    error => error.code === "sandbox_busy"
  );

  await assert.rejects(
    client.reserveUsage({
      reservationId:"reserve-no-lease-0123",
      jobId:"node-version",
      leaseId:"wrong-lease-0123456789",
      requested:{ creations:1 }
    }),
    error => error.code === "active_lease_required"
  );

  const released = await client.releaseLease(first.lease.leaseId);
  assert.equal(released.ok,true);
});

test("control plane rejects a quota snapshot with missing resource dimensions", async () => {
  const { client } = await setup();
  const snapshot = makeSnapshot();
  delete snapshot.limits.driveWritesGb;
  await assert.rejects(
    client.updateQuotaSnapshot(snapshot),
    error => error.code === "quota_limit_missing_or_invalid"
  );
});

test("control plane rejects replayed signed nonces", async () => {
  const { client, env } = await setup();
  await client.readQuota();
  const worker = await import("../cloudflare/sandbox-control-plane/src/index.mjs");
  const { createHash, createHmac } = require("node:crypto");
  const timestamp = String(Date.now());
  const nonce = "nonce-replay-0123456789";
  const path = "/v1/quota";
  const bodyHash = createHash("sha256").update("").digest("hex");
  const canonical = [timestamp,nonce,"GET",path,bodyHash].join("\n");
  const signature = createHmac("sha256",env.MB_SANDBOX_CONTROL_SECRET).update(canonical).digest("hex");
  const request = () => new Request("https://control.example.test"+path,{
    method:"GET",
    headers:{
      "x-mb-timestamp":timestamp,
      "x-mb-nonce":nonce,
      "x-mb-signature":signature
    }
  });
  assert.equal((await worker.default.fetch(request(),env)).status,200);
  assert.equal((await worker.default.fetch(request(),env)).status,409);
});
