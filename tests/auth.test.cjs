"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAuthHandler } = require("../core/http/auth");
const { JSDOM } = require("jsdom");
const fs = require("node:fs");
const path = require("node:path");
const AUTH_FRONTEND = fs.readFileSync(path.join(__dirname, "../assets/auth.js"), "utf8");
const {
  getSupabaseAuthConfig,
  resolveMotorBoyRole,
  verifySupabaseAccessToken
} = require("../core/auth/supabase");

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "22222222-2222-4222-8222-222222222222";
const INVITED_ID = "33333333-3333-4333-8333-333333333333";
const env = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "public-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "server-service-role-never-return-this",
  MOTORBOY_SITE_URL: "https://motorboy-studio-console.vercel.app",
  MOTORBOY_OWNER_EMAILS: "owner@example.test"
};

function response(payload, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async text() { return payload === "" ? "" : JSON.stringify(payload); }
  };
}

async function invoke(handler, { method = "GET", action = "config", token = "", body } = {}) {
  const req = {
    method,
    url: `/api/auth?action=${encodeURIComponent(action)}`,
    query: { action },
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(body === undefined ? {} : { body })
  };
  const res = {
    headers: {},
    statusCode: 200,
    payload: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end(value) { this.body = value; }
  };
  await handler(req, res);
  return res;
}

function createSupabaseMock() {
  const calls = [];
  const users = {
    "owner-access-token": { id: OWNER_ID, email: "owner@example.test", app_metadata: {}, user_metadata: { motorboy_role: "staff" } },
    "staff-access-token": { id: STAFF_ID, email: "staff@example.test", app_metadata: { motorboy_role: "staff" }, user_metadata: { motorboy_role: "owner" } },
    "uninvited-access-token": { id: INVITED_ID, email: "new@example.test", app_metadata: {}, user_metadata: { motorboy_role: "owner" } }
  };
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed.href, options });
    if (parsed.pathname === "/auth/v1/user") {
      const token = String(options.headers?.Authorization || "").replace(/^Bearer\s+/, "");
      return users[token] ? response(users[token]) : response({ message: "invalid token" }, 401);
    }
    if (parsed.pathname === "/auth/v1/invite") {
      return response({
        id: "44444444-4444-4444-8444-444444444444",
        email: JSON.parse(options.body).email,
        app_metadata: { provider: "email", providers: ["email"] }
      });
    }
    if (parsed.pathname === "/auth/v1/admin/users/44444444-4444-4444-8444-444444444444" && options.method === "PUT") {
      return response({
        id: "44444444-4444-4444-8444-444444444444",
        email: "newstaff@example.test",
        app_metadata: JSON.parse(options.body).app_metadata
      });
    }
    if (parsed.pathname === "/auth/v1/admin/users/44444444-4444-4444-8444-444444444444" && options.method === "DELETE") return response("");
    throw new Error(`Unexpected Supabase request ${parsed.href}`);
  };
  return { calls, fetchImpl };
}

test("public auth config exposes only the publishable key and uses a fixed HTTPS callback", async () => {
  const mock = createSupabaseMock();
  const handler = createAuthHandler({ envProvider: () => env, fetchImpl: mock.fetchImpl });
  const result = await invoke(handler);
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.configured, true);
  assert.equal(result.payload.inviteOnly, true);
  assert.equal(result.payload.callbackUrl, "https://motorboy-studio-console.vercel.app/auth/supabase/callback");
  assert.equal(result.payload.publishableKey, "public-anon-key");
  assert.doesNotMatch(JSON.stringify(result.payload), /server-service-role-never-return-this/);
  assert.equal(mock.calls.length, 0);
});

test("server-authoritative role resolution ignores editable user metadata", () => {
  assert.equal(resolveMotorBoyRole({ email: "OWNER@example.test", user_metadata: { motorboy_role: "staff" } }, env), "owner");
  assert.equal(resolveMotorBoyRole({ email: "staff@example.test", app_metadata: { motorboy_role: "staff" }, user_metadata: { motorboy_role: "owner" } }, env), "staff");
  assert.equal(resolveMotorBoyRole({ email: "new@example.test", app_metadata: {}, user_metadata: { motorboy_role: "owner" } }, env), null);
  assert.equal(getSupabaseAuthConfig({ SUPABASE_URL: "http://attacker.example", SUPABASE_ANON_KEY: "x" }).configured, false);
});

