"use strict";

// Clarify-then-compare normalizer.
// Ingests shaky/untyped-first input ("พิมพ์แบบสั่น"), preserves technical
// identifiers, detects intent and gaps, and builds a literal prompt suitable
// for a small instruction-following model. No model call happens here.

const FILLERS = ["เอ่อ", "อืม", "อ่ะ", "เออ", "เอ๊ะ", "หืม", "ฮึ", "อา"];

const INTENT_KEYWORDS = [
  { intent: "repair", words: ["ซ่อม", "เบรก", "เครื่องยนต์", "น้ำมัน", "สตาร์ท", "ดับ", "คลัช", "โซ่", "ยาง", "ท่อ", "คาร์บู", "หัวเทียน", "แบต", "สตาร์ต", "รถ", "มอไซค์", "wave", "cvt", "chain", "brake", "engine"] },
  { intent: "question", words: ["เท่าไร", "กี่", "ราคา", "บ่", "ได้ไหม", "ได๋ใหม่", "อันไหน", "อะไร", "อย่างไร", "ไหม", "ไหม่", "?"] },
  { intent: "comparison", words: ["เทียบ", "ต่าง", "อันไหนดี", "ดีกว่า", "vs", "compare", "กับ"] },
  { intent: "status", words: ["อาการ", "ตอนนี้", "เป็นอย่างไร", "รู้สึก", "เสียงดัง", "ดับกลางทาง"] },
  { intent: "greeting", words: ["สวัสดี", "หวัดดี", "บ่เป็นไร", "ขอบใจ", "สบายดี"] }
];

const VAGUE_ADJECTIVES = ["ดี", "แย่", "แพง", "ถูก", "เสีย", "ปกติ", "แปลก", "ดัง", "เบา"];
const LOCATION_WORDS = ["หน้า", "หลัง", "ซ้าย", "ขวา", "บน", "ล่าง", "ข้าง", "กลาง"];
const OEM_WORDS = ["honda", "yamaha", "suzuki", "kawasaki", "wave", "sonic", "spark", "click", "msx", "raider", "dream", "zoommer", "pcx", "nmax"];

function stripFillers(text) {
  let cleaned = text;
  for (const filler of FILLERS) {
    cleaned = cleaned.replace(new RegExp(`(^|[\\s,./])${filler}([\\s,./]|$)`, "g"), "$1");
  }
  // Repeated-vowel filler spellings such as เอ่ออออ, อืมมม, เออออ.
  cleaned = cleaned.replace(/(เอ่อ+|อืม+|เออ+|อ่ะ+|หืม+|ฮึ+)\s*/g, "");
  return cleaned.replace(/\s{2,}/g, " ").trim();
}

