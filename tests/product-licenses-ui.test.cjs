"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const SCRIPT = fs.readFileSync(path.join(__dirname, "../assets/product-licenses.js"), "utf8");

function createMarkup() {
  return `<!doctype html><dialog id="authDialog"><section id="productLicenseSection" hidden>
    <form id="productLicenseForm">
      <input id="productLicenseProductId" value="motorboy"><input id="productLicenseLabel">
      <button id="productLicenseSubmit" type="submit">Generate product key</button><p id="productLicenseStatus"></p>
    </form>
    <section id="productLicenseSecretPanel" hidden><input id="productLicenseSecret" type="password"><button id="productLicenseSecretReveal"></button><button id="productLicenseSecretCopy"></button></section>
    <button id="productLicenseRefresh" type="button"></button><ul id="productLicenseList"></ul>
  </section></dialog>`;
}

function waitUntil(predicate, timeoutMs = 1000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (predicate()) return resolve();
      if (Date.now() - started > timeoutMs) return reject(new Error("Timed out waiting for product-license UI"));
      setTimeout(check, 5);
    };
    check();
  });
}

test("product-key manager stays hidden for guests and invited Staff", () => {
  const dom = new JSDOM(createMarkup(), { runScripts: "outside-only", url: "https://studio.example.test/" });
  const { window } = dom;
  let fetchCalls = 0;
  let role = "staff";
  window.MotorBoyAuth = { getProfile: () => role ? ({ role }) : null, async getAccessToken() { return "session-token"; } };
  window.fetch = async () => { fetchCalls += 1; throw new Error("non-Owners must not fetch product keys"); };
  window.eval(SCRIPT);
  assert.equal(window.document.getElementById("productLicenseSection").hidden, true);
  role = "";
  window.dispatchEvent(new window.CustomEvent("motorboy:auth-state", { detail: { role: null } }));
  assert.equal(window.document.getElementById("productLicenseSection").hidden, true);
  assert.equal(fetchCalls, 0);
  dom.window.close();
});

test("verified Owner can generate a key once and access loss clears it from the UI", async () => {
  const dom = new JSDOM(createMarkup(), { runScripts: "outside-only", url: "https://studio.example.test/" });
  const { window } = dom;
  const calls = [];
  let role = "owner";
  const secret = "MBK1-ABCDE-FGHJK-MNPQR-STVWZ-012345";
  window.MotorBoyAuth = {
    getProfile: () => role ? ({ role }) : null,
    async getAccessToken() { return "verified-owner-session"; }
  };
  window.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const action = new URL(String(url), "https://studio.example.test").searchParams.get("action");
    const payload = action === "create"
      ? { ok: true, secret, license: { id: "license-id", status: "unpaired" } }
      : { ok: true, licenses: [] };
    return { ok: true, status: action === "create" ? 201 : 200, async json() { return payload; } };
  };

  window.eval(SCRIPT);
  await waitUntil(() => calls.length === 1);
  assert.equal(window.document.getElementById("productLicenseSection").hidden, false);
  assert.equal(calls[0].options.headers.Authorization, "Bearer verified-owner-session");
  assert.match(calls[0].url, /action=list/);

  window.document.getElementById("productLicenseLabel").value = "Shop tablet 01";
  window.document.getElementById("productLicenseForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await waitUntil(() => !window.document.getElementById("productLicenseSecretPanel").hidden);
  const createCall = calls.find((call) => new URL(call.url, "https://studio.example.test").searchParams.get("action") === "create");
  assert.ok(createCall);
  assert.equal(JSON.parse(createCall.options.body).productId, "motorboy");
  assert.equal(JSON.parse(createCall.options.body).label, "Shop tablet 01");
  assert.equal(window.document.getElementById("productLicenseSecret").value, secret);
  assert.equal(window.document.getElementById("productLicenseSecret").type, "password");
  assert.equal(window.localStorage.length, 0, "raw product keys must not be stored in browser storage");

  role = "";
  window.dispatchEvent(new window.CustomEvent("motorboy:auth-state", { detail: { role: null } }));
  assert.equal(window.document.getElementById("productLicenseSection").hidden, true);
  assert.equal(window.document.getElementById("productLicenseSecretPanel").hidden, true);
  assert.equal(window.document.getElementById("productLicenseSecret").value, "");
  assert.equal(window.document.getElementById("productLicenseList").children.length, 0);
  dom.window.close();
});
