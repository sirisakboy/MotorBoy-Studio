"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const {
  DEVICE_KEY_TYPE,
  PRODUCT_KEY_PATTERN,
  activationProofMessage,
  checkProofMessage,
  generateProductKey,
  hashProductKey,
  loadLicenseSigningKey,
  normalizeProductKey,
  parseAndroidDevicePublicKey,
  signActivationReceipt,
  verifyActivationReceipt,
  verifyDeviceProof
} = require("../core/product-licenses/crypto");
const { createProductLicenseStore } = require("../core/product-licenses/store");
const { makeProductLicenseAdminHandler } = require("../core/product-licenses/admin");
const { makeProductLicenseApiHandler } = require("../core/product-licenses/activation");

const LICENSE_ID = "2e1ba8af-46ae-43ac-a8d1-46d6690d40bd";
const OWNER_ID = "34e18f7b-b9e2-4912-b224-f6467195be3e";
const STAFF_ID = "d11a7a57-2357-4782-9050-d88bc81c11bf";
const VISITOR_ID = "0a3ef082-941d-4d36-9c88-4e5f0a2ea345";
const FIXED_NOW = Date.parse("2026-12-02T12:00:00.000Z");
const SUPABASE_ENV = {
  SUPABASE_URL: "https://whomuaclbjixxnttpdbs.supabase.co",
  SUPABASE_ANON_KEY: "public-test-key",
  SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key",
  MOTORBOY_OWNER_EMAILS: "owner@example.test"
};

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
    this.finished = false;
    this.payload = null;
  }
  setHeader(name, value) { this.headers[String(name).toLowerCase()] = String(value); }
  status(code) { this.statusCode = code; return this; }
  json(value) { this.payload = value; this.end(JSON.stringify(value)); return this; }
  end(value = "") {
    this.body = String(value);
    this.headersSent = true;
    this.writableEnded = true;
    this.finished = true;
    this.emit("finish");
    return this;
  }
}

function response(payload, status = 200) {
  return new Response(payload === null ? null : JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function ownerAuthFetch(user) {
  return async (url, options = {}) => {
    assert.equal(String(url), `${SUPABASE_ENV.SUPABASE_URL}/auth/v1/user`);
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer studio-session-token");
    return response(user);
  };
}

function makeDevice() {
  const pair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const devicePublicKey = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64url");
  const parsed = parseAndroidDevicePublicKey(devicePublicKey);
  assert.ok(parsed);
  return { ...pair, devicePublicKey, ...parsed };
}

function signedProof(privateKey, message) {
  return crypto.sign("sha256", Buffer.from(message, "utf8"), privateKey).toString("base64url");
}

function apiRequest(url, body, headers = {}) {
  return makeRequest({
    url,
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body
  });
}

test("product keys are high-entropy Crockford codes, normalize safely, and store only a verifier", () => {
  const key = generateProductKey();
  assert.match(key, PRODUCT_KEY_PATTERN);
  assert.equal(key.replaceAll("-", "").length, 30);
  assert.equal(normalizeProductKey(key.toLowerCase()), key);
  assert.equal(normalizeProductKey(key.replaceAll("-", " ")), key);
  assert.equal(normalizeProductKey(`${key.slice(0, -1)}O`), "");
  assert.equal(hashProductKey(key).length, 64);
  assert.notEqual(hashProductKey(key), key);
});

test("device proof and signed offline receipt bind the product license to one P-256 key", () => {
  const device = makeDevice();
  const productKey = generateProductKey();
  const keyHash = hashProductKey(productKey);
  const nonce = crypto.randomBytes(32).toString("base64url");
  const message = activationProofMessage(keyHash, nonce);
  assert.equal(verifyDeviceProof(device.publicKey, message, signedProof(device.privateKey, message)), true);
  assert.equal(verifyDeviceProof(device.publicKey, `${message}x`, signedProof(device.privateKey, message)), false);
  assert.equal(parseAndroidDevicePublicKey(crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ format: "der", type: "spki" }).toString("base64url")), null);

  const serverPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signingKey = loadLicenseSigningKey({
    STUDIO_LICENSE_SIGNING_PRIVATE_KEY: serverPair.privateKey.export({ type: "pkcs8", format: "pem" })
  });
  assert.ok(signingKey);
  const license = { id: LICENSE_ID, product_id: "motorboy", paired_at: new Date(FIXED_NOW).toISOString() };
  const receipt = signActivationReceipt(license, device.keyHash, signingKey, { now: () => FIXED_NOW, requestNonce: nonce });
  const verified = verifyActivationReceipt(receipt, signingKey.publicKey);
  assert.equal(verified.licenseId, LICENSE_ID);
  assert.equal(verified.productId, "motorboy");
  assert.equal(verified.deviceKeyId, device.keyHash);
  assert.equal(verified.requestNonce, nonce);
  assert.equal(verified.offlineAllowed, true);
  assert.equal(Object.hasOwn(verified, "expiresAt"), false);
  assert.equal(verifyActivationReceipt(`${receipt.slice(0, -2)}xx`, signingKey.publicKey), null);
  assert.equal(loadLicenseSigningKey({ STUDIO_LICENSE_SIGNING_PRIVATE_KEY: "not-a-private-key" }), null);
});

