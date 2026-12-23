"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeNoisyText,
  detectIntent,
  extractEntities,
  buildCleanPrompt,
  analyzeClarify
} = require("../core/clarify/normalizer");
const { cheapLocalAnswer, expensiveAnswer, compareRuns, measureOutput } = require("../core/clarify/adapters");

test("normalizer collapses stutter/fillers and preserves technical identifiers", () => {
  const raw = "เอ่ออออ  เบรกเบิ้ดๆๆ  Wave 110i  ออกตัวช้าาา??  CVT Roller Weight";
  const normalized = normalizeNoisyText(raw);
  assert.ok(!normalized.includes("เอ่ออออ"));
  assert.ok(normalized.includes("Wave 110i"));
  assert.ok(normalized.includes("CVT"));
  assert.ok(normalized.includes("Roller"));
  assert.ok(!normalized.includes("??"));
});

test("intent detection separates repair, comparison and greeting requests", () => {
  assert.equal(detectIntent("ผ้าเบรกหลังหมด ซ่อมเท่าไร").intent, "repair");
  assert.equal(detectIntent("เทียบแท้เทียบกับเทียบ").intent, "comparison");
  assert.equal(detectIntent("หวัดดีครับ บ่เป็นไร").intent, "greeting");
  assert.ok(["repair", "question"].includes(detectIntent("น้ำมันเครื่อง 10W-40 กี่บาท").intent));
});

test("entities keep OEM names, part codes and measurements", () => {
  const entities = extractEntities("เปลี่ยนสายพาน Honda Wave 110i น้ำมัน 10W-40 1.2 L");
  const kinds = Object.fromEntries(entities.map((item) => [item.raw, item.kind]));
  assert.equal(kinds["Honda"], "oem");
  assert.equal(kinds["Wave"], "oem");
  assert.ok(entities.some((item) => item.kind === "measurement"));
});

test("ambiguities flag missing model, missing side, and incomplete comparisons", () => {
  const repair = analyzeClarify("เบรกดังตอนเข้าโค้ง ซ่อมเท่าไร");
  const codes = repair.ambiguities.map((item) => item.code);
  assert.ok(codes.includes("missing_vehicle_or_part"));
  assert.ok(codes.includes("missing_side"));
  const comparison = analyzeClarify("เทียบอันไหนดีกว่า");
  assert.ok(comparison.ambiguities.some((item) => item.code === "comparison_without_two_subjects"));
});

test("clean prompt preserves identifiers and forbids invented diagnosis", () => {
  const plan = analyzeClarify("Wave 110i สตาร์ทติดยาก ราคาเท่าไร");
  const prompt = buildCleanPrompt(plan);
  assert.ok(prompt.includes("Wave 110i"));
  assert.ok(prompt.includes("ห้ามเดาราคา"));
  assert.ok(prompt.includes("เจตนาหลัก:"));
});

test("cheap-local answer stays literal, lists gaps and preserves entities", () => {
  const plan = analyzeClarify("Wave 110i เบรกดังหน้า ซ่อมกี่บาท");
  const answer = cheapLocalAnswer(plan);
  assert.equal(answer.available, true);
  assert.equal(answer.adapter, "cheap-local");
  assert.ok(answer.text.includes("Wave 110i"));
  assert.ok(/ข้อมูล|ไม่พอ|ต้อง/.test(answer.text));
  const metrics = measureOutput(answer, plan);
  assert.ok(metrics.entitiesKept >= 1);
  assert.ok(metrics.unknownRequests >= 0);
});

test("expensive adapter reports unavailable without a key instead of throwing", async () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const result = await expensiveAnswer("prompt");
    assert.equal(result.available, false);
    assert.ok(result.reason);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
});

test("comparison output stays neutral and reports pattern metrics for both sides", () => {
  const plan = analyzeClarify("Wave 110i เบรกดัง ต้องเช็คอะไร");
  const cheap = cheapLocalAnswer(plan);
  const expensive = { adapter: "expensive", available: false, model: null, reason: "no key", text: "", latencyMs: 0 };
  const comparison = compareRuns(plan, cheap, expensive);
  assert.equal(comparison.neutral, true);
  assert.ok(Array.isArray(comparison.observations));
  assert.equal(comparison.metrics.cheap.adapter, "cheap-local");
  assert.equal(comparison.metrics.expensive.adapter, "expensive");
  for (const side of [comparison.metrics.cheap, comparison.metrics.expensive]) {
    assert.ok(Number.isFinite(side.latencyMs));
    assert.ok(Number.isInteger(side.entitiesKept));
    assert.ok(Number.isInteger(side.certaintyClaims));
  }
});
