"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { safeEqual, bearerToken, parseJsonBody } = require("../lib/api/security");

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

const { validateArguments, TOOL_DEFINITIONS } = require("../lib/api/tools");

test("tool registry exposes only strict function schemas", () => {
  assert.equal(TOOL_DEFINITIONS.length, 2);
  assert.ok(TOOL_DEFINITIONS.every((tool) => tool.parameters.additionalProperties === false));
});

test("knowledge search arguments are bounded and normalized", () => {
  assert.deepEqual(
    validateArguments("search_mechanic_knowledge", { query: "  Wave 125  ", limit: 3 }),
    { query: "Wave 125", limit: 3 }
  );
  assert.throws(() => validateArguments("search_mechanic_knowledge", { query: "x", limit: 99 }), /invalid_query|invalid_limit/);
  assert.throws(() => validateArguments("search_mechanic_knowledge", { query: "Wave 125", sql: "DROP TABLE" }), /unknown_tool_argument/);
});

test("knowledge submissions are constrained to drafts and HTTPS sources", () => {
  const valid = validateArguments("submit_knowledge_draft", {
    title: "Wave 125 valve clearance",
    category: "repair",
    content: "ตรวจสอบระยะวาล์วตามคู่มือรุ่นรถและบันทึกผลการตรวจ",
    source_uri: null
  });
  assert.equal(valid.category, "repair");
  assert.throws(() => validateArguments("submit_knowledge_draft", {
    title: "x", category: "repair", content: "too short", source_uri: null
  }), /invalid_title|invalid_content/);
  assert.throws(() => validateArguments("submit_knowledge_draft", {
    title: "Repair note", category: "repair", content: "รายละเอียดขั้นตอนซ่อมที่ยาวเพียงพอ",
    source_uri: "javascript:alert(1)"
  }), /source_uri_must_be_https/);
  assert.throws(() => validateArguments("shell", {}), /tool_not_allowed/);
});
