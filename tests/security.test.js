"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { safeEqual, bearerToken, parseJsonBody } = require("../api/_lib/security");

test("safeEqual accepts identical tokens", () => {
  assert.equal(safeEqual("secret-token", "secret-token"), true);
});

test("safeEqual rejects missing, different, and differently sized tokens", () => {
  assert.equal(safeEqual("", "secret-token"), false);
  assert.equal(safeEqual("secret", "secret-token"), false);
  assert.equal(safeEqual(null, "secret-token"), false);
});

test("bearerToken accepts a bearer header and rejects other schemes", () => {
  assert.equal(bearerToken({ headers: { authorization: "Bearer abc-123" } }), "abc-123");
  assert.equal(bearerToken({ headers: { authorization: "Basic abc-123" } }), "");
  assert.equal(bearerToken({ headers: {} }), "");
});

test("parseJsonBody rejects arrays and oversized payloads", () => {
  assert.throws(() => parseJsonBody({ body: [] }), /invalid_json_body/);
  assert.throws(() => parseJsonBody({ body: { value: "x".repeat(100) } }, 20), /payload_too_large/);
});

test("parseJsonBody accepts bounded object payloads", () => {
  assert.deepEqual(parseJsonBody({ body: { query: "Wave 125" } }), { query: "Wave 125" });
});
