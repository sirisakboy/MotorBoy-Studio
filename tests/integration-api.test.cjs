"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  readApiKeysConfig,
  authenticateIntegrationRequest,
  secretMatches,
  OWNER_SCOPES
} = require("../core/integrations/auth");
const { parseAllowedOrigins } = require("../core/integrations/cors");
const { readStoreConfig, createIntegrationStore } = require("../core/integrations/store");
const { createIntegrationApiHandler, sanitizeRecord, safeHttpsUrl } = require("../core/integrations/api");
const { MotorBoyApiClient, MotorBoyApiError } = require("../assets/motorboy-api-client.js");

const API_TOKEN = `mb_test-key.${crypto.randomBytes(32).toString("base64url")}`;
const API_SECRET = API_TOKEN.split(".")[1];
const API_ENV = {
  MOTORBOY_API_KEYS_JSON: JSON.stringify([{
    id: "test-key",
    projectId: "shop-test",
    secretHash: crypto.createHash("sha256").update(API_SECRET).digest("hex"),
    scopes: ["inventory:read", "inventory:write"],
    rateLimitPerMinute: 15
  }]),
  SUPABASE_URL: "https://motorboy-test.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "integration-test-service-role-key",
  MOTORBOY_API_CORS_ORIGINS: "https://portal.example.test"
};

function ownerAuth(scopes = OWNER_SCOPES, projectId = "motorboy-owner") {
  return {
    type: "firebase-owner",
    keyId: null,
    projectId,
    principalId: "firebase:owner-test",
    fingerprint: "owner-fingerprint-test",
    ownerUid: "owner_uid_123",
    scopes: [...scopes],
    rateLimitPerMinute: 60
  };
}

function responseRecorder() {
  const headers = new Map();
  return {
    headersSent: false,
    statusCode: 200,
    body: "",
    setHeader(name, value) { headers.set(String(name).toLowerCase(), String(value)); },
    getHeader(name) { return headers.get(String(name).toLowerCase()); },
    end(value = "") { this.body = value; this.headersSent = true; },
    headers
  };
}

function makeStore(seed = []) {
  const rows = new Map();
  const audits = [];
  const calls = { lists: [], writes: [], reads: [] };
  const keyFor = (projectId, resource, id) => `${projectId}:${resource}:${id}`;
  for (const row of seed) rows.set(keyFor(row.project_id, row.resource, row.record_id), structuredClone(row));

  return {
    rows,
    audits,
    calls,
    status: { configured: true, missing: [] },
    async consumeRateLimit(_key, limit) {
      return { ok: true, allowed: true, limit, remaining: limit - 1, retryAfter: 60, resetAt: new Date(Date.now() + 60_000).toISOString() };
    },
    async writeAudit(event) { audits.push(structuredClone(event)); return { ok: true }; },
    async getResource(projectId, resource, id) {
      calls.reads.push({ projectId, resource, id });
      return { ok: true, row: rows.get(keyFor(projectId, resource, id)) || null };
    },
    async listResources(projectId, resource, options = {}) {
      calls.lists.push({ projectId, resource, ...options });
      let values = [...rows.values()].filter((row) => row.project_id === projectId && row.resource === resource);
      if (options.excludeRecordType) values = values.filter((row) => row.data.recordType !== options.excludeRecordType);
      if (options.recordType) values = values.filter((row) => row.data.recordType === options.recordType);
      if (options.status) values = values.filter((row) => row.data.status === options.status);
      if (options.state) values = values.filter((row) => row.data.state === options.state);
      values.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) || a.record_id.localeCompare(b.record_id));
      const offset = options.offset || 0;
      return { ok: true, rows: values.slice(offset, offset + (options.limit || 50)) };
    },
    async writeResource(input) {
      calls.writes.push(input);
      const key = keyFor(input.projectId, input.resource, input.recordId);
      const current = rows.get(key);
      if (input.mode === "create" && current) {
        audits.push({ ...input.audit, outcome: "conflict", status: 409 });
        return { ok: true, result: { outcome: "conflict", currentRevision: current.revision } };
      }
      if ((input.mode === "update" || input.mode === "delete") && !current) {
        audits.push({ ...input.audit, outcome: "denied", status: 404 });
        return { ok: true, result: { outcome: "denied" } };
      }
      if ((input.mode === "update" || input.mode === "delete") && current.revision !== input.expectedRevision) {
        audits.push({ ...input.audit, outcome: "conflict", status: 409 });
        return { ok: true, result: { outcome: "conflict", currentRevision: current.revision } };
      }
      audits.push({ ...input.audit, outcome: "success" });
      if (input.mode === "delete") {
        rows.delete(key);
        return { ok: true, result: { outcome: "success" } };
      }
      const now = new Date().toISOString();
      const record = {
        project_id: input.projectId,
        owner_uid: input.ownerUid || current?.owner_uid || null,
        resource: input.resource,
        record_id: input.recordId,
        data: structuredClone(input.data),
        revision: current ? current.revision + 1 : 1,
        created_at: current?.created_at || now,
        updated_at: now
      };
      rows.set(key, record);
      return {
        ok: true,
        result: {
          outcome: "success",
          record: {
            id: record.record_id,
            data: record.data,
            createdAt: record.created_at,
            updatedAt: record.updated_at,
            revision: record.revision
          }
        }
      };
    }
  };
}

