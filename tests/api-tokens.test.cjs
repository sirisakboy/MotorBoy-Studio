"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const crypto = require("node:crypto");
const {
  API_TOKEN_PATTERN,
  hashToken,
  parseApiToken,
  authenticateApiToken
} = require("../core/api-tokens/auth");
const { SCOPE_DEFINITIONS, validateScopes, findPathScopes } = require("../core/api-tokens/scopes");
const { attachVerifiedToken, hasVerifiedTokenScope } = require("../core/api-tokens/context");
const { makeAdminHandler } = require("../core/api-tokens/admin");
const { createApiTokenGateway } = require("../core/api-tokens/gateway");
const { createApiTokenStore } = require("../core/api-tokens/store");
const { quotaGate } = require("../core/security/quota-gate");
const { quotaAuthorized } = require("../api/mascot/chat");

const OWNER_ID = "48df3c35-8d31-4ec0-9d79-a709c6f37cb8";
const STAFF_ID = "d11a7a57-2357-4782-9050-d88bc81c11bf";
const INVITED_ID = "0a3ef082-941d-4d36-9c88-4e5f0a2ea345";
const TOKEN_ID = "0dfe30f6-86a2-4ec5-ae95-b60866c67642";
const FIXED_NOW = Date.parse("2026-12-02T12:00:00.000Z");
const SUPABASE_ENV = {
  SUPABASE_URL: "https://whomuaclbjixxnttpdbs.supabase.co",
  SUPABASE_ANON_KEY: "public-test-key",
  SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key",
  MOTORBOY_OWNER_EMAILS: "owner@example.test"
};

function tokenCredential(id = TOKEN_ID) {
  return `mbst_${id}.${crypto.randomBytes(32).toString("base64url")}`;
}

function makeRequest({ url = "/", method = "GET", headers = {}, body } = {}) {
  const normalizedHeaders = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    url,
    originalUrl: url,
    method,
    headers: normalizedHeaders,
    ...(body === undefined ? {} : { body }),
    get(name) { return String(normalizedHeaders[String(name).toLowerCase()] || ""); }
  };
}

class FakeResponse extends EventEmitter {
  constructor() {
    super();
    this.statusCode = 200;
    this.headers = {};
    this.headersSent = false;
    this.writableEnded = false;
    this.writableFinished = false;
    this.finished = false;
    this.body = "";
    this.payload = null;
  }
  setHeader(name, value) { this.headers[String(name).toLowerCase()] = String(value); }
  status(code) { this.statusCode = code; return this; }
  json(value) { this.payload = value; this.end(JSON.stringify(value)); return this; }
  end(value = "") {
    this.body = String(value);
    this.headersSent = true;
    this.writableEnded = true;
    this.writableFinished = true;
    this.finished = true;
    this.emit("finish");
    return this;
  }
}

function tokenRow(credential, overrides = {}) {
  return {
    id: TOKEN_ID,
    label: "Brand backend",
    token_hash: hashToken(credential),
    scopes: ["ai.chat"],
    rate_limit_per_minute: 20,
    expires_at: new Date(FIXED_NOW + 60_000).toISOString(),
    revoked_at: null,
    ...overrides
  };
}

function ownerAuthFetch(user) {
  return async (url, options = {}) => {
    assert.equal(String(url), `${SUPABASE_ENV.SUPABASE_URL}/auth/v1/user`);
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer supabase-session-token");
    return new Response(JSON.stringify(user), { status: 200, headers: { "content-type": "application/json" } });
  };
}

test("scope catalog is explicit, validates scopes, and offers no database/worker/admin wildcard", () => {
  assert.deepEqual(SCOPE_DEFINITIONS.map((scope) => scope.id), [
    "ai.chat",
    "ai.creative",
    "study.knowledge.read",
    "study.status.read",
    "study.sources.read",
    "study.sources.submit",
    "study.run"
  ]);
  assert.equal(validateScopes(["ai.chat"]).ok, true);
  assert.equal(validateScopes([]).error, "at_least_one_scope_required");
  assert.equal(validateScopes(["*", "database:admin"]).error, "scope_not_supported");
  assert.equal(findPathScopes("/api/v1/study/sources").length, 2);
  assert.deepEqual(findPathScopes("/api/v1/study/status").map((scope) => [scope.method, scope.id]), [["GET", "study.status.read"]]);
  assert.ok(!SCOPE_DEFINITIONS.some((scope) => /worker|service.?role|sql|file|dropbox|agent\.jobs/i.test(scope.id)));
});

