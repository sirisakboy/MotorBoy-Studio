"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const SCRIPT = fs.readFileSync(path.join(__dirname, "../assets/api-tokens.js"), "utf8");

function createMarkup() {
  return `<!doctype html><dialog id="authDialog"><section id="apiTokensSection" hidden>
    <form id="apiTokenForm">
      <input id="apiTokenLabel"><input id="apiTokenRateLimit" value="60">
      <select id="apiTokenExpiry"><option value="30">30</option><option value="90" selected>90</option><option value="180">180</option><option value="365">365</option></select>
      <fieldset id="apiTokenScopeFieldset" disabled><div id="apiTokenScopes"></div></fieldset>
      <button id="apiTokenSubmit" type="submit">Issue token</button><button id="apiTokenCancelEdit" type="button" hidden></button>
      <p id="apiTokenStatus"></p>
    </form>
    <section id="apiTokenSecretPanel" hidden><input id="apiTokenSecret" type="password"><button id="apiTokenSecretReveal"></button><button id="apiTokenSecretCopy"></button></section>
    <button id="apiTokenRefresh" type="button"></button><ul id="apiTokenList"></ul>
  </section></dialog>`;
}

function waitUntil(predicate, timeoutMs = 1000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (predicate()) return resolve();
      if (Date.now() - started > timeoutMs) return reject(new Error("Timed out waiting for the token UI request"));
      setTimeout(check, 5);
    };
    check();
  });
}

test("API token controls remain hidden from guests and unverified users without sending management requests", () => {
  const dom = new JSDOM(createMarkup(), { runScripts: "outside-only", url: "https://studio.example.test/" });
  const { window } = dom;
  let fetchCalls = 0;
  window.MotorBoyAuth = { getProfile: () => null, async getAccessToken() { return "unverified-session"; } };
  window.fetch = async () => { fetchCalls += 1; throw new Error("should not fetch for Staff"); };
  window.eval(SCRIPT);
  assert.equal(window.document.getElementById("apiTokensSection").hidden, true);
  assert.equal(fetchCalls, 0);
  dom.window.close();
});

test("server-verified Staff can manage Studio tokens and loses the view when access is cleared", async () => {
  const dom = new JSDOM(createMarkup(), { runScripts: "outside-only", url: "https://studio.example.test/" });
  const { window } = dom;
  const calls = [];
  let role = "staff";
  window.MotorBoyAuth = {
    getProfile: () => role ? ({ role }) : null,
    async getAccessToken() { return "invited-staff-session"; }
  };
  window.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          ok: true,
          scopes: [{ id: "study.status.read", group: "Study", label: "Read Study status", method: "GET", path: "/api/v1/study/status" }],
          tokens: [{ id: "token-id", label: "Brand backend", tokenPrefix: "mbst_token-id", scopes: ["study.status.read"], expiresAt: "2027-01-01T00:00:00.000Z", rateLimitPerMinute: 30 }]
        };
      }
    };
  };

  window.eval(SCRIPT);
  await waitUntil(() => calls.length === 1 && !window.document.getElementById("apiTokenScopeFieldset").disabled);
  assert.equal(window.document.getElementById("apiTokensSection").hidden, false);
  assert.equal(calls[0].options.headers.Authorization, "Bearer invited-staff-session");
  assert.match(calls[0].url, /action=list/);
  assert.match(window.document.getElementById("apiTokenList").textContent, /Brand backend/);

  role = "";
  window.dispatchEvent(new window.CustomEvent("motorboy:auth-state", { detail: { role: null } }));
  assert.equal(window.document.getElementById("apiTokensSection").hidden, true);
  assert.equal(window.document.getElementById("apiTokenList").children.length, 0);
  assert.equal(window.document.getElementById("apiTokenScopes").children.length, 0);
  assert.equal(calls.length, 1, "clearing access must not issue a follow-up request");
  dom.window.close();
});

test("Owner UI loads scope options, sends the session bearer, and only displays a created secret once", async () => {
  const dom = new JSDOM(createMarkup(), { runScripts: "outside-only", url: "https://studio.example.test/" });
  const { window } = dom;
  const calls = [];
  let createdSecret = "mbst_test-secret-shown-once";
  const scopes = [{
    id: "ai.chat",
    group: "AI",
    label: "AI chat",
    method: "POST",
    path: "/api/v1/ai/chat",
    description: "Scoped chat"
  }];
  window.MotorBoyAuth = { getProfile: () => ({ role: "owner" }), async getAccessToken() { return "owner-session-token"; } };
  window.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const action = new URL(String(url), "https://studio.example.test").searchParams.get("action");
    let payload;
    let status = 200;
    if (action === "create") {
      payload = { ok: true, secret: createdSecret, token: { id: "11111111-1111-4111-8111-111111111111" } };
      status = 201;
    } else {
      payload = { ok: true, scopes, tokens: [] };
    }
    return { ok: true, status, async json() { return payload; } };
  };

  window.eval(SCRIPT);
  await waitUntil(() => calls.length >= 1 && !window.document.getElementById("apiTokenScopeFieldset").disabled);
  assert.equal(window.document.getElementById("apiTokensSection").hidden, false);
  assert.equal(window.document.querySelectorAll("input[data-scope]").length, 1);
  assert.equal(calls[0].options.headers.Authorization, "Bearer owner-session-token");
  assert.equal(window.document.getElementById("apiTokenSecretPanel").hidden, true);

  window.document.getElementById("apiTokenLabel").value = "Brand backend";
  window.document.querySelector("input[data-scope='ai.chat']").checked = true;
  const submit = window.document.getElementById("apiTokenForm");
  submit.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await waitUntil(() => !window.document.getElementById("apiTokenSecretPanel").hidden);

  const createCall = calls.find((call) => new URL(call.url, "https://studio.example.test").searchParams.get("action") === "create");
  assert.ok(createCall);
  assert.equal(createCall.options.method, "POST");
  assert.equal(JSON.parse(createCall.options.body).label, "Brand backend");
  assert.deepEqual(JSON.parse(createCall.options.body).scopes, ["ai.chat"]);
  assert.equal(window.document.getElementById("apiTokenSecret").value, createdSecret);
  assert.equal(window.document.getElementById("apiTokenSecret").type, "password");
  assert.equal(window.localStorage.length, 0, "the raw credential must not be persisted in browser storage");

  const copy = window.document.getElementById("apiTokenSecretCopy");
  copy.click();
  assert.equal(window.document.getElementById("apiTokenStatus").dataset.state, "error", "blocked clipboard falls back to manual copy guidance");

  createdSecret = "";
  dom.window.close();
});
