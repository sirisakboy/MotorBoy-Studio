"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const dropboxApi = require("../core/http/dropbox");
const { createDropboxHandler } = dropboxApi;
const firebaseAdmin = require("../core/integrations/firebase-admin");

const configuredEnv = {
  DROPBOX_APP_KEY: "app-key-do-not-return",
  DROPBOX_APP_SECRET: "app-secret-do-not-return",
  DROPBOX_REFRESH_TOKEN: "refresh-token-do-not-return"
};

test("Firebase owner-token verification fails closed until Admin and owner identity are configured", async () => {
  assert.deepEqual(firebaseAdmin.resolveFirebaseAdminOptions({ FIREBASE_ADMIN_PROJECT_ID: "studio-test" }), {
    ok: true,
    projectId: "studio-test",
    credential: null
  });
  assert.equal(firebaseAdmin.resolveFirebaseAdminOptions({
    FIREBASE_ADMIN_PROJECT_ID: "studio-test",
    FIREBASE_ADMIN_CLIENT_EMAIL: "admin@example.test"
  }).reason, "firebase_admin_credentials_incomplete");
  const serviceAccount = firebaseAdmin.resolveFirebaseAdminOptions({
    FIREBASE_ADMIN_PROJECT_ID: "studio-test",
    FIREBASE_ADMIN_CLIENT_EMAIL: "admin@example.test",
    FIREBASE_ADMIN_PRIVATE_KEY: "line-one\\nline-two"
  });
  assert.equal(serviceAccount.ok, true);
  assert.equal(serviceAccount.credential.privateKey, "line-one\nline-two");

  assert.deepEqual(await firebaseAdmin.verifyFirebaseOwnerToken("", {}), {
    ok: false,
    status: 401,
    reason: "firebase_token_invalid"
  });
  const missingProject = await firebaseAdmin.verifyFirebaseOwnerToken("header.payload.signature", {});
  assert.equal(missingProject.status, 503);
  assert.equal(missingProject.reason, "firebase_admin_not_configured");
  const missingOwner = await firebaseAdmin.verifyFirebaseOwnerToken("header.payload.signature", {
    FIREBASE_ADMIN_PROJECT_ID: "studio-test",
    MOTORBOY_FIREBASE_OWNER_EMAIL: ""
  });
  assert.equal(missingOwner.status, 503);
  assert.equal(missingOwner.reason, "firebase_owner_email_not_configured");
});

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return payload === "" ? "" : JSON.stringify(payload); }
  };
}

async function invoke(handler, {
  method = "GET",
  action = "status",
  path = "",
  token = "owner-id-token",
  body = undefined
} = {}) {
  const query = { action };
  if (path !== undefined) query.path = path;
  const req = {
    method,
    url: `/api/dropbox?action=${encodeURIComponent(action)}`,
    query,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(body !== undefined ? { body } : {})
  };
  const res = {
    headers: {},
    statusCode: 200,
    payload: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
  await handler(req, res);
  return res;
}

function ownerTokenVerifier(token) {
  return token === "owner-id-token"
    ? { ok: true, uid: "owner-uid" }
    : { ok: false, status: 403, reason: "integration_owner_only" };
}

function createDropboxMock() {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url) === "https://api.dropbox.com/oauth2/token") {
      return response({ access_token: "temporary-dropbox-access-token", expires_in: 14400 });
    }
    if (String(url).endsWith("/users/get_current_account")) {
      return response({ name: { display_name: "Sirisak" }, email: "private@example.test" });
    }
    if (String(url).endsWith("/files/list_folder")) {
      const request = JSON.parse(options.body);
      if (request.path === "/Repository Vault") {
        return response({ entries: [{ ".tag": "folder", id: "folder-incoming", name: "Incoming", path_display: "/Repository Vault/Incoming" }], has_more: false, cursor: "root-cursor" });
      }
      if (request.path === "/Repository Vault/Incoming") {
        return response({ entries: [{ ".tag": "file", id: "file-1", name: "MotorBoy-Studio.zip", path_display: "/Repository Vault/Incoming/MotorBoy-Studio.zip", size: 4096, server_modified: "2026-12-02T00:00:00Z" }], has_more: false, cursor: "incoming-cursor" });
      }
      return response({ error_summary: "path/not_found/", error: { path: { ".tag": "not_found" } } }, 409);
    }
    if (String(url).endsWith("/files/upload_session/start")) return response({ session_id: "dropbox-session-123" });
    if (String(url).endsWith("/files/upload_session/append_v2")) return response("");
    if (String(url).endsWith("/files/upload_session/finish")) {
      const args = JSON.parse(options.headers["Dropbox-API-Arg"]);
      return response({
        ".tag": "file",
        id: "uploaded-file-id",
        name: "motorboy.zip",
        path_display: args.commit.path,
        size: 4,
        server_modified: "2026-12-02T00:00:00Z"
      });
    }
    throw new Error(`Unexpected Dropbox request: ${url}`);
  };
  return { calls, fetchImpl };
}