test("managed token format is strong, hashes are verifiable, and malformed credentials fail closed", () => {
  const credential = tokenCredential();
  const parsed = parseApiToken(credential);
  assert.match(credential, API_TOKEN_PATTERN);
  assert.equal(parsed.id, TOKEN_ID);
  assert.equal(hashToken(credential).length, 64);
  assert.equal(parseApiToken(`mbst_${TOKEN_ID}.short`), null);
  assert.equal(parseApiToken("MOTORBOY_AGENT_API_TOKEN"), null);
});

test("managed-token authentication checks the stored verifier, expiry, scope configuration, and distributed rate limit", async () => {
  const credential = tokenCredential();
  const calls = [];
  const store = {
    async getTokenById(id) {
      calls.push(["find", id]);
      return { ok: true, token: tokenRow(credential) };
    },
    async consumeRateLimit(keyHash, limit) {
      calls.push(["rate", keyHash, limit]);
      return { ok: true, allowed: true, limit, remaining: limit - 1, resetAt: new Date(FIXED_NOW + 60_000).toISOString() };
    },
    async touchToken(id, metadata) { calls.push(["touch", id, metadata]); return { ok: true }; }
  };
  const req = makeRequest({ method: "POST", headers: { authorization: `Bearer ${credential}` } });
  const verified = await authenticateApiToken(req, {
    store,
    now: () => FIXED_NOW,
    ipResolver: () => "203.0.113.20"
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.token.id, TOKEN_ID);
  assert.deepEqual(verified.token.scopes, ["ai.chat"]);
  assert.equal(calls[0][0], "find");
  assert.equal(calls[1][0], "rate");
  assert.equal(calls[1][2], 20);
  assert.equal(calls[2][0], "touch");
  assert.equal(calls[2][2].ip, "203.0.113.20");

  const expired = await authenticateApiToken(req, {
    store: { ...store, async getTokenById() { return { ok: true, token: tokenRow(credential, { expires_at: new Date(FIXED_NOW).toISOString() }) }; } },
    now: () => FIXED_NOW
  });
  assert.equal(expired.status, 401);
  assert.equal(expired.reason, "api_token_expired");

  const revoked = await authenticateApiToken(req, {
    store: { ...store, async getTokenById() { return { ok: true, token: tokenRow(credential, { revoked_at: new Date(FIXED_NOW).toISOString() }) }; } },
    now: () => FIXED_NOW
  });
  assert.equal(revoked.reason, "api_token_revoked");

  const throttled = await authenticateApiToken(req, {
    store: { ...store, async consumeRateLimit() { return { ok: true, allowed: false, retryAfter: 7 }; } },
    now: () => FIXED_NOW
  });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.retryAfter, 7);
});

