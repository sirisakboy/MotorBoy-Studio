"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { TOOL_DEFINITIONS, executeTool } = require("../core/agent/tools");

test("agent exposes only bounded read-only tool definitions", () => {
  assert.deepEqual(TOOL_DEFINITIONS.map((tool) => tool.function.name), [
    "dtc_lookup",
    "vin_inspect",
    "json_validate",
    "text_encode",
    "sha256_checksum",
    "catalog_health"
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