test("product license store keeps admin queries secret-free and uses service-role RPCs for binding/checks", async () => {
  const calls = [];
  const publicRow = {
    id: LICENSE_ID,
    product_id: "motorboy",
    label: "Shop tablet 01",
    key_prefix: "MBK1-ABCDE",
    created_by_user_id: STAFF_ID,
    created_by_email: "staff@example.test",
    created_at: new Date(FIXED_NOW).toISOString(),
    device_key_hash: null,
    device_key_type: null,
    paired_at: null,
    last_seen_at: null,
    revoked_at: null,
    revoked_by_user_id: null,
    revoked_by_email: null
  };
  const bound = { id: LICENSE_ID, product_id: "motorboy", label: "Shop tablet 01", paired_at: new Date(FIXED_NOW).toISOString(), device_key_hash: "a".repeat(64), device_key_type: DEVICE_KEY_TYPE, revoked_at: null };
  const store = createProductLicenseStore({
    env: SUPABASE_ENV,
    fetchImpl: async (url, options) => {
      const parsed = new URL(String(url));
      calls.push({ url: parsed.href, options });
      if (parsed.pathname.endsWith("/rpc/integration_consume_api_rate_limit")) {
        return response({ allowed: true, limit: 12, remaining: 11, retryAfter: 60 });
      }
      if (parsed.pathname.endsWith("/rpc/studio_bind_product_license")) return response({ outcome: "active", license: bound });
      if (parsed.pathname.endsWith("/rpc/studio_check_product_license")) return response({ outcome: "active", license: bound });
      if (parsed.pathname.endsWith("/studio_product_licenses") && options.method === "GET") {
        return response(parsed.searchParams.has("key_hash") ? [{ ...publicRow, key_hash: "b".repeat(64) }] : [publicRow]);
      }
      if (parsed.pathname.endsWith("/studio_product_licenses") && options.method === "POST") return response([publicRow], 201);
      if (parsed.pathname.endsWith("/studio_product_licenses") && options.method === "PATCH") {
        return response([{ ...publicRow, revoked_at: new Date(FIXED_NOW).toISOString(), revoked_by_email: "staff@example.test" }]);
      }
      throw new Error(`unexpected request ${parsed.href}`);
    }
  });

  const listed = await store.listLicenses();
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.licenses, [publicRow]);
  const inserted = await store.insertLicense({ ...publicRow, key_hash: "b".repeat(64) });
  assert.equal(inserted.ok, true);
  assert.equal("key_hash" in inserted.license, false);
  const found = await store.getLicenseByHash("b".repeat(64));
  assert.equal(found.ok, true);
  assert.equal(found.license.key_hash, "b".repeat(64));
  const activated = await store.bindLicense({ keyHash: "b".repeat(64), deviceKeyHash: "a".repeat(64), deviceKeyType: DEVICE_KEY_TYPE });
  assert.equal(activated.outcome, "active");
  const checked = await store.checkLicense({ id: LICENSE_ID, deviceKeyHash: "a".repeat(64), deviceKeyType: DEVICE_KEY_TYPE });
  assert.equal(checked.outcome, "active");
  const limited = await store.consumeRateLimit("c".repeat(64), 12);
  assert.equal(limited.allowed, true);
  const revoked = await store.revokeLicense(LICENSE_ID, { revokedAt: new Date(FIXED_NOW).toISOString(), actorId: STAFF_ID, actorEmail: "staff@example.test" });
  assert.equal(revoked.ok, true);
  assert.ok(revoked.license.revoked_at);

  assert.equal(calls.length, 7);
  for (const call of calls) {
    assert.equal(call.options.redirect, "manual");
    assert.equal(call.options.headers.apikey, SUPABASE_ENV.SUPABASE_SERVICE_ROLE_KEY);
    assert.equal(call.options.headers.Authorization, `Bearer ${SUPABASE_ENV.SUPABASE_SERVICE_ROLE_KEY}`);
  }
  const listUrl = new URL(calls[0].url);
  assert.ok(!listUrl.searchParams.get("select").split(",").includes("key_hash"));
  assert.doesNotMatch(calls[0].url, /key_hash=/i);
  assert.match(calls[3].url, /rpc\/studio_bind_product_license$/);
  assert.match(calls[4].url, /rpc\/studio_check_product_license$/);
});