function makeHandler({
  auth = ownerAuth(),
  store = makeStore(),
  storage,
  env = API_ENV,
  authenticator
} = {}) {
  const fakeStorage = storage || {
    status: { configured: false },
    async createUploadPolicy() { return { ok: false, reason: "not_configured" }; },
    async getObjectMetadata() { return { ok: false, reason: "not_configured" }; },
    async signDownload() { return { ok: false, reason: "not_configured" }; },
    async deleteObject() { return { ok: false, reason: "not_configured" }; }
  };
  const logs = { error: [], warn: [] };
  const handler = createIntegrationApiHandler({
    env,
    store,
    storage: fakeStorage,
    authenticator: authenticator || (async () => ({ ok: true, auth })),
    logger: { error: (...args) => logs.error.push(args), warn: (...args) => logs.warn.push(args) }
  });
  return { handler, store, storage: fakeStorage, logs };
}

async function call(handler, {
  method = "GET",
  path = "/api/v1/health",
  body,
  origin = "https://portal.example.test",
  host = "api.example.test",
  protocol = "https",
  contentType = body === undefined ? "" : "application/json",
  headers = {}
} = {}) {
  const req = {
    method,
    url: path,
    originalUrl: path,
    protocol,
    headers: {
      host,
      "x-forwarded-proto": protocol,
      ...(origin ? { origin } : {}),
      ...(contentType ? { "content-type": contentType } : {}),
      ...(body === undefined ? {} : { "content-length": String(Buffer.byteLength(JSON.stringify(body))) }),
      ...headers
    },
    ...(body === undefined ? {} : { body })
  };
  const res = responseRecorder();
  await handler(req, res);
  return { req, res, status: res.statusCode, headers: res.headers, payload: res.body ? JSON.parse(res.body) : null };
}

function seedRow(projectId, resource, id, data, revision = 1) {
  const now = new Date().toISOString();
  return {
    project_id: projectId,
    owner_uid: null,
    resource,
    record_id: id,
    data,
    revision,
    created_at: now,
    updated_at: now
  };
}

