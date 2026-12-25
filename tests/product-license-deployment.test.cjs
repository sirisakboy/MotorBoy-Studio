"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
const rewrites = new Map(vercel.rewrites.map((rewrite) => [rewrite.source, rewrite.destination]));

test("Vercel routes Studio Auth, API tokens, Product Keys, and the separately scoped gateway", () => {
  assert.equal(rewrites.get("/api/auth"), "/api/catalog?route=auth");
  assert.equal(rewrites.get("/api/api-tokens"), "/api/catalog?route=api-tokens");
  assert.equal(rewrites.get("/api/product-licenses"), "/api/catalog?route=product-license-admin");
  assert.equal(rewrites.get("/api/product-license/activate"), "/api/catalog?route=product-license-api&path=/api/product-license/activate");
  assert.equal(rewrites.get("/api/product-license/check"), "/api/catalog?route=product-license-api&path=/api/product-license/check");
  assert.equal(rewrites.get("/api/v1"), "/api/catalog?route=integration-api&path=/api/v1");
  assert.equal(rewrites.get("/api/v1/:path*"), "/api/catalog?route=integration-api&path=/api/v1/:path*");
  assert.equal(rewrites.get("/auth/supabase/callback"), "/index.html");

  // Product Auth uses its own callback path; existing Git OAuth routing remains intact.
  assert.equal(rewrites.get("/auth/callback"), "/api/catalog?route=oauth&path=/auth/callback");
  assert.equal(rewrites.get("/api/auth/github/url"), "/api/catalog?route=oauth&path=/api/auth/github/url");

  const globalHeaders = vercel.headers.find((rule) => rule.source === "/(.*)").headers;
  const csp = globalHeaders.find((header) => header.key === "Content-Security-Policy").value;
  assert.match(csp, /https:\/\/\*\.supabase\.co/);
  assert.match(csp, /wss:\/\/\*\.supabase\.co/);
  assert.match(csp, /https:\/\/firestore\.googleapis\.com/, "existing Firebase configuration is preserved");
});

test("local server exposes the Product License/Auth routes and protects only the fixed API-token paths", async () => {
  const app = require("../server.js");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const auth = await fetch(`${base}/api/auth?action=config`);
    assert.equal(auth.status, 200);
    assert.equal((await auth.json()).inviteOnly, true);

    const callback = await fetch(`${base}/auth/supabase/callback`);
    assert.equal(callback.status, 200);
    assert.match(await callback.text(), /id="authDialog"/);

    const activation = await fetch(`${base}/api/product-license/activate`);
    assert.equal(activation.status, 405, "the activation endpoint is mounted and accepts POST only");

    const scoped = await fetch(`${base}/api/v1/study/status`);
    assert.equal(scoped.status, 401, "the managed gateway rejects requests without a Bearer token");
    const unknown = await fetch(`${base}/api/v1/health`);
    assert.equal(unknown.status, 404, "the gateway exposes only its explicit route catalog");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