test("session endpoint validates the Supabase access token and returns Owner/Staff roles", async () => {
  const mock = createSupabaseMock();
  const handler = createAuthHandler({ envProvider: () => env, fetchImpl: mock.fetchImpl });
  const owner = await invoke(handler, { action: "session", token: "owner-access-token" });
  const staff = await invoke(handler, { action: "session", token: "staff-access-token" });
  const missing = await invoke(handler, { action: "session" });
  const uninvited = await invoke(handler, { action: "session", token: "uninvited-access-token" });
  assert.equal(owner.statusCode, 200);
  assert.deepEqual(owner.payload.user, { id: OWNER_ID, email: "owner@example.test", role: "owner" });
  assert.equal(staff.statusCode, 200);
  assert.equal(staff.payload.user.role, "staff");
  assert.equal(missing.statusCode, 401);
  assert.equal(uninvited.statusCode, 403);
  assert.equal(uninvited.payload.error, "invite_required");
  assert.ok(mock.calls.filter((call) => call.url.endsWith("/auth/v1/user")).every((call) => call.options.headers.apikey === env.SUPABASE_ANON_KEY));
});

test("only a verified Owner can invite; server assigns Staff in protected app_metadata", async () => {
  const mock = createSupabaseMock();
  const handler = createAuthHandler({ envProvider: () => env, fetchImpl: mock.fetchImpl });
  const forbidden = await invoke(handler, { action: "invite", method: "POST", token: "staff-access-token", body: { email: "newstaff@example.test", role: "owner" } });
  assert.equal(forbidden.statusCode, 403);
  assert.equal(mock.calls.some((call) => call.url.includes("/auth/v1/invite")), false);

  const invited = await invoke(handler, { action: "invite", method: "POST", token: "owner-access-token", body: { email: "NewStaff@example.test", role: "owner" } });
  assert.equal(invited.statusCode, 201);
  assert.deepEqual(invited.payload.user, { id: "44444444-4444-4444-8444-444444444444", email: "newstaff@example.test", role: "staff" });
  const adminCalls = mock.calls.filter((call) => call.url.includes("/auth/v1/invite") || call.options.method === "PUT");
  assert.equal(adminCalls.length, 2);
  assert.ok(adminCalls.every((call) => call.options.headers.Authorization === `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`));
  const inviteCall = adminCalls.find((call) => new URL(call.url).pathname === "/auth/v1/invite");
  assert.equal(new URL(inviteCall.url).searchParams.get("redirect_to"), "https://motorboy-studio-console.vercel.app/auth/supabase/callback");
  const roleUpdate = JSON.parse(adminCalls.find((call) => call.options.method === "PUT").options.body);
  assert.equal(roleUpdate.app_metadata.motorboy_role, "staff");
  assert.doesNotMatch(JSON.stringify(invited.payload), /server-service-role-never-return-this/);
});

test("invalid tokens and invalid invites fail closed without changing user role", async () => {
  const mock = createSupabaseMock();
  const handler = createAuthHandler({ envProvider: () => env, fetchImpl: mock.fetchImpl });
  const badToken = await invoke(handler, { action: "invite", method: "POST", token: "bogus", body: { email: "staff2@example.test" } });
  const badEmail = await invoke(handler, { action: "invite", method: "POST", token: "owner-access-token", body: { email: "not an email" } });
  const ownerEmail = await invoke(handler, { action: "invite", method: "POST", token: "owner-access-token", body: { email: "OWNER@example.test" } });
  const tooLarge = await invoke(handler, { action: "invite", method: "POST", token: "owner-access-token", body: { email: "staff2@example.test", note: "x".repeat(20 * 1024) } });
  const nullBody = await invoke(handler, { action: "invite", method: "POST", token: "owner-access-token", body: null });
  assert.equal(badToken.statusCode, 401);
  assert.equal(badEmail.statusCode, 400);
  assert.equal(ownerEmail.statusCode, 400);
  assert.equal(tooLarge.statusCode, 413);
  assert.equal(nullBody.statusCode, 400);
  assert.equal(mock.calls.some((call) => call.url.includes("/auth/v1/invite")), false);
});

test("Supabase user verification fails closed when the Auth API is unavailable", async () => {
  const result = await verifySupabaseAccessToken("some-token", env, async () => { throw new Error("network down"); });
  assert.deepEqual(result, { ok: false, status: 503, reason: "auth_service_unavailable" });
});