test("API token store uses only service-role PostgREST routes and calls the shared distributed limiter", async () => {
  const calls = [];
  const publicRow = {
    id: TOKEN_ID,
    label: "Brand backend",
    token_prefix: `mbst_${TOKEN_ID}`,
    scopes: ["ai.chat"],
    rate_limit_per_minute: 20,
    created_by_email: "owner@example.test",
    created_at: new Date(FIXED_NOW).toISOString(),
    updated_by_email: "owner@example.test",
    updated_at: new Date(FIXED_NOW).toISOString(),
    expires_at: new Date(FIXED_NOW + 30 * 86400000).toISOString(),
    revoked_at: null,
    revoked_by_email: null,
    last_used_at: null,
    last_used_ip: null
  };
  const store = createApiTokenStore({
    env: { SUPABASE_URL: SUPABASE_ENV.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SUPABASE_ENV.SUPABASE_SERVICE_ROLE_KEY },
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes("integration_consume_api_rate_limit")) {
        return new Response(JSON.stringify({ allowed: true, limit: 20, remaining: 19, resetAt: new Date(FIXED_NOW + 60000).toISOString() }), { status: 200 });
      }
      if (String(url).includes("studio_api_tokens")) return new Response(JSON.stringify([publicRow]), { status: 200 });
      throw new Error("unexpected request");
    }
  });

  const listed = await store.listTokens();
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.tokens, [publicRow]);
  const inserted = await store.insertToken({ id: TOKEN_ID, token_hash: "b".repeat(64) });
  assert.equal(inserted.ok, true);
  const found = await store.getTokenById(TOKEN_ID);
  assert.equal(found.ok, true);
  const rate = await store.consumeRateLimit("a".repeat(64), 20);
  assert.equal(rate.allowed, true);
  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.equal(call.options.redirect, "manual");
    assert.equal(call.options.headers.apikey, SUPABASE_ENV.SUPABASE_SERVICE_ROLE_KEY);
    assert.equal(call.options.headers.Authorization, `Bearer ${SUPABASE_ENV.SUPABASE_SERVICE_ROLE_KEY}`);
    assert.doesNotMatch(call.url, /token_hash=/i);
  }
  const listedUrl = new URL(calls[0].url);
  assert.ok(!listedUrl.searchParams.get("select").split(",").includes("token_hash"), "list query must not retrieve token verifiers");
  assert.match(calls[3].url, /rpc\/integration_consume_api_rate_limit$/);
});

test("auth fails closed if token storage or distributed rate limiting is unavailable", async () => {
  const credential = tokenCredential();
  const req = makeRequest({ headers: { authorization: `Bearer ${credential}` } });
  const unavailable = await authenticateApiToken(req, { store: { async getTokenById() { return { ok: false }; } } });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.reason, "token_store_unavailable");

  const credential2 = tokenCredential();
  const rateUnavailable = await authenticateApiToken(makeRequest({ headers: { authorization: `Bearer ${credential2}` } }), {
    store: {
      async getTokenById() { return { ok: true, token: tokenRow(credential2) }; },
      async consumeRateLimit() { return { ok: false }; }
    },
    now: () => FIXED_NOW
  });
  assert.equal(rateUnavailable.status, 503);
  assert.equal(rateUnavailable.reason, "token_rate_limit_unavailable");
});

test("only a server-attached verified scope can pass the existing AI quota gate", () => {
  const previous = process.env.MOTORBOY_AGENT_API_TOKEN;
  process.env.MOTORBOY_AGENT_API_TOKEN = "a".repeat(40);
  try {
    const req = {};
    attachVerifiedToken(req, { id: TOKEN_ID, scopes: ["ai.creative"] });
    assert.equal(hasVerifiedTokenScope(req, "ai.creative"), true);
    assert.equal(hasVerifiedTokenScope(req, "ai.chat"), false);
    assert.equal(quotaAuthorized(req), false, "creative permission cannot authorize Mascot chat");

    const gate = quotaGate({ env: process.env, integrationScope: "ai.creative" });
    let proceeded = false;
    gate(req, { setHeader() {}, status() { return this; }, json() { throw new Error("should not send an error"); } }, () => { proceeded = true; });
    assert.equal(proceeded, true);

    const unverified = makeRequest({ headers: { authorization: "Bearer child-token" } });
    assert.equal(quotaAuthorized(unverified), false);
    let directProceeded = false;
    let directStatus = 0;
    gate(unverified, {
      setHeader() {},
      status(code) { directStatus = code; return this; },
      json() { return this; }
    }, () => { directProceeded = true; });
    assert.equal(directProceeded, false, "a child token cannot call the protected Gemini route without the scoped gateway");
    assert.equal(directStatus, 401);
  } finally {
    if (previous === undefined) delete process.env.MOTORBOY_AGENT_API_TOKEN;
    else process.env.MOTORBOY_AGENT_API_TOKEN = previous;
  }
});

