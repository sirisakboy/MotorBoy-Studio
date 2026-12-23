"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

test("server module boots without missing-module crashes and exposes an Express app", () => {
  // require("./server.js") must not throw MODULE_NOT_FOUND. The listen() call is
  // guarded by require.main === module, so importing in tests never opens a port.
  const app = require("../server.js");
  assert.equal(typeof app, "function", "server.js must export an Express application");
  assert.equal(typeof app.handle, "function", "exported app must expose an Express handler");
  assert.equal(typeof app.listen, "function", "exported app must expose listen for local boot");
});
