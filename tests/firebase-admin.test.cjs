const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const firebaseAdmin = require("../core/integrations/firebase-admin");
const { initializeFirebaseAdmin, resolveFirebaseAdminOptions } = firebaseAdmin;

function createFakeAppSdk() {
  const calls = { certificates: [], applicationDefaults: 0, initialized: [] };
  const appSdk = {
    apps: [],
    getApps() { return this.apps; },
    cert(serviceAccount) {
      calls.certificates.push(serviceAccount);
      return { kind: "certificate" };
    },
    applicationDefault() {
      calls.applicationDefaults += 1;
      return { kind: "application-default" };
    },
    initializeApp(options) {
      const app = { name: "[DEFAULT]", options };
      this.apps.push(app);
      calls.initialized.push(app);
      return app;
    }
  };
  return { appSdk, calls };
}

function makeServiceAccount(projectId = "motorboy-test") {
  return {
    type: "service_account",
    project_id: projectId,
    client_email: "firebase-admin@example.test",
    private_key: "not-a-real-private-key"
  };
}

test("Firebase Admin stays uninitialized when no server project or credentials are configured", () => {
  const fake = createFakeAppSdk();
  const result = initializeFirebaseAdmin({ env: {}, appSdk: fake.appSdk });
  assert.deepEqual(result, { ok: false, reason: "firebase_admin_not_configured" });
  assert.equal(fake.calls.initialized.length, 0);
});

test("Firebase Admin reads a service-account file and reuses the default app for the same project", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "motorboy-firebase-admin-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const credentialsPath = path.join(directory, "serviceAccountKey.json");
  const serviceAccount = makeServiceAccount();
  fs.writeFileSync(credentialsPath, JSON.stringify(serviceAccount), { mode: 0o600 });

  const fake = createFakeAppSdk();
  const options = {
    env: { FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH: credentialsPath },
    appSdk: fake.appSdk
  };
  const first = initializeFirebaseAdmin(options);
  const second = initializeFirebaseAdmin(options);

  assert.equal(first.ok, true);
  assert.equal(first.app.options.projectId, "motorboy-test");
  assert.equal(first.app.options.credential.kind, "certificate");
  assert.equal(fake.calls.certificates.length, 1);
  assert.deepEqual(fake.calls.certificates[0], {
    projectId: "motorboy-test",
    clientEmail: serviceAccount.client_email,
    privateKey: serviceAccount.private_key
  });
  assert.equal(second.app, first.app);
  assert.equal(fake.calls.initialized.length, 1);
});

test("Firebase Admin accepts an inline JSON secret, legacy key pair, and Application Default Credentials", () => {
  const serviceAccount = makeServiceAccount();
  const jsonOptions = resolveFirebaseAdminOptions({
    FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount)
  });
  assert.deepEqual(jsonOptions, {
    ok: true,
    projectId: "motorboy-test",
    credential: {
      clientEmail: serviceAccount.client_email,
      privateKey: serviceAccount.private_key
    }
  });

  const fromJson = createFakeAppSdk();
  assert.equal(initializeFirebaseAdmin({
    env: { FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount) },
    appSdk: fromJson.appSdk
  }).ok, true);
  assert.equal(fromJson.calls.certificates.length, 1);

  const legacy = resolveFirebaseAdminOptions({
    FIREBASE_ADMIN_PROJECT_ID: "motorboy-test",
    FIREBASE_ADMIN_CLIENT_EMAIL: serviceAccount.client_email,
    FIREBASE_ADMIN_PRIVATE_KEY: "line-one\\nline-two"
  });
  assert.deepEqual(legacy, {
    ok: true,
    projectId: "motorboy-test",
    credential: { clientEmail: serviceAccount.client_email, privateKey: "line-one\nline-two" }
  });

  const fromIdentity = createFakeAppSdk();
  const identityResult = initializeFirebaseAdmin({
    env: { FIREBASE_ADMIN_PROJECT_ID: "motorboy-workload-identity" },
    appSdk: fromIdentity.appSdk
  });
  assert.equal(identityResult.ok, true);
  assert.equal(identityResult.app.options.projectId, "motorboy-workload-identity");
  assert.equal(fromIdentity.calls.applicationDefaults, 1);
});

test("installed Firebase Admin modular SDK initializes from a protected service-account file without network access", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "motorboy-firebase-admin-sdk-"));
  const state = { app: null };
  t.after(async () => {
    if (state.app) await state.app.delete().catch(() => {});
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const credentialsPath = path.join(directory, "serviceAccountKey.json");
  fs.writeFileSync(credentialsPath, JSON.stringify({
    type: "service_account",
    project_id: "motorboy-local-smoke",
    client_email: "firebase-admin@example.test",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" })
  }), { mode: 0o600 });

  const result = initializeFirebaseAdmin({
    env: { FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH: credentialsPath }
  });
  assert.equal(result.ok, true);
  assert.equal(result.app.name, "[DEFAULT]");
  assert.equal(result.app.options.projectId, "motorboy-local-smoke");
  state.app = result.app;
});

test("invalid, conflicting, mismatched, and incomplete credentials fail closed without leaking paths", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "motorboy-firebase-admin-invalid-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const badPath = path.join(directory, "invalid.json");
  fs.writeFileSync(badPath, "not-json");

  const fake = createFakeAppSdk();
  const invalidJson = initializeFirebaseAdmin({
    env: { FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH: badPath },
    appSdk: fake.appSdk
  });
  assert.deepEqual(invalidJson, { ok: false, reason: "firebase_admin_service_account_invalid" });
  assert.equal(JSON.stringify(invalidJson).includes(directory), false);

  const conflicting = initializeFirebaseAdmin({
    env: {
      FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH: badPath,
      FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: "{}"
    },
    appSdk: fake.appSdk
  });
  assert.equal(conflicting.reason, "firebase_admin_credentials_sources_conflict");

  const mixed = initializeFirebaseAdmin({
    env: {
      FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: JSON.stringify(makeServiceAccount()),
      FIREBASE_ADMIN_CLIENT_EMAIL: "firebase-admin@example.test"
    },
    appSdk: fake.appSdk
  });
  assert.equal(mixed.reason, "firebase_admin_credentials_sources_conflict");

  const mismatched = initializeFirebaseAdmin({
    env: {
      FIREBASE_ADMIN_PROJECT_ID: "other-project",
      FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON: JSON.stringify(makeServiceAccount())
    },
    appSdk: fake.appSdk
  });
  assert.equal(mismatched.reason, "firebase_admin_project_mismatch");

  const incomplete = initializeFirebaseAdmin({
    env: {
      FIREBASE_ADMIN_PROJECT_ID: "motorboy-test",
      FIREBASE_ADMIN_CLIENT_EMAIL: "firebase-admin@example.test"
    },
    appSdk: fake.appSdk
  });
  assert.equal(incomplete.reason, "firebase_admin_credentials_incomplete");
  assert.equal(fake.calls.initialized.length, 0);
});

test("server starts Firebase Admin only from the Node entry point and reports safe setup errors", () => {
  const source = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  assert.match(source, /require\(["']\.\/core\/integrations\/firebase-admin["']\)/);
  assert.match(source, /if \(require\.main === module\)[\s\S]*?initializeFirebaseAdmin\(\)/);
  assert.match(source, /firebaseAdmin\.reason !== ["']firebase_admin_not_configured["']/);
});