test("API key config stores only hashes, validates scopes, and authenticates in constant time", async () => {
  assert.equal(secretMatches(API_SECRET, API_ENV.MOTORBOY_API_KEYS_JSON ? JSON.parse(API_ENV.MOTORBOY_API_KEYS_JSON)[0].secretHash : ""), true);
  assert.equal(secretMatches(`${API_SECRET}x`, JSON.parse(API_ENV.MOTORBOY_API_KEYS_JSON)[0].secretHash), false);
  assert.equal(readApiKeysConfig({}).configured, false);
  assert.equal(readApiKeysConfig({ MOTORBOY_API_KEYS_JSON: "not-json" }).ok, false);
  assert.equal(readApiKeysConfig({ MOTORBOY_API_KEYS_JSON: JSON.stringify([{ ...JSON.parse(API_ENV.MOTORBOY_API_KEYS_JSON)[0], scopes: ["ecu:write"] }]) }).ok, false);
  const authenticated = await authenticateIntegrationRequest({ headers: { authorization: `Bearer ${API_TOKEN}` } }, { env: API_ENV });
  assert.equal(authenticated.ok, true);
  assert.equal(authenticated.auth.projectId, "shop-test");
  assert.deepEqual(authenticated.auth.scopes, ["inventory:read", "inventory:write"]);
  assert.equal((await authenticateIntegrationRequest({ headers: { authorization: `Bearer ${API_TOKEN}x` } }, { env: API_ENV })).status, 401);
});

test("API key configuration fails closed when keys are absent or malformed", async () => {
  assert.equal((await authenticateIntegrationRequest({ headers: { authorization: `Bearer ${API_TOKEN}` } }, { env: {} })).status, 503);
  assert.equal((await authenticateIntegrationRequest({ headers: { authorization: "Bearer random" } }, { env: API_ENV })).status, 401);
  assert.equal(readStoreConfig({}).configured, false);
  assert.equal(readStoreConfig({ SUPABASE_URL: "http://not-https", SUPABASE_SERVICE_ROLE_KEY: "secret" }).configured, false);
  assert.equal(readStoreConfig(API_ENV).configured, true);
});

test("Firebase ID token auth is verified, owner-only, and never includes hardware scopes", async () => {
  const result = await authenticateIntegrationRequest({ headers: { authorization: "Bearer header.payload.signature" } }, {
    env: {},
    firebaseVerifier: async () => ({ ok: true, uid: "owner_uid_123", email: "owner@example.test" })
  });
  assert.equal(result.ok, true);
  assert.equal(result.auth.type, "firebase-owner");
  assert.ok(result.auth.scopes.includes("files:read"));
  assert.ok(!result.auth.scopes.some((scope) => /ecu|rom|dtc|kline/i.test(scope)));
  const denied = await authenticateIntegrationRequest({ headers: { authorization: "Bearer header.payload.signature" } }, {
    env: {},
    firebaseVerifier: async () => ({ ok: false, status: 403, reason: "integration_owner_only" })
  });
  assert.equal(denied.status, 403);
});

test("CORS accepts only explicit canonical HTTPS origins and allows explicit localhost development", () => {
  assert.equal(parseAllowedOrigins("https://a.example,https://b.example").origins.size, 2);
  assert.equal(parseAllowedOrigins("*").ok, false);
  assert.equal(parseAllowedOrigins("https://*.example.test").ok, false);
  assert.equal(parseAllowedOrigins("https://a.example/path").ok, false);
  assert.equal(parseAllowedOrigins("http://portal.example.test").ok, false);
  assert.equal(parseAllowedOrigins("http://localhost:3000").ok, true);
});

test("health and OpenAPI are public but disclose no secrets; bad cross-origin requests are denied", async () => {
  const { handler } = makeHandler();
  const health = await call(handler, { path: "/api/v1/health", origin: "https://portal.example.test" });
  assert.equal(health.status, 200);
  assert.equal(health.payload.apiConfigured, true);
  assert.equal(JSON.stringify(health.payload).includes(API_SECRET), false);
  const spec = await call(handler, { path: "/api/v1/openapi.json", origin: "" });
  assert.equal(spec.status, 200);
  assert.equal(spec.payload.openapi, "3.1.0");
  const blocked = await call(handler, { path: "/api/v1/resources/commerceItems", origin: "https://evil.example" });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.payload.error.code, "integration_origin_not_allowed");
  assert.equal(blocked.headers.get("access-control-allow-origin"), undefined);
});