test("Dropbox status is explicit when no server credentials exist and does not request OAuth", async () => {
  let fetchCount = 0;
  const handler = createDropboxHandler({ envProvider: () => ({}), fetchImpl: async () => { fetchCount += 1; } });
  const result = await invoke(handler, { token: "" });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.configured, false);
  assert.equal(result.payload.connected, false);
  assert.equal(result.payload.repositorySync, undefined);
  assert.equal(result.payload.vaultPath, "/Repository Vault");
  assert.equal(fetchCount, 0);
  assert.equal(result.headers["Cache-Control"], "no-store, max-age=0");
});

test("Dropbox file and account data requires verified owner auth before upstream requests", async () => {
  const mock = createDropboxMock();
  const handler = createDropboxHandler({
    envProvider: () => configuredEnv,
    fetchImpl: mock.fetchImpl,
    ownerTokenVerifier
  });
  const result = await invoke(handler, { action: "list", path: "/Repository Vault/Incoming", token: "" });
  assert.equal(result.statusCode, 401);
  assert.equal(result.payload.error, "owner_auth_required");
  assert.equal(result.payload.configured, true);
  assert.equal(mock.calls.length, 0);

  const forbidden = await invoke(handler, { action: "status", token: "not-owner" });
  assert.equal(forbidden.statusCode, 403);
  assert.equal(forbidden.payload.error, "integration_owner_only");
  assert.equal(mock.calls.length, 0);
});

test("Dropbox status and list use server-side refresh tokens and return only scoped metadata", async () => {
  const mock = createDropboxMock();
  const handler = createDropboxHandler({
    envProvider: () => configuredEnv,
    fetchImpl: mock.fetchImpl,
    ownerTokenVerifier
  });
  const status = await invoke(handler, { action: "status" });
  assert.equal(status.statusCode, 200);
  assert.equal(status.payload.connected, true);
  assert.equal(status.payload.appFolderAccess, true);
  assert.equal(status.payload.vaultExists, true);
  assert.equal(status.payload.account.displayName, "Sirisak");
  assert.equal(status.payload.account.email, undefined);
  assert.equal(status.payload.repositorySync, "not-configured");

  const listing = await invoke(handler, { action: "list", path: "/Repository Vault/Incoming" });
  assert.equal(listing.statusCode, 200);
  assert.equal(listing.payload.path, "/Repository Vault/Incoming");
  assert.equal(listing.payload.entries.length, 1);
  assert.deepEqual(listing.payload.entries[0], {
    kind: "file",
    id: "file-1",
    name: "MotorBoy-Studio.zip",
    path: "/Repository Vault/Incoming/MotorBoy-Studio.zip",
    size: 4096,
    modifiedAt: "2026-12-02T00:00:00Z"
  });
  const tokenCalls = mock.calls.filter((call) => call.url.endsWith("/oauth2/token"));
  assert.equal(tokenCalls.length, 1, "the short-lived Dropbox access token is cached server-side");
  const exposed = JSON.stringify([status.payload, listing.payload]);
  assert.doesNotMatch(exposed, /app-key-do-not-return|app-secret-do-not-return|refresh-token-do-not-return|temporary-dropbox-access-token/);
  assert.equal(mock.calls.every((call) => call.options.headers?.Authorization !== "Bearer refresh-token-do-not-return"), true);
});

