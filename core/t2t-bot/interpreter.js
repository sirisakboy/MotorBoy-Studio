"use strict";

// Offline-first T2T interpreter ("T2T Bot Offline").
// This is the primary local path: no network, no model token. It interprets
// shaky input through deterministic ultrathink passes, fills slots, emits a
// safe conservative local reply, and keeps the online Clarify-Then-Compare
// mode as an explicit fallback rather than the default.

const { analyzeClarify } = require("../clarify/normalizer");

const LEVELS = Object.freeze({ fast: 1, standard: 2, ultrathink: 3 });

const VEHICLE_KEYWORDS = [
  "wave", "sonic", "spark", "click", "msx", "raider", "dream", "pcx", "nmax",
  "zoomer", "dash", "smash", "fin", "leo", "honda", "yamaha", "suzuki", "kawasaki"
];
const PART_KEYWORDS = [
  "ผ้าเบรก", "เบรก", "คลัช", "คลัตช์", "โซ่", "สเตอร์", "สปรอกเก็ต", "ยางนอก", "ยางใน", "ยาง",
  "แบตเตอรี่", "หัวเทียน", "คาร์บู", "คาร์บิวเรเตอร์", "ท่อ", "เครื่องยนต์", "น้ำมันเครื่อง",
  "น้ำมัน", "สายพาน", "เกียร์", "คันเกียร์", "ไมล์", "ไฟเลี้ยว", "ล้อ", "ซีล", "ปั้มน้ำมัน"
];
const SYMPTOM_KEYWORDS = [
  ["ดัง", "noisy"], ["ดับ", "stalls"], ["ช้า", "slow-response"], ["รั่ว", "leak"],
  ["ร้อน", "overheating"], ["ไม่ติด", "no-start"], ["สตาร์ทไม่ติด", "no-start"],
  ["ไม่ไป", "no-move"], ["ควัน", "smoke"], ["กลิ่นไหม้", "burn-smell"], ["สั่น", "vibration"]
];
const SIDE_KEYWORDS = ["หน้า", "หลัง", "ซ้าย", "ขวา", "บน", "ล่าง", "กลาง"];
const URGENCY_KEYWORDS = ["ด่วน", "ทันที", "กลางทาง", "วันนี้", "ค่ำนี้", "รีบ"];

function findHits(text, keywords) {
  const lower = text.toLowerCase();
  return keywords.filter((word) => lower.includes(String(word).toLowerCase()));
}

function extractSlots(plan) {
  const text = plan.normalizedText;
  const vehicleHits = findHits(text, VEHICLE_KEYWORDS);
  const partHits = findHits(text, PART_KEYWORDS);
  const symptomHits = SYMPTOM_KEYWORDS
    .filter(([word]) => text.toLowerCase().includes(word))
    .map(([word, code]) => ({ word, code }));
  const sideHits = findHits(text, SIDE_KEYWORDS);
  const urgencyHits = findHits(text, URGENCY_KEYWORDS);
  return {
    vehicle: vehicleHits,
    part: partHits,
    symptom: symptomHits.map((item) => item.word),
    side: sideHits,
    urgent: urgencyHits,
    entities: plan.entities.map((entity) => entity.raw)
  };
}

function missingCriticalSlots(intent, slots, text = "") {
  const missing = [];
  if (intent === "repair") {
    if (!slots.vehicle.length && !slots.entities.some((raw) => /wave|sonic|click|msx|pcx|nmax/i.test(raw))) {
      missing.push("vehicle");
    }
    if (!slots.part.length) missing.push("part");
    if (!slots.side.length) missing.push("side");
    if (!slots.symptom.length) missing.push("symptom");
  }
  if (intent === "question" && /เท่าไร|ราคา|กี่บาท|กี่/.test(text)) {
    if (!slots.part.length && !slots.entities.length) missing.push("price-subject");
  }
  if (intent === "comparison" && (slots.part.length + slots.entities.length) < 2) {
    missing.push("comparison-subjects");
  }
  return [...new Set(missing)];
}