test("CORS preflight is explicit and does not accept arbitrary origins", async () => {
  const { handler } = makeHandler();
  const allowed = await call(handler, { method: "OPTIONS", path: "/api/v1/resources/commerceItems", headers: { "access-control-request-method": "POST" } });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://portal.example.test");
  assert.match(allowed.headers.get("access-control-allow-methods"), /POST/);
  const denied = await call(handler, { method: "OPTIONS", path: "/api/v1/files", origin: "https://evil.example" });
  assert.equal(denied.status, 403);
});

test("same-origin browser requests work without a CORS allowlist", async () => {
  const { handler } = makeHandler({ env: {} });
  const result = await call(handler, { path: "/api/v1/health", origin: "https://studio.example.test", host: "studio.example.test", protocol: "https" });
  assert.equal(result.status, 200);
});

test("authentication is required on data routes; unauthorized scope cannot mutate", async () => {
  const store = makeStore();
  const handler = createIntegrationApiHandler({
    env: API_ENV,
    store,
    storage: { status: { configured: false } },
    authenticator: async () => ({ ok: false, status: 401, reason: "integration_auth_required" }),
    logger: { warn() {}, error() {} }
  });
  const noAuth = await call(handler, { method: "GET", path: "/api/v1/catalog", origin: "" });
  assert.equal(noAuth.status, 401);

  const limited = makeHandler({ auth: ownerAuth(["inventory:read"]), store });
  const denied = await call(limited.handler, {
    method: "POST",
    path: "/api/v1/resources/commerceItems",
    body: { record: { partName: "Brake pad", supplier: "Vendor", costPrice: 10, sellPrice: 20 } }
  });
  assert.equal(denied.status, 403);
  assert.equal(store.calls.writes.length, 0);
});

test("tenant reads are isolated by project ID and lists paginate in bounded pages", async () => {
  const store = makeStore([
    seedRow("shop-a", "commerceItems", "part_a", { partName: "A", supplier: "S", costPrice: 1, sellPrice: 2 }),
    seedRow("shop-b", "commerceItems", "part_b", { partName: "B", supplier: "S", costPrice: 1, sellPrice: 2 })
  ]);
  const { handler } = makeHandler({ auth: ownerAuth(["inventory:read"], "shop-a"), store });
  const visible = await call(handler, { path: "/api/v1/resources/commerceItems?limit=1" });
  assert.equal(visible.status, 200);
  assert.equal(visible.payload.records.length, 1);
  assert.equal(visible.payload.records[0].id, "part_a");
  const notFound = await call(handler, { path: "/api/v1/resources/commerceItems/part_b" });
  assert.equal(notFound.status, 404);
  assert.equal(store.calls.reads.at(-1).projectId, "shop-a");
  assert.equal(store.calls.lists.at(-1).limit, 2);
});

test("customer-memory records require the additional customer scope", async () => {
  const row = seedRow("motorboy-owner", "shopKnowledge", "customer_1", { title: "Customer", recordType: "memory", content: "private" });
  const store = makeStore([row]);
  const { handler } = makeHandler({ auth: ownerAuth(["shop:read"]), store });
  const single = await call(handler, { path: "/api/v1/resources/shopKnowledge/customer_1" });
  assert.equal(single.status, 403);
  const page = await call(handler, { path: "/api/v1/resources/shopKnowledge" });
  assert.equal(page.status, 200);
  assert.equal(page.payload.records.length, 0);
  assert.equal(store.calls.lists.at(-1).excludeRecordType, "memory");
});

