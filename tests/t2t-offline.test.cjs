"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { interpretOffline, extractSlots, missingCriticalSlots } = require("../core/t2t-bot/interpreter");

test("ultrathink produces five local reasoning passes and marks offline primary", () => {
  const result = interpretOffline("Wave 110i ผ้าเบรกหลังดังตอนเบรกแรง", "ultrathink");
  assert.equal(result.online, false);
  assert.equal(result.level, "ultrathink");
  assert.equal(result.interpreter, "local-rule-ultrathink-v1");
  assert.equal(result.trace.length, 6);
  assert.equal(result.onlineFallback.mode, "clarify-compare");
  assert.ok(result.plan.cleanPrompt.includes("ห้ามเดาราคา"));
});

test("repair request without details requests clarification and safe caution", () => {
  const result = interpretOffline("เบรกดัง ซ่อมเท่าไร", "ultrathink");
  assert.equal(result.readiness, "needs_clarification");
  assert.ok(result.missingSlots.includes("vehicle"));
  assert.ok(result.followUpQuestions.length >= 2);
  assert.ok(result.safety.flags.includes("not_a_licensed_mechanical_diagnosis"));
  assert.ok(result.localReply.includes("ดับเครื่อง") || result.localReply.includes("ปลอดภัย"));
});

test("slots capture vehicle, part, symptom, side and urgency", () => {
  const plan = require("../core/clarify/normalizer").analyzeClarify("Wave 110i ผ้าเบรกหลังดังตอนเบรก ด่วนวันนี้");
  const slots = extractSlots(plan);
  assert.ok(slots.vehicle.includes("wave"));
  assert.ok(slots.part.includes("ผ้าเบรก"));
  assert.ok(slots.symptom.includes("ดัง"));
  assert.ok(slots.side.includes("หลัง"));
  assert.ok(slots.urgent.includes("ด่วน") || slots.urgent.includes("วันนี้"));
});

test("greeting reaches a local-ready polite reply without provider data", () => {
  const result = interpretOffline("หวัดดีครับ บ่เป็นไรเจ้า", "ultrathink");
  assert.equal(result.readiness, "local_ready");
  assert.notEqual(result.confidence, "low");
  assert.ok(result.localReply.length > 20);
});

test("level depth controls trace count", () => {
  assert.equal(interpretOffline("เบรกดัง", "fast").trace.length, 1);
  assert.equal(interpretOffline("เบรกดัง", "standard").trace.length, 3);
  assert.equal(interpretOffline("เบรกดัง", "ultrathink").trace.length, 6);
});

test("price question without a subject records a missing critical slot", () => {
  const result = interpretOffline("ราคาเท่าไรบ่", "standard");
  assert.ok(result.missingSlots.includes("price-subject"));
  assert.ok(result.followUpQuestions.some((item) => item.includes("ชิ้นไหน")));
});

test("bare comparison asks for two subjects", () => {
  const result = interpretOffline("อันไหนดีกว่ากันแน่", "ultrathink");
  assert.ok(result.missingSlots.includes("comparison-subjects"));
  assert.ok(result.followUpQuestions.some((item) => item.includes("สองฝั่ง")));
});

test("missingCriticalSlots stays pure and independent of network", () => {
  const slots = { vehicle: [], part: ["ผ้าเบรก"], symptom: ["ดัง"], side: ["หลัง"], entities: [] };
  const missing = missingCriticalSlots("repair", slots);
  assert.ok(missing.includes("vehicle"));
  assert.ok(!missing.includes("part"));
});
