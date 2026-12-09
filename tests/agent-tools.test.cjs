"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { TOOL_DEFINITIONS, executeTool } = require("../core/agent/tools");

test("agent exposes only bounded allowlisted tool definitions", () => {
  assert.deepEqual(TOOL_DEFINITIONS.map((tool) => tool.function.name), [
    "dtc_lookup",
    "vin_inspect",
    "json_validate",
    "text_encode",
    "sha256_checksum",
    "catalog_health",
    "javascript_execute",
    "typescript_execute"
  ]);
  for (const tool of TOOL_DEFINITIONS) {
    assert.equal(tool.type, "function");
    assert.equal(tool.function.parameters.additionalProperties, false);
    assert.doesNotMatch(JSON.stringify(tool), /shell|password|secret|token|apiKey/i);
  }
});

test("DTC and VIN tools return structured preliminary results", () => {
  const dtc = executeTool("dtc_lookup", { code: "p0300" });
  assert.equal(dtc.ok, true);
  assert.equal(dtc.found, true);
  assert.equal(dtc.system, "Ignition / Misfire");
  assert.equal(executeTool("dtc_lookup", { code: "bad" }).ok, false);

  const vin = executeTool("vin_inspect", { vin: "1HGCM82633A004352" });
  assert.equal(vin.ok, true);
  assert.equal(vin.wmi, "1HG");
  assert.equal(vin.checkDigit.valid, true);
  assert.equal(vin.modelYearCandidates[0], 2003);
  assert.equal(executeTool("vin_inspect", { vin: "1HGCM82633A00435X" }).checkDigit.valid, false);
});

test("JSON, encoder, and checksum tools handle UTF-8 without code execution", () => {
  assert.deepEqual(executeTool("json_validate", { source: "{\"a\":1}" }), { ok: true, valid: true });
  assert.equal(executeTool("json_validate", { source: "{bad" }).valid, false);
  assert.equal(executeTool("json_validate", { source: "x".repeat(100_001) }).ok, false);

  const encoded = executeTool("text_encode", { text: "งานซ่อม 1042", operation: "base64-encode" });
  assert.equal(encoded.ok, true);
  const decoded = executeTool("text_encode", { text: encoded.result, operation: "base64-decode" });
  assert.equal(decoded.result, "งานซ่อม 1042");
  assert.equal(executeTool("text_encode", { text: "%%", operation: "url-decode" }).ok, false);

  const expected = crypto.createHash("sha256").update("MotorBoy Studio", "utf8").digest("hex");
  assert.deepEqual(executeTool("sha256_checksum", { text: "MotorBoy Studio" }), {
    ok: true,
    algorithm: "SHA-256",
    digest: expected
  });
});

test("catalog health detects duplicates and missing metadata", () => {
  const result = executeTool("catalog_health", {
    repositories: [
      { id: "a", name: "motorboy/a", category: "workshop", subcategory: "Service", core: "antiX-core" },
      { id: "b", name: "motorboy/a", category: "developer", subcategory: "API", core: "antiX-core" },
      { id: "", name: "", category: "ai", subcategory: "", core: "" }
    ]
  });
  assert.equal(result.ok, true);
  assert.equal(result.total, 3);
  assert.equal(result.duplicateNames, 1);
  assert.equal(result.invalid, 1);
  assert.deepEqual(result.categories, { workshop: 1, developer: 1, ai: 1 });
});

test("unknown tools and invalid arguments fail closed", () => {
  assert.deepEqual(executeTool("shell_exec", { command: "whoami" }), { ok: false, error: "tool_not_allowlisted" });
  assert.deepEqual(executeTool("sha256_checksum", null), { ok: false, error: "tool_arguments_invalid" });
});

