"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const DOC = fs.readFileSync(path.join(ROOT, "docs/product-license-activation.md"), "utf8");

test("product license guide specifies Keystore identity, proof protocol and indefinite offline verification", () => {
  for (const phrase of [
    "Android Keystore",
    "Invited Staff cannot manage product keys",
    "secp256r1",
    "SHA256withECDSA",
    "motorboy-product-license-activate-v1",
    "motorboy-product-license-check-v1",
    "deviceKeyId",
    "offlineAllowed",
    "requestNonce",
    "pinned public key",
    "no unpair/reset",
    "Revoking a key"
  ]) {
    assert.ok(DOC.includes(phrase), `product license guide should document ${phrase}`);
  }
  assert.match(DOC, /without an expiry/);
  assert.match(DOC, /cannot remotely disable a product that remains offline forever/);
  assert.match(DOC, /without an `Origin` header/);
});

test("Studio shell documents and wires the Product Key Gen manager without an activation login page", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const script = fs.readFileSync(path.join(ROOT, "assets/product-licenses.js"), "utf8");
  assert.match(html, /Product license keys/);
  assert.match(html, /assets\/product-licenses\.js/);
  assert.match(script, /\/api\/product-licenses\?action=/);
  assert.doesNotMatch(html, /productActivation(Login|Lockin)|id="productActivation/);
  assert.doesNotMatch(script, /localStorage\.(setItem|set)\([^)]*(?:secret|license)/i);
});