test("Owner management issues a one-time secret and persists only its verifier", async () => {
  let insertedRecord;
  const user = { id: OWNER_ID, email: "owner@example.test", app_metadata: {} };
  const handler = makeAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(user),
    now: () => FIXED_NOW,
    storeFactory: () => ({
      status: { configured: true },
      async insertToken(record) {
        insertedRecord = record;
        const { token_hash: _discardedHash, ...publicRecord } = record;
        return { ok: true, token: publicRecord };
      }
    })
  });
  const req = makeRequest({
    url: "/api/api-tokens?action=create",
    method: "POST",
    headers: { authorization: "Bearer supabase-session-token" },
    body: { label: "RCMB backend", scopes: ["ai.chat", "study.run"], rateLimitPerMinute: 44, expiresInDays: 90 }
  });
  const res = new FakeResponse();
  await handler(req, res);

  assert.equal(res.statusCode, 201);
  assert.match(res.payload.secret, API_TOKEN_PATTERN);
  assert.equal(insertedRecord.label, "RCMB backend");
  assert.equal(insertedRecord.created_by_user_id, OWNER_ID);
  assert.equal(insertedRecord.rate_limit_per_minute, 44);
  assert.deepEqual(insertedRecord.scopes, ["ai.chat", "study.run"]);
  assert.equal(insertedRecord.token_hash, hashToken(res.payload.secret));
  assert.equal(JSON.stringify(res.payload.token).includes(insertedRecord.token_hash), false);
  assert.equal(JSON.stringify(res.payload.token).includes(res.payload.secret), false);
  assert.equal(res.headers["cache-control"], "no-store, max-age=0");
});

test("invited Staff can manage tokens; untrusted roles and unsupported scopes are rejected", async () => {
  const staff = { id: STAFF_ID, email: "staff@example.test", app_metadata: { motorboy_role: "staff" } };
  let insertedRecord;
  const handler = makeAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(staff),
    now: () => FIXED_NOW,
    storeFactory: () => ({
      status: { configured: true },
      async insertToken(record) {
        insertedRecord = record;
        const { token_hash: _discardedHash, ...publicRecord } = record;
        return { ok: true, token: publicRecord };
      }
    })
  });
  const staffRes = new FakeResponse();
  await handler(makeRequest({
    url: "/api/api-tokens?action=create",
    method: "POST",
    headers: { authorization: "Bearer supabase-session-token" },
    body: { label: "Staff-managed integration", scopes: ["study.status.read"], rateLimitPerMinute: 25, expiresInDays: 90 }
  }), staffRes);
  assert.equal(staffRes.statusCode, 201);
  assert.match(staffRes.payload.secret, API_TOKEN_PATTERN);
  assert.equal(insertedRecord.created_by_user_id, STAFF_ID);
  assert.equal(insertedRecord.created_by_email, "staff@example.test");
  assert.deepEqual(insertedRecord.scopes, ["study.status.read"]);

  const untrusted = { id: INVITED_ID, email: "visitor@example.test", app_metadata: {}, user_metadata: { motorboy_role: "owner" } };
  let untrustedStoreCreated = false;
  const deniedHandler = makeAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(untrusted),
    storeFactory: () => { untrustedStoreCreated = true; return { status: { configured: true } }; }
  });
  const deniedRes = new FakeResponse();
  await deniedHandler(makeRequest({
    url: "/api/api-tokens?action=list",
    method: "GET",
    headers: { authorization: "Bearer supabase-session-token" }
  }), deniedRes);
  assert.equal(deniedRes.statusCode, 403);
  assert.equal(deniedRes.payload.error, "studio_access_required");
  assert.equal(untrustedStoreCreated, false);

  const owner = { id: OWNER_ID, email: "owner@example.test", app_metadata: {} };
  const badScopesHandler = makeAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(owner),
    storeFactory: () => ({ status: { configured: true } })
  });
  const badRes = new FakeResponse();
  await badScopesHandler(makeRequest({
    url: "/api/api-tokens?action=create",
    method: "POST",
    headers: { authorization: "Bearer supabase-session-token" },
    body: { label: "Unsafe", scopes: ["*"], expiresInDays: 90 }
  }), badRes);
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.payload.error, "scope_not_supported");
});