function followUpQuestions(missing, intent) {
  const questions = [];
  if (missing.includes("vehicle")) questions.push("ระบุยี่ห้อ/รุ่นรถ (เช่น Honda Wave 110i) เพื่อจำกัดรุ่นอะไหล่และขั้นตอนตรวจ");
  if (missing.includes("part")) questions.push("ชี้ชิ้นส่วนหรืออาการหลัก (เช่น ผ้าเบรกหลัง, หัวเทียน, สายพาน)");
  if (missing.includes("side")) questions.push("ตำแหน่งที่พบอาการคือหน้า/หลัง/ซ้าย/ขวา");
  if (missing.includes("symptom")) questions.push("อาการเกิดตอนใด (สตาร์ท/ออกตัว/เบรก/เข้าโค้ง) มีเสียง กลิ่น หรือควันประกอบไหม");
  if (missing.includes("price-subject")) questions.push("ต้องการราคาอะไหล่หรือค่าแรงของชิ้นไหน ระบุรุ่นรถด้วย");
  if (missing.includes("comparison-subjects")) questions.push("นำสองฝั่งที่จะเทียบมาให้ชัด เช่น อะไหล่แท้กับอะไหล่เทียบ หรือรุ่น A กับรุ่น B");
  if (intent === "greeting" && questions.length === 0) questions.push("บอกได้เลยว่าวันนี้อยากถามเรื่องรถ เรื่องแปล หรือคำแนะนำช่าง");
  return questions;
}

function safetyFlags(intent, slots, missing) {
  const flags = [];
  if (intent === "repair" && missing.includes("vehicle")) flags.push("repair_without_vehicle_model");
  if (intent === "repair" && missing.includes("part")) flags.push("repair_without_part_identifier");
  if (intent === "question" && missing.includes("price-subject")) flags.push("price_request_without_subject");
  if (slots.urgent.length) flags.push("urgent_roadside_case_prioritize_safe_stop");
  flags.push("not_a_licensed_mechanical_diagnosis");
  return flags;
}

function localReply(plan, slots, missing, questions, level) {
  const intent = plan.intent.intent;
  const parts = [];
  if (intent === "greeting") {
    parts.push("สบายดีเจ้า ระบบออฟไลน์พร้อมจัดระเบียบคำถามให้ เขียนสั้นหรือพิมพ์เพี้ยนก็ได้ บอกเรื่องรถหรือคำที่ต้องการปรับได้เลย");
    return parts.join("\n");
  }
  const evidence = [
    slots.vehicle.length ? `รถ/รุ่น: ${slots.vehicle.join(", ")}` : null,
    slots.part.length ? `ชิ้นส่วน: ${slots.part.join(", ")}` : null,
    slots.symptom.length ? `อาการที่พบ: ${slots.symptom.join(", ")}` : null,
    slots.side.length ? `ตำแหน่ง: ${slots.side.join(", ")}` : null
  ].filter(Boolean);
  parts.push(`เข้าใจเบื้องต้นว่าขอ${intent === "repair" ? "ข้อมูลการซ่อม/ตรวจสอบ" : intent === "question" ? "คำตอบ/ราคา" : intent === "comparison" ? "เปรียบเทียบ" : "จัดระเบียบข้อความ"}`);
  if (evidence.length) parts.push("จุดที่ระบุได้: " + evidence.join(" · "));
  if (missing.length) {
    parts.push("ยังขอข้อมูลเพิ่มก่อนตอบตรงประเด็น:");
    parts.push(...questions.map((question, index) => `${index + 1}. ${question}`));
  } else {
    parts.push("ข้อมูลพอให้จัดคำสั่งต่อแล้ว ตรวจสอบว่าชื่อรุ่นและรหัสอะไหล่ถูกต้องก่อนใช้กับอะไหล่จริง");
  }
  if (intent === "repair") {
    parts.push("ข้อควรระวังเบื้องต้น: จอดรถในที่ราบปลอดภัย ดับเครื่องและรอชิ้นส่วนเย็นก่อนสัมผัสชิ้นกลไกความร้อน แล้วจึงค่อยระบุอาการซ้ำ");
  }
  if (LEVELS[level] >= 3) {
    parts.push("หมายเหตุ: คำตอบนี้มาจากกฎในเครื่อง ไม่ได้วินิจฉัยแทนช่างผู้เชี่ยวชาญ");
  }
  return parts.join("\n");
}