test("email callback opens the account dialog and presents link errors to the returning user", async () => {
  const dom = new JSDOM(`<!doctype html><dialog id="authDialog"><p id="authStatus"></p><p id="authInviteStatus"></p><button id="authOpen"></button><section id="authSignedOut"></section><section id="authSignedIn"></section><section id="authInviteSection"></section></dialog>`, {
    url: "https://motorboy-studio-console.vercel.app/auth/supabase/callback?error=access_denied",
    runScripts: "outside-only"
  });
  const { window } = dom;
  const dialog = window.document.getElementById("authDialog");
  dialog.showModal = function showModal() { this.setAttribute("open", ""); };
  window.fetch = async (url) => ({
    ok: true,
    async json() {
      if (String(url).includes("/api/auth?action=config")) {
        return {
          ok: true,
          configured: true,
          supabaseUrl: "https://project.supabase.co",
          publishableKey: "public-key",
          callbackUrl: "https://motorboy-studio-console.vercel.app/auth/supabase/callback"
        };
      }
      return { ok: true, configured: false };
    }
  });
  window.MotorBoySupabaseSdk = {
    createClient() {
      return {
        auth: {
          onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
          async getSession() { return { data: { session: null }, error: null }; }
        }
      };
    }
  };
  try {
    window.eval(AUTH_FRONTEND);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(dialog.open, true);
    assert.match(window.document.getElementById("authStatus").textContent, /email link could not be completed/i);
  } finally {
    window.close();
  }
});