test("Owner can change granted scopes and revoke a token without retrieving its secret", async () => {
  const user = { id: OWNER_ID, email: "owner@example.test", app_metadata: {} };
  const calls = [];
  const handler = makeAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(user),
    now: () => FIXED_NOW,
    storeFactory: () => ({
      status: { configured: true },
      async updateToken(id, patch) {
        calls.push(["update", id, patch]);
        return { ok: true, token: {
          id, label: patch.label, token_prefix: `mbst_${id}`, scopes: patch.scopes,
          rate_limit_per_minute: patch.rate_limit_per_minute,
          created_by_email: "owner@example.test", created_at: new Date(FIXED_NOW).toISOString(),
          updated_by_email: patch.updated_by_email, updated_at: patch.updated_at,
          expires_at: patch.expires_at, revoked_at: null, last_used_at: null
        } };
      },
      async revokeToken(id, metadata) {
        calls.push(["revoke", id, metadata]);
        return { ok: true, token: {
          id, label: "Brand backend", token_prefix: `mbst_${id}`, scopes: ["ai.chat"],
          rate_limit_per_minute: 20, created_by_email: "owner@example.test",
          created_at: new Date(FIXED_NOW).toISOString(), updated_by_email: metadata.actorEmail,
          updated_at: metadata.revokedAt, expires_at: new Date(FIXED_NOW + 86400000).toISOString(),
          revoked_at: metadata.revokedAt, revoked_by_email: metadata.actorEmail, last_used_at: null
        } };
      }
    })
  });

  const updateRes = new FakeResponse();
  await handler(makeRequest({
    url: "/api/api-tokens?action=update",
    method: "POST",
    headers: { authorization: "Bearer supabase-session-token" },
    body: { id: TOKEN_ID, label: "Brand backend v2", scopes: ["ai.creative"], rateLimitPerMinute: 30, expiresInDays: 180 }
  }), updateRes);
  assert.equal(updateRes.statusCode, 200);
  assert.deepEqual(updateRes.payload.token.scopes, ["ai.creative"]);
  assert.equal("secret" in updateRes.payload, false);
  assert.equal(calls[0][0], "update");
  assert.equal(calls[0][1], TOKEN_ID);

  const revokeRes = new FakeResponse();
  await handler(makeRequest({
    url: "/api/api-tokens?action=revoke",
    method: "POST",
    headers: { authorization: "Bearer supabase-session-token" },
    body: { id: TOKEN_ID }
  }), revokeRes);
  assert.equal(revokeRes.statusCode, 200);
  assert.ok(revokeRes.payload.token.revokedAt);
  assert.equal("secret" in revokeRes.payload, false);
  assert.equal(calls[1][0], "revoke");
  assert.equal(calls[1][2].actorId, OWNER_ID);
});