test("writes are validated, server-stamped, tenant-scoped, and audited without record contents", async () => {
  const store = makeStore();
  const { handler } = makeHandler({ auth: ownerAuth(["inventory:write", "inventory:read"], "shop-a"), store });
  const created = await call(handler, {
    method: "POST",
    path: "/api/v1/resources/commerceItems",
    body: { id: "pad_1", record: { partName: "Wave brake pad", supplier: "Supplier", costPrice: 120, sellPrice: 190, stockQty: 4, notes: "supplier private note" } }
  });
  assert.equal(created.status, 201);
  assert.equal(created.payload.record.id, "pad_1");
  assert.equal(created.payload.record.revision, 1);
  assert.equal(store.rows.get("shop-a:commerceItems:pad_1").owner_uid, "owner_uid_123");
  assert.equal(store.audits.length, 1);
  assert.equal(JSON.stringify(store.audits[0]).includes("supplier private note"), false);
  const deniedInjection = await call(handler, {
    method: "POST",
    path: "/api/v1/resources/commerceItems",
    body: { record: { partName: "X", supplier: "S", costPrice: 1, sellPrice: 2, ownerId: "attacker", updatedAt: "2000-01-01" } }
  });
  assert.equal(deniedInjection.status, 400);
});

test("optimistic revision writes surface conflicts instead of overwriting concurrent changes", async () => {
  const row = seedRow("shop-a", "commerceItems", "part_1", { partName: "Old", supplier: "S", costPrice: 1, sellPrice: 2 });
  row.revision = 3;
  const store = makeStore([row]);
  const originalGet = store.getResource;
  store.getResource = async (...args) => {
    const fetched = await originalGet(...args);
    if (fetched.row) return { ok: true, row: { ...fetched.row, revision: 2 } };
    return fetched;
  };
  const { handler } = makeHandler({ auth: ownerAuth(["inventory:write"], "shop-a"), store });
  const update = await call(handler, {
    method: "PUT",
    path: "/api/v1/resources/commerceItems/part_1",
    body: { record: { partName: "New", supplier: "S", costPrice: 1, sellPrice: 2 } }
  });
  assert.equal(update.status, 409);
  assert.equal(update.payload.error.code, "revision_conflict");
});

test("evaluation writes allow only immutable samples and scoped state transitions", async () => {
  const store = makeStore();
  const createHandler = makeHandler({ auth: ownerAuth(["eval:write"], "shop-a"), store }).handler;
  const created = await call(createHandler, {
    method: "POST",
    path: "/api/v1/resources/agentEvals",
    body: { id: "eval_1", record: { skillName: "intake", promptSample: "hello", responseSample: "world", score: 90, passed: true } }
  });
  assert.equal(created.status, 201);
  const updateHandler = makeHandler({ auth: ownerAuth(["eval:approve"], "shop-a"), store }).handler;
  const approved = await call(updateHandler, {
    method: "PUT",
    path: "/api/v1/resources/agentEvals/eval_1",
    body: { record: { skillName: "intake", promptSample: "hello", responseSample: "world", score: 90, passed: true, status: "approved" } }
  });
  assert.equal(approved.status, 200);
  const editAttempt = await call(updateHandler, {
    method: "PUT",
    path: "/api/v1/resources/agentEvals/eval_1",
    body: { record: { skillName: "intake", promptSample: "changed", responseSample: "world", score: 90, passed: true, status: "approved" } }
  });
  assert.equal(editAttempt.status, 409);
  assert.equal(editAttempt.payload.error.code, "eval_transition_invalid");
});

test("Study source URLs are metadata-only and reject unsafe schemes, credentials, IP literals, and sensitive query keys", () => {
  assert.equal(safeHttpsUrl("https://docs.example.test/guide").ok, true);
  assert.equal(safeHttpsUrl("http://docs.example.test/guide").ok, false);
  assert.equal(safeHttpsUrl("https://user:pass@docs.example.test/guide").ok, false);
  assert.equal(safeHttpsUrl("https://127.0.0.1/guide").ok, false);
  assert.equal(safeHttpsUrl("https://[::1]/guide").ok, false);
  assert.equal(safeHttpsUrl("https://docs.example.test/guide?token=secret").ok, false);
  assert.equal(sanitizeRecord("studySources", { url: "https://docs.example.test/a", title: "Manual" }).ok, true);
  assert.equal(sanitizeRecord("studySources", { url: "https://10.0.0.1/", title: "Internal" }).ok, false);
});