test("role UI uses only the server-verified account role, never client metadata", async () => {
  const dom = new JSDOM(`<!doctype html>
    <dialog id="authDialog"><p id="authStatus"></p><p id="authInviteStatus"></p>
      <button id="authOpen"></button><button id="authClose"></button><section id="authSignedOut"></section>
      <section id="authSignedIn"><span id="authUserEmail"></span><span id="authUserRole"></span></section>
      <section id="authInviteSection" hidden></section></dialog>
    <button id="motherRoleStatus" data-state="guest"><b id="motherRoleLabel">GUEST</b></button>
    <dd id="systemRole" data-state="guest"></dd><strong id="operatorName"></strong>
    <small id="operatorRole"></small><span id="operatorSecureMark"></span>`, {
    url: "https://motorboy-studio-console.vercel.app/",
    runScripts: "outside-only"
  });
  const { window } = dom;
  const dialog = window.document.getElementById("authDialog");
  dialog.showModal = function showModal() { this.setAttribute("open", ""); };
  let serverProfile = { email: "staff@example.test", role: "staff" };
  window.fetch = async (url) => {
    const address = String(url);
    if (address.includes("/api/auth?action=config")) {
      return { ok: true, async json() { return {
        ok: true,
        configured: true,
        supabaseUrl: "https://project.supabase.co",
        publishableKey: "public-key",
        callbackUrl: "https://motorboy-studio-console.vercel.app/auth/supabase/callback"
      }; } };
    }
    if (address.includes("/api/auth?action=session")) {
      return { ok: true, async json() { return { ok: true, user: serverProfile }; } };
    }
    return { ok: true, async json() { return { ok: true, configured: false }; } };
  };
  window.MotorBoySupabaseSdk = {
    createClient() {
      return { auth: {
        onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
        async getSession() {
          return { data: { session: {
            access_token: "valid-session-token",
            user: { email: "staff@example.test", user_metadata: { motorboy_role: "owner" } }
          } }, error: null };
        }
      } };
    }
  };
  try {
    window.eval(AUTH_FRONTEND);
    assert.equal(window.document.getElementById("motherRoleLabel").textContent, "GUEST");
    window.document.getElementById("motherRoleStatus").click();
    for (let attempt = 0; attempt < 20 && window.MotorBoyAuth.getProfile()?.role !== "staff"; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(window.MotorBoyAuth.getProfile()?.role, "staff");
    assert.equal(window.document.getElementById("motherRoleLabel").textContent, "STAFF");
    assert.equal(window.document.getElementById("motherRoleStatus").dataset.state, "staff");
    assert.equal(window.document.getElementById("systemRole").textContent, "Staff · verified by server");
    assert.equal(window.document.getElementById("operatorName").textContent, "Staff account");
    assert.equal(window.document.getElementById("authUserRole").textContent, "STAFF");
    assert.equal(window.document.getElementById("authInviteSection").hidden, true);
    assert.equal(window.document.getElementById("authOpen").textContent, "Staff");

    serverProfile = { email: "owner@example.test", role: "owner" };
    await window.MotorBoyAuth.refresh();
    assert.equal(window.document.getElementById("motherRoleLabel").textContent, "OWNER");
    assert.equal(window.document.getElementById("motherRoleStatus").dataset.state, "owner");
    assert.equal(window.document.getElementById("systemRole").textContent, "Owner · verified by server");
    assert.equal(window.document.getElementById("authInviteSection").hidden, false);
    assert.equal(window.document.getElementById("authOpen").textContent, "Owner");
  } finally {
    window.close();
  }
});

test("Supabase browser SDK is fetched same-origin only when sign-in is opened", async () => {
  const dom = new JSDOM(`<!doctype html><dialog id="authDialog"><p id="authStatus"></p><p id="authInviteStatus"></p><button id="authOpen"></button><section id="authSignedOut"></section><section id="authSignedIn"></section><section id="authInviteSection"></section><button id="authSendLink"></button></dialog>`, {
    url: "https://motorboy-studio-console.vercel.app/",
    runScripts: "outside-only"
  });
  const { window } = dom;
  const dialog = window.document.getElementById("authDialog");
  dialog.showModal = function showModal() { this.setAttribute("open", ""); };
  const authConfigCalls = [];
  const sdkScripts = [];
  let clientCreations = 0;
  window.fetch = async (url) => {
    if (String(url).includes("/api/auth?action=config")) {
      authConfigCalls.push(String(url));
      return { ok: true, async json() { return {
        ok: true,
        configured: true,
        supabaseUrl: "https://project.supabase.co",
        publishableKey: "public-key",
        callbackUrl: "https://motorboy-studio-console.vercel.app/auth/supabase/callback"
      }; } };
    }
    return { ok: true, async json() { return { ok: true, configured: false }; } };
  };
  const append = window.document.head.append.bind(window.document.head);
  window.document.head.append = (...nodes) => {
    append(...nodes);
    for (const node of nodes) {
      if (node.tagName !== "SCRIPT" || !node.src.endsWith("/assets/supabase-client.js")) continue;
      sdkScripts.push(node.src);
      window.MotorBoySupabaseSdk = {
        createClient() {
          clientCreations += 1;
          return { auth: {
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async getSession() { return { data: { session: null }, error: null }; }
          } };
        }
      };
      queueMicrotask(() => node.onload?.());
    }
  };
  try {
    window.eval(AUTH_FRONTEND);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(authConfigCalls.length, 0, "normal local workspace startup should not initialize account code");
    assert.equal(sdkScripts.length, 0);
    window.document.getElementById("authOpen").click();
    for (let attempt = 0; attempt < 10 && clientCreations === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(dialog.open, true);
    assert.equal(authConfigCalls.length, 1);
    assert.equal(clientCreations, 1);
    assert.equal(sdkScripts.length, 1);
    assert.equal(sdkScripts[0], "https://motorboy-studio-console.vercel.app/assets/supabase-client.js");
    assert.equal(window.document.getElementById("authSendLink").disabled, false);
  } finally {
    window.close();
  }
});

test("frontend uses PKCE, suppresses account creation, and offers no client-side role selector", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const frontend = fs.readFileSync(path.join(__dirname, "../assets/auth.js"), "utf8");
  assert.match(frontend, /flowType:\s*"pkce"/);
  assert.match(frontend, /shouldCreateUser:\s*false/);
  assert.match(frontend, /emailRedirectTo:\s*state\.config\.callbackUrl/);
  assert.match(frontend, /script\.src = "\/assets\/supabase-client\.js"/);
  assert.doesNotMatch(html, /<script src="\.\/assets\/supabase-client\.js"/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "../sw.js"), "utf8"), /supabase-client\.js/);
  assert.match(html, /Invite-only access/);
  const authDialogStart = html.indexOf('<dialog class="dialog auth-dialog"');
  const authDialogEnd = html.indexOf("</dialog>", authDialogStart);
  assert.ok(authDialogStart >= 0 && authDialogEnd > authDialogStart);
  const authDialogHtml = html.slice(authDialogStart, authDialogEnd);
  const selects = authDialogHtml.match(/<select\b[^>]*>/gi) || [];
  assert.deepEqual(selects, ['<select id="apiTokenExpiry">'], "only token expiry is selectable; no client-side role selector is exposed");
  assert.match(html, /id="authInviteSection" hidden/);
});