test("JavaScript and TypeScript execute in a bounded QuickJS isolate without host access", async () => {
  const js = await executeTool("javascript_execute", {
    source: "const values = [6, 7]; console.log('product', values[0] * values[1]); values[0] * values[1];"
  });
  assert.equal(js.ok, true);
  assert.equal(js.result, 42);
  assert.deepEqual(js.logs, ["product 42"]);
  assert.deepEqual(js.limits, { timeoutMs: 500, memoryBytes: 16 * 1024 * 1024, sourceBytes: 92 });

  const ts = await executeTool("typescript_execute", {
    source: "type Job = { amount: number }; const jobs: Job[] = [{ amount: 20 }, { amount: 22 }]; const total: number = jobs.reduce((sum, job) => sum + job.amount, 0); console.log('jobs', jobs.length); total;"
  });
  assert.equal(ts.ok, true);
  assert.equal(ts.result, 42);
  assert.deepEqual(ts.logs, ["jobs 2"]);

  const globals = await executeTool("javascript_execute", {
    source: "[typeof process, typeof require, typeof fetch, typeof window, typeof indexedDB, typeof Buffer]"
  });
  assert.equal(globals.ok, true);
  assert.deepEqual(globals.result, ["undefined", "undefined", "undefined", "undefined", "undefined", "undefined"]);

  const escapeAttempt = await executeTool("javascript_execute", {
    source: "this.constructor.constructor(\"return typeof process\")()"
  });
  assert.equal(escapeAttempt.ok, true);
  assert.equal(escapeAttempt.result, "undefined");

  const noisy = await executeTool("javascript_execute", {
    source: "for (let i = 0; i < 200; i++) console.log('x'.repeat(500)); 'done';"
  });
  assert.equal(noisy.ok, true);
  assert.equal(noisy.outputTruncated, true);
  assert.ok(noisy.logs.join("\n").length <= 20_000);
});

test("code execution fails closed on syntax, memory, and time limits", async () => {
  const syntax = await executeTool("javascript_execute", { source: "const = ;" });
  assert.equal(syntax.ok, false);
  assert.equal(syntax.error, "code_runtime_error");

  const memory = await executeTool("javascript_execute", { source: "new Array(1000000000).fill(1)" });
  assert.equal(memory.ok, false);
  assert.equal(memory.error, "code_runtime_error");
  assert.match(memory.message, /out of memory/i);

  const timeout = await executeTool("javascript_execute", { source: "while (true) {}" });
  assert.equal(timeout.ok, false);
  assert.equal(timeout.error, "execution_limit_exceeded");

  const asyncTimeout = await executeTool("javascript_execute", {
    source: "Promise.resolve().then(() => { while (true) {} }); 1"
  });
  assert.equal(asyncTimeout.ok, false);
  assert.equal(asyncTimeout.error, "execution_limit_exceeded");

  const asyncLogs = await executeTool("javascript_execute", {
    source: "Promise.resolve().then(() => console.log('queued')); 1"
  });
  assert.equal(asyncLogs.ok, true);
  assert.deepEqual(asyncLogs.logs, ["queued"]);

  const tooLarge = await executeTool("javascript_execute", { source: "x".repeat(20_001) });
  assert.deepEqual(tooLarge, { ok: false, error: "source_invalid_or_too_large" });
  const badTs = await executeTool("typescript_execute", { source: "const x: = ;" });
  assert.equal(badTs.ok, false);
  assert.equal(badTs.error, "typescript_transpile_failed");
});

test("sandbox truncates oversized results and caps console output without host handles", async () => {
  const longResult = await executeTool("javascript_execute", {
    source: "'ก'.repeat(25000)"
  });
  assert.equal(longResult.ok, true);
  assert.equal(longResult.result.length, 20_000);
  assert.equal(longResult.resultTruncated, true);

  const manyLogs = await executeTool("javascript_execute", {
    source: "for (let i = 0; i < 120; i++) console.log(i); 'done';"
  });
  assert.equal(manyLogs.ok, true);
  assert.equal(manyLogs.logs.length, 100);
  assert.equal(manyLogs.outputTruncated, true);
  assert.equal(manyLogs.result, "done");
});

test("sandbox settles async results and rejections without disposing live promise handles", async () => {
  const asyncResult = await executeTool("javascript_execute", {
    source: "(async () => 6 * 7)()"
  });
  assert.equal(asyncResult.ok, true);
  assert.equal(asyncResult.result, 42);

  const promiseChain = await executeTool("javascript_execute", {
    source: "Promise.resolve(6).then((value) => value * 7)"
  });
  assert.equal(promiseChain.ok, true);
  assert.equal(promiseChain.result, 42);

  const rejected = await executeTool("javascript_execute", {
    source: "Promise.resolve().then(() => { throw new Error('async boom'); })"
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, "code_runtime_error");
  assert.match(rejected.message, /async boom/);
  assert.doesNotMatch(rejected.message, /Lifetime not alive/);

  const neverSettles = await executeTool("javascript_execute", {
    source: "new Promise(() => {})"
  });
  assert.equal(neverSettles.ok, false);
  assert.equal(neverSettles.error, "code_runtime_error");
  assert.match(neverSettles.message, /did not settle/);

  const lookAlike = await executeTool("javascript_execute", {
    source: "({ type: 'fulfilled', value: 42 })"
  });
  assert.equal(lookAlike.ok, true);
  assert.deepEqual(lookAlike.result, { type: "fulfilled", value: 42 });
});