test("scoped gateway maps only supported routes, enforces scopes, strips routing metadata, and rejects browsers", async () => {
  const audit = [];
  let studyCalls = 0;
  let statusCalls = 0;
  const scopes = ["study.knowledge.read", "study.status.read", "study.run"];
  const gateway = createApiTokenGateway({
    envProvider: () => ({}),
    authenticate: async () => ({
      ok: true,
      token: { id: TOKEN_ID, label: "Study backend", scopes, rateLimitPerMinute: 20 },
      rate: { limit: 20, remaining: 19, resetAt: new Date(FIXED_NOW + 60_000).toISOString() }
    }),
    storeFactory: () => ({ async writeIntegrationAudit(event) { audit.push(event); return { ok: true }; } }),
    ipResolver: () => "203.0.113.40",
    studyKnowledgeHandler: async (req, res) => {
      studyCalls += 1;
      assert.equal(req.url, "/api/study/knowledge?q=brake&limit=5");
      assert.equal(hasVerifiedTokenScope(req, "study.knowledge.read"), true);
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, results: [] }));
    },
    studyStatusHandler: async (req, res) => {
      statusCalls += 1;
      assert.equal(req.method, "GET");
      assert.equal(req.url, "/api/study/status");
      assert.equal(hasVerifiedTokenScope(req, "study.status.read"), true);
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, mode: "allowlist-only" }));
    },
    studySourcesHandler: async (_req, res) => res.end(JSON.stringify({ ok: true, sources: [] })),
    studyRunHandler: async (_req, res) => res.end(JSON.stringify({ ok: true, durable: true }))
  });

  const allowedRes = new FakeResponse();
  await gateway(makeRequest({
    url: "/api/catalog?route=integration-api&path=%2Fapi%2Fv1%2Fstudy%2Fknowledge&q=brake&limit=5",
    method: "GET",
    headers: { authorization: "Bearer test-managed-token" }
  }), allowedRes);
  assert.equal(allowedRes.statusCode, 200);
  assert.equal(studyCalls, 1);
  assert.equal(allowedRes.headers["x-ratelimit-limit"], "20");
  assert.equal(audit.at(-1).action, "study.knowledge.read");
  assert.equal(audit.at(-1).details.scope, "study.knowledge.read");

  const statusRes = new FakeResponse();
  await gateway(makeRequest({
    url: "/api/v1/study/status",
    method: "GET",
    headers: { authorization: "Bearer test-managed-token" }
  }), statusRes);
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusCalls, 1);
  assert.equal(audit.at(-1).action, "study.status.read");

  const missingScopeRes = new FakeResponse();
  await gateway(makeRequest({
    url: "/api/v1/study/sources",
    method: "POST",
    headers: { authorization: "Bearer test-managed-token" },
    body: { url: "https://docs.example.test/" }
  }), missingScopeRes);
  assert.equal(missingScopeRes.statusCode, 403);
  assert.equal(missingScopeRes.payload.requiredScope, "study.sources.submit");
  assert.equal(studyCalls, 1);

  const browserRes = new FakeResponse();
  await gateway(makeRequest({
    url: "/api/v1/study/knowledge",
    method: "GET",
    headers: { authorization: "Bearer test-managed-token", origin: "https://brand.example" }
  }), browserRes);
  assert.equal(browserRes.statusCode, 403);
  assert.equal(browserRes.payload.error, "server_to_server_only");

  const unknownRes = new FakeResponse();
  await gateway(makeRequest({ url: "/api/v1/agent/run", method: "POST" }), unknownRes);
  assert.equal(unknownRes.statusCode, 404);
  const workerRes = new FakeResponse();
  await gateway(makeRequest({ url: "/api/v1/study/worker", method: "POST" }), workerRes);
  assert.equal(workerRes.statusCode, 404, "the token gateway must not expose the Study worker");
  assert.equal(studyCalls, 1);
  assert.equal(statusCalls, 1);
});

test("gateway can attach only ai.chat scope before invoking the existing chat handler", async () => {
  const credential = tokenCredential();
  let chatCalled = false;
  const gateway = createApiTokenGateway({
    authenticate: async () => ({
      ok: true,
      token: { id: TOKEN_ID, label: "Chat integration", scopes: ["ai.chat"], rateLimitPerMinute: 10 },
      rate: { limit: 10, remaining: 9 }
    }),
    storeFactory: () => ({ async writeIntegrationAudit() { return { ok: true }; } }),
    mascotChatHandler: async (req, res) => {
      chatCalled = true;
      assert.equal(hasVerifiedTokenScope(req, "ai.chat"), true);
      res.setHeader("Content-Type", "text/event-stream");
      res.end("data: [DONE]\n\n");
    }
  });
  const res = new FakeResponse();
  await gateway(makeRequest({
    url: "/api/v1/ai/chat",
    method: "POST",
    headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
    body: { message: "hello" }
  }), res);
  assert.equal(chatCalled, true);
  assert.equal(res.statusCode, 200);
});