test("verified Owners can generate one-time product keys; invited Staff and untrusted metadata are denied", async () => {
  const owner = { id: OWNER_ID, email: "owner@example.test", app_metadata: { motorboy_role: "owner" } };
  const secret = generateProductKey();
  let insertedRecord;
  const handler = makeProductLicenseAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(owner),
    now: () => FIXED_NOW,
    keyGenerator: () => secret,
    storeFactory: () => ({
      status: { configured: true },
      async listLicenses() { return { ok: true, licenses: [insertedRecord] }; },
      async insertLicense(record) {
        insertedRecord = { ...record, key_prefix: record.key_prefix, device_key_hash: null, device_key_type: null, paired_at: null, revoked_at: null };
        const { key_hash: _discardedHash, ...license } = insertedRecord;
        return { ok: true, license };
      },
      async revokeLicense(id, metadata) {
        return { ok: true, license: { ...insertedRecord, id, revoked_at: metadata.revokedAt, revoked_by_email: metadata.actorEmail } };
      }
    })
  });

  const created = new FakeResponse();
  await handler(makeRequest({
    url: "/api/product-licenses?action=create",
    method: "POST",
    headers: { authorization: "Bearer studio-session-token" },
    body: { productId: "MotorBoy", label: "Shop tablet 01" }
  }), created);
  assert.equal(created.statusCode, 201);
  assert.equal(created.payload.secret, secret);
  assert.equal(created.payload.license.productId, "motorboy");
  assert.equal(created.payload.license.status, "unpaired");
  assert.equal(created.payload.license.keyPrefix, secret.slice(0, 10));
  assert.equal("key_hash" in created.payload.license, false);
  assert.equal(JSON.stringify(created.payload.license).includes(secret), false);
  assert.equal(insertedRecord.key_hash, hashProductKey(secret));
  assert.equal(insertedRecord.created_by_user_id, OWNER_ID);
  assert.equal(created.headers["cache-control"], "no-store, max-age=0");

  const listed = new FakeResponse();
  await handler(makeRequest({ url: "/api/product-licenses?action=list", method: "GET", headers: { authorization: "Bearer studio-session-token" } }), listed);
  assert.equal(listed.statusCode, 200);
  assert.equal(JSON.stringify(listed.payload).includes(secret), false);

  let storeCreated = false;
  const deniedHandlerFor = (user) => makeProductLicenseAdminHandler({
    envProvider: () => SUPABASE_ENV,
    fetchImpl: ownerAuthFetch(user),
    storeFactory: () => { storeCreated = true; return { status: { configured: true } }; }
  });
  const staff = { id: STAFF_ID, email: "staff@example.test", app_metadata: { motorboy_role: "staff" } };
  const deniedStaff = new FakeResponse();
  await deniedHandlerFor(staff)(makeRequest({ url: "/api/product-licenses?action=list", method: "GET", headers: { authorization: "Bearer studio-session-token" } }), deniedStaff);
  assert.equal(deniedStaff.statusCode, 403);
  assert.equal(deniedStaff.payload.error, "studio_access_required");
  assert.equal(storeCreated, false, "invited Staff must not reach the product-license store");

  const untrusted = { id: VISITOR_ID, email: "visitor@example.test", app_metadata: {}, user_metadata: { motorboy_role: "owner" } };
  const deniedUntrusted = new FakeResponse();
  await deniedHandlerFor(untrusted)(makeRequest({ url: "/api/product-licenses?action=list", method: "GET", headers: { authorization: "Bearer studio-session-token" } }), deniedUntrusted);
  assert.equal(deniedUntrusted.statusCode, 403);
  assert.equal(deniedUntrusted.payload.error, "studio_access_required");
  assert.equal(storeCreated, false, "client-editable metadata must not grant access");
});