test("API file uploads use private, bounded, verified Storage objects and short-lived downloads", async () => {
  const store = makeStore();
  let objectMetadata = null;
  let objectPrefix = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]);
  const storage = {
    status: { configured: true },
    async createUploadPolicy({ objectPath, contentType, sizeBytes, projectId, fileId, principalFingerprint }) {
      const projectHash = crypto.createHash("sha256").update(projectId).digest("hex").slice(0, 32);
      const principalHash = crypto.createHash("sha256").update(principalFingerprint).digest("hex").slice(0, 32);
      objectMetadata = {
        path: objectPath,
        contentType,
        size: String(sizeBytes),
        generation: "9",
        metadata: {
          "motorboy-project": projectHash,
          "motorboy-file": fileId,
          "motorboy-principal": principalHash,
          "motorboy-version": "v1"
        }
      };
      return {
        ok: true,
        upload: { method: "POST", url: "https://storage.googleapis.test/private", fields: { key: objectPath, policy: "signed-policy" }, expiresAt: new Date(Date.now() + 300_000).toISOString() },
        verification: { projectHash, principalHash }
      };
    },
    async getObjectMetadata(path) { return path === objectMetadata?.path ? { ok: true, metadata: objectMetadata } : { ok: false }; },
    async readObjectPrefix() { return { ok: true, prefix: objectPrefix }; },
    async signDownload(path, contentType) {
      assert.equal(path, objectMetadata.path);
      assert.equal(contentType, "image/png");
      return { ok: true, url: "https://storage.googleapis.test/signed?ttl=60", expiresAt: new Date(Date.now() + 60_000).toISOString() };
    },
    async deleteObject() { return { ok: true }; }
  };
  const { handler } = makeHandler({ auth: ownerAuth(["files:read", "files:write", "files:delete"], "shop-a"), store, storage });
  const issued = await call(handler, {
    method: "POST",
    path: "/api/v1/files",
    body: { name: "poster.png", contentType: "image/png", sizeBytes: 128 }
  });
  assert.equal(issued.status, 201);
  assert.equal(issued.payload.file.status, "pending");
  assert.equal(issued.payload.upload.method, "POST");
  assert.equal(store.rows.get(`shop-a:files:${issued.payload.file.id}`).data.objectPath.includes("shop-a"), false);

  objectPrefix = Buffer.from("%PDF-1.7");
  const disguised = await call(handler, { method: "POST", path: `/api/v1/files/${issued.payload.file.id}/complete`, body: {} });
  assert.equal(disguised.status, 409);
  assert.equal(disguised.payload.error.code, "uploaded_file_type_mismatch");
  objectPrefix = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]);
  const complete = await call(handler, { method: "POST", path: `/api/v1/files/${issued.payload.file.id}/complete`, body: {} });
  assert.equal(complete.status, 200);
  assert.equal(complete.payload.file.status, "uploaded");
  assert.equal(store.rows.get(`shop-a:files:${issued.payload.file.id}`).data.gcsGeneration, "9");
  const fileList = await call(handler, { path: "/api/v1/files" });
  assert.equal(fileList.status, 200);
  assert.equal(fileList.payload.files[0].id, issued.payload.file.id);
  assert.equal(store.calls.lists.at(-1).state, "uploaded");

  const download = await call(handler, { path: `/api/v1/files/${issued.payload.file.id}/download` });
  assert.equal(download.status, 200);
  assert.equal(download.payload.download.url, "https://storage.googleapis.test/signed?ttl=60");
  assert.ok(download.payload.download.expiresAt);

  objectMetadata.generation = "10";
  const tampered = await call(handler, { path: `/api/v1/files/${issued.payload.file.id}/download` });
  assert.equal(tampered.status, 409);
  assert.equal(tampered.payload.error.code, "stored_object_not_verified");
});