function normalizeNoisyText(raw) {
  let text = String(raw ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[~`*#_]+/g, " ")
    .replace(/([!?.])\1+/g, "$1")
    .replace(/\s+([,!?.])/g, "$1")
    .replace(/([,!?.])([^\s\d])/g, "$1 $2")
    .trim();
  // Long repeated typing collapses, e.g. "กกกกกิน" or "เอาาาาา".
  text = text.replace(/(.)\1{3,}/g, "$1");
  text = stripFillers(text);
  return text.slice(0, 2000);
}

function detectIntent(text) {
  const lower = text.toLowerCase();
  const scores = INTENT_KEYWORDS.map(({ intent, words }) => ({
    intent,
    score: words.reduce((sum, word) => sum + (lower.includes(word.toLowerCase()) ? 1 : 0), 0)
  }));
  scores.sort((a, b) => b.score - a.score);
  const top = scores[0];
  return {
    intent: top.score > 0 ? top.intent : "free-text",
    confidence: Math.min(1, top.score / 3),
    scores: Object.fromEntries(scores.map((item) => [item.intent, item.score]))
  };
}

function extractEntities(text) {
  const entities = [];
  const latinRuns = [...text.matchAll(/[A-Za-z0-9][A-Za-z0-9._-]*/g)].map((match) => match[0]);
  for (const run of latinRuns) {
    const lower = run.toLowerCase();
    if (OEM_WORDS.some((word) => lower === word || lower.startsWith(word))) {
      entities.push({ raw: run, kind: "oem" });
    } else if (/[A-Za-z]/.test(run) && /[0-9]/.test(run)) {
      entities.push({ raw: run, kind: "part-code" });
    } else if (/[0-9]/.test(run)) {
      entities.push({ raw: run, kind: "code" });
    } else {
      entities.push({ raw: run, kind: "term" });
    }
  }
  const numericUnits = [...text.matchAll(/\d+(?:\.\d+)?\s?(?:cc|ซีซี|km|กิโลเมตร|บาท|ปี|ปีเก่า|วัน|เดือน|นิ้ว|เบอร์|T|W|AT|MT)\b/gi)]
    .map((match) => match[0]);
  for (const unit of numericUnits) entities.push({ raw: unit, kind: "measurement" });
  const seen = new Set();
  return entities.filter((entity) => {
    const key = `${entity.kind}:${entity.raw}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function detectAmbiguities(text, intent, entities) {
  const lower = text.toLowerCase();
  const ambiguities = [];
  if (intent === "repair") {
    const hasOem = entities.some((entity) => entity.kind === "oem" || entity.kind === "part-code");
    if (!hasOem) ambiguities.push({ code: "missing_vehicle_or_part", label: "ไม่ระบุรุ่นรถหรือรหัสอะไหล่ที่เป็นปัญหา", suggestion: "ระบุยี่ห้อ/รุ่นรถ หรือชื่ออะไหล่ เช่น Wave 110i, ผ้าเบรกหลัง" });
    if (!LOCATION_WORDS.some((word) => lower.includes(word))) {
      ambiguities.push({ code: "missing_side", label: "ไม่ระบุตำแหน่ง (หน้า/หลัง/ซ้าย/ขวา)", suggestion: "ระบุตำแหน่งของอาการหรือชิ้นส่วน" });
    }
  }
  if (VAGUE_ADJECTIVES.some((word) => lower.includes(word))) {
    ambiguities.push({ code: "vague_quality_word", label: "มีคำกว้าง ๆ เช่น ดัง/ดี/เสีย โดยยังไม่มีอาการเฉพาะ", suggestion: "อธิบายลักษณะอาการ เวลาที่เกิด และเสียงหรืออาการประกอบ" });
  }
  if (intent === "question" && /เท่าไร|ราคา|กี่/.test(lower) && entities.length === 0) {
    ambiguities.push({ code: "missing_price_subject", label: "ถามราคา/จำนวนแต่ยังไม่ระบุสิ่งที่ถาม", suggestion: "ระบุชิ้นงานหรือบริการที่ต้องการราคา" });
  }
  if (intent === "comparison" && entities.length < 2) {
    ambiguities.push({ code: "comparison_without_two_subjects", label: "เปรียบเทียบแต่ยังมีตัวเทียบไม่ครบสองฝั่ง", suggestion: "ระบุสองฝั่งที่จะเทียบ เช่น รุ่น A กับรุ่น B หรืออะไหล่แท้กับเทียบ" });
  }
  return ambiguities.slice(0, 5);
}

function buildCleanPrompt(plan) {
  const entities = plan.entities.map((entity) => entity.raw).join(", ") || "ไม่มี";
  const ambiguities = plan.ambiguities.map((item) => `${item.label} (${item.suggestion})`).join(" | ") || "ไม่มีประเด็นค้าง";
  return [
    "คำสั่งที่ปรับให้อ่านง่ายสำหรับโมเดลที่ทำตามคำสั่งแบบตรงตัว:",
    `เจตนาหลัก: ${plan.intent.intent}`,
    `ข้อความต้นฉบับ: ${plan.rawText}`,
    `ข้อความที่ปัดเศษแล้ว: ${plan.normalizedText}`,
    `ข้อมูลที่ต้องคงรูปเดิม: ${entities}`,
    `ประเด็นที่ยังไม่แน่ใจ: ${ambiguities}`,
    "กติกาการตอบ:",
    "1. ตอบเฉพาะตามข้อมูลที่ระบุ ห้ามเดาราคา รุ่น อาการ หรือสาเหตุที่ไม่มีหลักฐาน",
    "2. ถ้าข้อมูลไม่พอ ให้ระบุชัดว่าต้องถามอะไรเพิ่ม",
    "3. รักษาศัพท์เทคนิค ชื่อยี่ห้อ รหัสอะไหล่ และตัวเลขตามต้นฉบับ",
    "4. แยกข้อเท็จจริงกับข้อแนะนำออกจากกัน และตอบสั้นตรงประเด็น",
    `งานที่ต้องตอบ: ${plan.normalizedText}`
  ].join("\n");
}

function analyzeClarify(rawText) {
  const normalizedText = normalizeNoisyText(rawText);
  const intent = detectIntent(normalizedText);
  const entities = extractEntities(normalizedText);
  const ambiguities = detectAmbiguities(normalizedText, intent.intent, entities);
  const plan = {
    rawText: String(rawText ?? ""),
    normalizedText,
    intent,
    entities,
    ambiguities
  };
  plan.cleanPrompt = buildCleanPrompt(plan);
  return plan;
}

module.exports = {
  normalizeNoisyText,
  detectIntent,
  extractEntities,
  detectAmbiguities,
  buildCleanPrompt,
  analyzeClarify
};