test("activation binds once, signs an offline receipt, and requires Android Keystore proof", async () => {
  const device = makeDevice();
  const productKey = generateProductKey();
  const keyHash = hashProductKey(productKey);
  const nonce = crypto.randomBytes(32).toString("base64url");
  const signature = signedProof(device.privateKey, activationProofMessage(keyHash, nonce));
  const serverPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signingKey = loadLicenseSigningKey({ STUDIO_LICENSE_SIGNING_PRIVATE_KEY: serverPair.privateKey.export({ type: "pkcs8", format: "pem" }) });
  const calls = [];
  const store = {
    status: { configured: true },
    async consumeRateLimit(keyHashValue, limit) { calls.push(["rate", keyHashValue, limit]); return { ok: true, allowed: true, limit, remaining: limit - 1 }; },
    async bindLicense(input) {
      calls.push(["bind", input]);
      return { ok: true, outcome: "active", license: { id: LICENSE_ID, product_id: "motorboy", paired_at: new Date(FIXED_NOW).toISOString() } };
    }
  };
  const handler = makeProductLicenseApiHandler({
    envProvider: () => ({}),
    storeFactory: () => store,
    signingKeyProvider: () => signingKey,
    ipResolver: () => "203.0.113.20",
    now: () => FIXED_NOW
  });
  const res = new FakeResponse();
  await handler(apiRequest("/api/product-license/activate", {
    licenseKey: productKey,
    devicePublicKey: device.devicePublicKey,
    nonce,
    signature
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.status, "active");
  assert.equal(res.payload.offlineAllowed, true);
  assert.equal(res.payload.productId, "motorboy");
  assert.equal(res.payload.deviceKeyId, device.keyHash);
  assert.equal(calls.filter(([kind]) => kind === "rate").length, 2);
  assert.equal(calls[2][0], "bind");
  assert.equal(calls[2][1].keyHash, keyHash);
  assert.equal(calls[2][1].deviceKeyHash, device.keyHash);
  assert.equal(JSON.stringify(res.payload).includes(productKey), false);
  const receiptPayload = verifyActivationReceipt(res.payload.activationReceipt, signingKey.publicKey);
  assert.equal(receiptPayload.licenseId, LICENSE_ID);
  assert.equal(receiptPayload.deviceKeyId, device.keyHash);
  assert.equal(receiptPayload.requestNonce, nonce, "signed receipt must bind the current activation challenge to prevent response replay");
  assert.equal(receiptPayload.offlineAllowed, true);
  assert.equal(res.headers["cache-control"], "no-store, max-age=0");

  const invalidStore = {
    ...store,
    async bindLicense() { return { ok: true, outcome: "device_mismatch" }; }
  };
  const mismatchHandler = makeProductLicenseApiHandler({
    envProvider: () => ({}), storeFactory: () => invalidStore, signingKeyProvider: () => signingKey,
    ipResolver: () => "203.0.113.20", now: () => FIXED_NOW
  });
  const mismatch = new FakeResponse();
  await mismatchHandler(apiRequest("/api/product-license/activate", { licenseKey: productKey, devicePublicKey: device.devicePublicKey, nonce, signature }), mismatch);
  assert.equal(mismatch.statusCode, 409);
  assert.equal(mismatch.payload.error, "product_key_bound_to_another_device");

  const badProof = new FakeResponse();
  await handler(apiRequest("/api/product-license/activate", { licenseKey: productKey, devicePublicKey: device.devicePublicKey, nonce, signature: "invalid" }), badProof);
  assert.equal(badProof.statusCode, 401);
});

test("online check reissues a receipt only for the paired device and reports revocation", async () => {
  const device = makeDevice();
  const nonce = crypto.randomBytes(32).toString("base64url");
  const signature = signedProof(device.privateKey, checkProofMessage(LICENSE_ID, device.keyHash, nonce));
  const serverPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signingKey = loadLicenseSigningKey({ STUDIO_LICENSE_SIGNING_PRIVATE_KEY: serverPair.privateKey.export({ type: "pkcs8", format: "pem" }) });
  let outcome = "active";
  let checked;
  const handler = makeProductLicenseApiHandler({
    envProvider: () => ({}),
    storeFactory: () => ({
      status: { configured: true },
      async consumeRateLimit(_key, limit) { return { ok: true, allowed: true, limit, remaining: limit - 1 }; },
      async checkLicense(input) {
        checked = input;
        return outcome === "active"
          ? { ok: true, outcome, license: { id: LICENSE_ID, product_id: "motorboy", paired_at: new Date(FIXED_NOW).toISOString() } }
          : { ok: true, outcome };
      }
    }),
    signingKeyProvider: () => signingKey,
    ipResolver: () => "203.0.113.21",
    now: () => FIXED_NOW
  });

  const active = new FakeResponse();
  await handler(apiRequest("/api/product-license/check", {
    licenseId: LICENSE_ID,
    devicePublicKey: device.devicePublicKey,
    nonce,
    signature
  }), active);
  assert.equal(active.statusCode, 200);
  assert.equal(checked.id, LICENSE_ID);
  assert.equal(checked.deviceKeyHash, device.keyHash);
  const freshReceipt = verifyActivationReceipt(active.payload.activationReceipt, signingKey.publicKey);
  assert.ok(freshReceipt);
  assert.equal(freshReceipt.requestNonce, nonce, "client can reject a replayed receipt from an earlier online check");

  outcome = "revoked";
  const revoked = new FakeResponse();
  await handler(apiRequest("/api/product-license/check", {
    licenseId: LICENSE_ID,
    devicePublicKey: device.devicePublicKey,
    nonce,
    signature
  }), revoked);
  assert.equal(revoked.statusCode, 403);
  assert.equal(revoked.payload.error, "product_key_revoked");
  assert.equal("activationReceipt" in revoked.payload, false);
});

test("product-license migration is service-role-only, stores no raw key, and has no unpair operation", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../migrations/0012_studio_product_licenses.sql"), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.studio_product_licenses/);
  assert.match(sql, /key_hash TEXT NOT NULL UNIQUE/);
  assert.doesNotMatch(sql, /license_key\s+TEXT/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON public\.studio_product_licenses FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /studio_bind_product_license/);
  assert.match(sql, /device_key_hash IS NULL OR \(device_key_hash = p_device_key_hash/);
  assert.match(sql, /studio_check_product_license/);
  assert.doesNotMatch(sql, /studio_reset_product_license|studio_unpair_product_license/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.studio_bind_product_license[\s\S]*TO service_role/);
});

test("activation API rejects browser origins, malformed routes, and missing signing configuration", async () => {
  const device = makeDevice();
  const productKey = generateProductKey();
  const keyHash = hashProductKey(productKey);
  const nonce = crypto.randomBytes(32).toString("base64url");
  const signature = signedProof(device.privateKey, activationProofMessage(keyHash, nonce));
  let storeCreated = false;
  const storeFactory = () => {
    storeCreated = true;
    return { status: { configured: true }, async consumeRateLimit() { return { ok: true, allowed: true }; } };
  };
  const handler = makeProductLicenseApiHandler({ storeFactory, signingKeyProvider: () => null });
  const body = { licenseKey: productKey, devicePublicKey: device.devicePublicKey, nonce, signature };

  const browser = new FakeResponse();
  await handler(apiRequest("/api/product-license/activate", body, { origin: "https://brand.example" }), browser);
  assert.equal(browser.statusCode, 403);
  assert.equal(storeCreated, false);

  const missingSigningKey = new FakeResponse();
  await handler(apiRequest("/api/product-license/activate", body), missingSigningKey);
  assert.equal(missingSigningKey.statusCode, 503);
  assert.equal(missingSigningKey.payload.error, "product_license_signing_not_configured");

  const unknown = new FakeResponse();
  await handler(makeRequest({ url: "/api/product-license/reset", method: "POST" }), unknown);
  assert.equal(unknown.statusCode, 404, "there is intentionally no unpair/reset endpoint");
});