test("Dropbox path validation cannot escape the Repository Vault app-folder subtree", () => {
  const normalize = dropboxApi.normalizeVaultPath;
  assert.equal(normalize("/Repository Vault/Incoming"), "/Repository Vault/Incoming");
  assert.equal(normalize("/Repository Vault/Incoming/"), "/Repository Vault/Incoming");
  for (const path of ["/", "/Apps", "/DO NOT DELETE ZenGo Backup", "/Repository Vault/../Backups", "/Repository Vault2/Incoming", "/Repository Vault\\Incoming", "/Repository Vault//Incoming"]) {
    assert.equal(normalize(path), null, `${path} must remain outside the allowed namespace`);
  }
});

test("Dropbox archive upload uses bounded chunks and commits only under Incoming after confirmation", async () => {
  const mock = createDropboxMock();
  const handler = createDropboxHandler({
    envProvider: () => configuredEnv,
    fetchImpl: mock.fetchImpl,
    ownerTokenVerifier
  });

  const unconfirmed = await invoke(handler, {
    method: "POST",
    action: "upload-start",
    body: { filename: "motorboy.zip", size: 4, confirmed: false }
  });
  assert.equal(unconfirmed.statusCode, 400);
  assert.equal(unconfirmed.payload.error, "explicit_confirmation_required");
  assert.equal(mock.calls.some((call) => call.url.endsWith("/files/upload_session/start")), false);

  const started = await invoke(handler, {
    method: "POST",
    action: "upload-start",
    body: { filename: "motorboy.zip", size: 4, confirmed: true }
  });
  assert.equal(started.statusCode, 200);
  assert.equal(started.payload.sessionId, "dropbox-session-123");
  assert.equal(started.payload.destinationFolder, "/Repository Vault/Incoming");

  const appended = await invoke(handler, {
    method: "POST",
    action: "upload-append",
    body: { sessionId: started.payload.sessionId, offset: 0, totalSize: 4, data: Buffer.from("abc").toString("base64") }
  });
  assert.equal(appended.statusCode, 200);
  assert.equal(appended.payload.nextOffset, 3);

  const finished = await invoke(handler, {
    method: "POST",
    action: "upload-finish",
    body: { sessionId: started.payload.sessionId, offset: 3, totalSize: 4, data: Buffer.from("d").toString("base64"), filename: "motorboy.zip", confirmed: true }
  });
  assert.equal(finished.statusCode, 200);
  assert.equal(finished.payload.storage, "Dropbox");
  assert.equal(finished.payload.repositorySync, "not-configured");
  assert.equal(finished.payload.path, "/Repository Vault/Incoming/motorboy.zip");
  const finishCall = mock.calls.find((call) => call.url.endsWith("/files/upload_session/finish"));
  const finishArgs = JSON.parse(finishCall.options.headers["Dropbox-API-Arg"]);
  assert.equal(finishArgs.commit.path, "/Repository Vault/Incoming/motorboy.zip");
  assert.equal(finishArgs.commit.mode, "add");
  assert.equal(finishArgs.commit.autorename, true);
  assert.equal(finishArgs.commit.path.startsWith("/DO NOT DELETE"), false);
  assert.equal(JSON.stringify(finished.payload).includes("temporary-dropbox-access-token"), false);
});

test("Dropbox uploads reject unsafe names, oversized files, and paths outside the vault", async () => {
  const mock = createDropboxMock();
  const handler = createDropboxHandler({
    envProvider: () => configuredEnv,
    fetchImpl: mock.fetchImpl,
    ownerTokenVerifier
  });
  const traversalName = await invoke(handler, {
    method: "POST",
    action: "upload-start",
    body: { filename: "../secrets.zip", size: 10, confirmed: true }
  });
  assert.equal(traversalName.statusCode, 400);
  assert.equal(traversalName.payload.error, "archive_filename_required");

  const oversized = await invoke(handler, {
    method: "POST",
    action: "upload-start",
    body: { filename: "big.zip", size: dropboxApi.constants.MAX_UPLOAD_BYTES + 1, confirmed: true }
  });
  assert.equal(oversized.statusCode, 400);
  assert.equal(oversized.payload.error, "invalid_upload_size");

  const badPath = await invoke(handler, { action: "list", path: "/DO NOT DELETE ZenGo Backup" });
  assert.equal(badPath.statusCode, 400);
  assert.equal(badPath.payload.error, "path_outside_vault");
  assert.equal(mock.calls.some((call) => call.url.endsWith("/files/upload_session/start")), false);
});
