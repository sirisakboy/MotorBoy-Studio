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
  assert.equal(TOOL_DEFINITIONS.length, 5);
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

const { authenticate, applyCors } = require("../lib/api/security");

test("authenticate requires the configured server token", () => {
  const previous = process.env.MOTORBOY_TOOL_API_KEY;
  process.env.MOTORBOY_TOOL_API_KEY = "test-secret-value-with-at-least-thirty-two-characters";
  const makeResponse = () => ({
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  });
  const accepted = makeResponse();
  assert.equal(authenticate({ headers: { authorization: "Bearer test-secret-value-with-at-least-thirty-two-characters" } }, accepted), true);
  const rejected = makeResponse();
  assert.equal(authenticate({ headers: { authorization: "Bearer wrong" } }, rejected), false);
  assert.equal(rejected.statusCode, 401);
  if (previous === undefined) delete process.env.MOTORBOY_TOOL_API_KEY;
  else process.env.MOTORBOY_TOOL_API_KEY = previous;
});

test("CORS allows same-origin and rejects unlisted origins", () => {
  const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; } };
  assert.equal(applyCors({
    headers: { origin: "https://studio.example", host: "studio.example", "x-forwarded-proto": "https" }
  }, response), true);
  assert.equal(response.headers["Access-Control-Allow-Origin"], "https://studio.example");
  assert.equal(applyCors({
    headers: { origin: "https://evil.example", host: "studio.example", "x-forwarded-proto": "https" }
  }, response), false);
});

test("knowledge review uses a separate administrative secret", () => {
  const previous = process.env.MOTORBOY_KNOWLEDGE_REVIEW_KEY;
  process.env.MOTORBOY_KNOWLEDGE_REVIEW_KEY = "review-only-secret-with-more-than-thirty-two-characters";
  const response = {
    statusCode: 200,
    setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  assert.equal(
    authenticate({ headers: { authorization: "Bearer review-only-secret-with-more-than-thirty-two-characters" } }, response, "MOTORBOY_KNOWLEDGE_REVIEW_KEY"),
    true
  );
  if (previous === undefined) delete process.env.MOTORBOY_KNOWLEDGE_REVIEW_KEY;
  else process.env.MOTORBOY_KNOWLEDGE_REVIEW_KEY = previous;
});

test("GitHub code tools are restricted to safe rcmb-shop file operations", () => {
  assert.deepEqual(validateArguments("github_list_files", { path_prefix: "src/", limit: 20 }), { path_prefix: "src/", limit: 20 });
  assert.deepEqual(validateArguments("github_read_file", { path: "src/App.tsx" }), { path: "src/App.tsx" });
  const write = validateArguments("github_write_file", {
    path: "src/example.ts",
    content: "export const value = 1;",
    message: "fix: add example value",
    expected_sha: null
  });
  assert.equal(write.expected_sha, null);
  assert.throws(() => validateArguments("github_write_file", {
    path: ".github/workflows/ci.yml", content: "on: push", message: "fix: change ci config", expected_sha: null
  }), /protected_repo_path/);
  assert.throws(() => validateArguments("github_write_file", {
    path: "wrangler.jsonc", content: "{}", message: "fix: deployment config", expected_sha: null
  }), /protected_repo_path/);
  assert.throws(() => validateArguments("github_read_file", { path: "../secrets.txt" }), /invalid_repo_path/);
  assert.throws(() => validateArguments("github_write_file", {
    path: "src/example.ts", content: "x", message: "short", expected_sha: null
  }), /invalid_commit_message/);
});