function interpretOffline(rawText, level = "ultrathink") {
  const resolvedLevel = LEVELS[level] ? level : "ultrathink";
  const plan = analyzeClarify(rawText);
  const slots = extractSlots(plan);
  const missing = missingCriticalSlots(plan.intent.intent, slots, plan.normalizedText);
  const questions = followUpQuestions(missing, plan.intent.intent);
  const flags = safetyFlags(plan.intent.intent, slots, missing);

  const trace = [];
  trace.push({
    name: "normalize",
    depth: "raw noisy text -> normalized text",
    findings: [`${plan.rawText.length} → ${plan.normalizedText.length} characters`]
  });
  if (LEVELS[resolvedLevel] >= 2) {
    trace.push({
      name: "intent",
      depth: "keyword intent scoring",
      findings: [`intent=${plan.intent.intent} confidence=${plan.intent.confidence.toFixed(2)}`]
    });
    trace.push({
      name: "entities-and-slots",
      depth: "OEM/part/symptom/side/urgency extraction",
      findings: [
        `vehicle=${slots.vehicle.length}, part=${slots.part.length}, symptom=${slots.symptom.length}, side=${slots.side.length}, urgent=${slots.urgent.length}`
      ]
    });
  }
  if (LEVELS[resolvedLevel] >= 3) {
    trace.push({
      name: "ambiguity-split",
      depth: "missing critical slots and follow-up questions",
      findings: missing.length ? [`missing: ${missing.join(", ")}`] : ["all critical slots present for this intent"]
    });
    trace.push({
      name: "safety-policy",
      depth: "conservative local reply and road-safe caution",
      findings: flags
    });
    trace.push({
      name: "model-ready-prompt",
      depth: "clean prompt kept ready for any downstream model",
      findings: [plan.cleanPrompt.split("\n")[0]]
    });
  }

  const evidenceCount = slots.vehicle.length + slots.part.length + slots.symptom.length + slots.side.length + plan.entities.length;
  const confidence = missing.length === 0
    ? (evidenceCount >= 3 ? "high" : "medium")
    : evidenceCount > 0 ? "medium-low" : "low";
  const readiness = missing.length === 0 ? "local_ready" : "needs_clarification";

  return {
    ok: true,
    mode: "t2t-offline",
    online: false,
    level: resolvedLevel,
    interpreter: "local-rule-ultrathink-v1",
    trace,
    plan: {
      rawText: plan.rawText,
      normalizedText: plan.normalizedText,
      intent: plan.intent,
      entities: plan.entities,
      ambiguities: plan.ambiguities,
      cleanPrompt: plan.cleanPrompt
    },
    slots,
    missingSlots: missing,
    followUpQuestions: questions,
    safety: { flags, mechanicalDiagnosis: false },
    confidence,
    readiness,
    localReply: localReply(plan, slots, missing, questions, resolvedLevel),
    onlineFallback: {
      available: true,
      mode: "clarify-compare",
      note: "ใช้เป็นทางสำรองเมื่อต้องการเทียบคำตอบกับโมเดลใหญ่; เส้นทางหลักไม่พึ่ง token"
    }
  };
}

module.exports = { interpretOffline, extractSlots, missingCriticalSlots, followUpQuestions, LEVELS };