test("file route requires scopes and rejects unsupported types, zero-byte, and over-limit uploads", async () => {
  const store = makeStore();
  const storage = { status: { configured: true } };
  const readOnly = makeHandler({ auth: ownerAuth(["files:read"], "shop-a"), store, storage }).handler;
  const denied = await call(readOnly, { method: "POST", path: "/api/v1/files", body: { name: "a.png", contentType: "image/png", sizeBytes: 1 } });
  assert.equal(denied.status, 403);
  const writer = makeHandler({ auth: ownerAuth(["files:write"], "shop-a"), store, storage }).handler;
  for (const metadata of [
    { name: "bad.svg", contentType: "image/svg+xml", sizeBytes: 2 },
    { name: "empty.png", contentType: "image/png", sizeBytes: 0 },
    { name: "huge.png", contentType: "image/png", sizeBytes: 10 * 1024 * 1024 + 1 }
  ]) {
    const result = await call(writer, { method: "POST", path: "/api/v1/files", body: metadata });
    assert.equal(result.status, 400);
  }
});

test("Supabase store uses service-role auth, manual redirects, and atomic RPC names", async () => {
  const calls = [];
  const store = createIntegrationStore({
    env: API_ENV,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("integration_consume_api_rate_limit")) return new Response(JSON.stringify({ allowed: true, remaining: 4, limit: 5, retryAfter: 60, resetAt: new Date().toISOString() }));
      return new Response(JSON.stringify({ outcome: "success" }));
    }
  });
  const limit = await store.consumeRateLimit("a".repeat(64), 5);
  assert.equal(limit.ok, true);
  assert.equal(limit.allowed, true);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${API_ENV.SUPABASE_SERVICE_ROLE_KEY}`);
  assert.equal(calls[0].options.redirect, "manual");
  assert.equal(calls[0].url, "https://motorboy-test.supabase.co/rest/v1/rpc/integration_consume_api_rate_limit");
  await store.writeAudit({ request_id: crypto.randomUUID(), project_id: "shop-a" });
  assert.equal(calls[1].url.endsWith("/rpc/integration_log_api_event"), true);
});

test("browser SDK uses bearer headers, rejects redirects, keeps secrets out of storage, and handles API errors", async () => {
  const requests = [];
  const api = new MotorBoyApiClient({
    baseUrl: "https://api.example.test",
    getAccessToken: async () => "short-lived-token",
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(JSON.stringify({ ok: true, records: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  await api.list("commerceItems", { limit: 25 });
  assert.match(requests[0].url, /\/api\/v1\/resources\/commerceItems\?limit=25/);
  assert.equal(requests[0].options.headers.Authorization, "Bearer short-lived-token");
  assert.equal(requests[0].options.credentials, "omit");
  assert.equal(requests[0].options.redirect, "error");
  assert.equal(requests[0].options.cache, "no-store");
  assert.equal("localStorage" in api, false);

  const bad = new MotorBoyApiClient({
    baseUrl: "https://api.example.test/api/v1",
    getAccessToken: async () => "token",
    fetchImpl: async () => new Response(JSON.stringify({ ok: false, error: { code: "scope_required", details: { scopes: ["inventory:read"] } }, requestId: "req_1" }), { status: 403 })
  });
  await assert.rejects(() => bad.get("commerceItems", "x"), (error) => {
    assert.ok(error instanceof MotorBoyApiError);
    assert.equal(error.status, 403);
    assert.equal(error.code, "scope_required");
    assert.equal(error.requestId, "req_1");
    return true;
  });
});

test("Firebase browser helper only requests a token for the verified owner", async () => {
  let tokenCalls = 0;
  const cloud = {
    getState: () => ({ user: { isOwner: false } }),
    async getIdToken() { tokenCalls += 1; return "firebase-token"; }
  };
  const api = MotorBoyApiClient.fromFirebaseCloud({ baseUrl: "https://api.example.test", cloud });
  await assert.rejects(() => api.health(), (error) => error.code === "integration_owner_only");
  assert.equal(tokenCalls, 0);
  cloud.getState = () => ({ user: { isOwner: true } });
});
