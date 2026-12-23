"use strict";

// Cheap-local vs expensive adapter comparison for the Clarify-Then-Compare mode.
// The local adapter is deterministic and conservative by design; it demonstrates
// how a small literal model behaves when given a cleaned prompt. The expensive
// adapter only runs when GEMINI_API_KEY exists; absence is reported as
// unavailable, never as a failure result that could be mistaken for output.

const { getGeminiClient, MODELS } = require("../gemini/client");

const HEDGING_PHRASES = ["อาจจะ", "อาจเป็น", "เป็นไปได้", "น่าจะ", "โดยทั่วไป", "แนะนำว่า", "ในกรณี", "หาก"];
const CERTAINTY_PHRASES = ["แน่นอน", "รับรอง", "100%", "ต้องเป็น", "ชัวร์", "ทันที", "ไม่มีทาง"];
const UNKNOWN_MARKERS = ["ข้อมูลไม่พอ", "ต้องระบุ", "ไม่สามารถระบุ", "ควรตรวจสอบ", "ถามเพิ่ม", "ขอข้อมูล", "ยังไม่ชัดเจน"];

function cheapLocalAnswer(plan) {
  const startedAt = process.hrtime.bigint();
  const entities = plan.entities.map((entity) => entity.raw);
  const entityLine = entities.length ? `รักษาคำ/รหัสเดิม: ${entities.join(", ")}` : "ไม่มีรหัสเฉพาะที่ต้องคง";
  const gapLines = plan.ambiguities.length
    ? plan.ambiguities.map((item, index) => `${index + 1}. ${item.label} — ${item.suggestion}`).join("\n")
    : "ไม่พบประเด็นที่ต้องขอเพิ่มก่อนตอบ";
  const text = [
    `[คำตอบจาก local literal adapter — ไม่ใช่ความเชี่ยวชาญซ่อมรถ]`,
    `เจตนา: ${plan.intent.intent}`,
    entityLine,
    "ข้อมูลที่ระบุได้จากข้อความเดิม:",
    plan.normalizedText || "(ไม่มีข้อความ)",
    "สิ่งที่ยังขาดเพื่อตอบได้ตรง:",
    gapLines,
    "ข้อจำกัด: ไม่ระบุราคา รุ่น หรือสาเหตุจนกว่าจะมีข้อมูลครบ; หากต้องการวินิจฉัยจริง ให้ส่งอาการและรุ่นรถเพิ่ม"
  ].join("\n");
  const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  return { adapter: "cheap-local", available: true, model: "local-literal-v1", text, latencyMs: Math.round(latencyMs) };
}

async function expensiveAnswer(cleanPrompt) {
  const startedAt = Date.now();
  const client = await getGeminiClient();
  if (!client) {
    return {
      adapter: "expensive",
      available: false,
      model: null,
      reason: "GEMINI_API_KEY ไม่ได้ตั้งค่าในสภาพแวดล้อมนี้ จึงไม่เทียบค่าใช้จ่าย/โทเค็นในรอบนี้",
      text: "",
      latencyMs: 0
    };
  }
  try {
    const response = await client.models.generateContent({
      model: MODELS.TEXT,
      contents: cleanPrompt,
      config: {
        temperature: 0.2,
        systemInstruction: "ตอบตามคำสั่งใน prompt อย่างตรงตัว แยกข้อเท็จจริงกับคำแนะนำ ห้ามแต่งรุ่น ราคา หรืออาการที่ไม่มีข้อมูล"
      }
    });
    const text = String(response.text || "").trim();
    return {
      adapter: "expensive",
      available: true,
      model: MODELS.TEXT,
      text,
      latencyMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      adapter: "expensive",
      available: false,
      model: MODELS.TEXT,
      reason: String(error?.message || "expensive_adapter_failed").slice(0, 200),
      text: "",
      latencyMs: Date.now() - startedAt
    };
  }
}

function countHits(text, phrases) {
  const lower = String(text || "").toLowerCase();
  return phrases.reduce((sum, phrase) => sum + (lower.includes(phrase.toLowerCase()) ? 1 : 0), 0);
}

function measureOutput(result, plan) {
  const text = result.text || "";
  const entityRetention = plan.entities.filter((entity) => text.toLowerCase().includes(entity.raw.toLowerCase())).length;
  const sentences = text.split(/[.!?\n]/).filter((part) => part.trim()).length;
  return {
    adapter: result.adapter,
    available: Boolean(result.available),
    model: result.model,
    reason: result.reason || null,
    latencyMs: result.latencyMs,
    chars: text.length,
    sentenceHints: sentences,
    entitiesTotal: plan.entities.length,
    entitiesKept: entityRetention,
    unknownRequests: countHits(text, UNKNOWN_MARKERS),
    hedgingPhrases: countHits(text, HEDGING_PHRASES),
    certaintyClaims: countHits(text, CERTAINTY_PHRASES),
    structuredLines: text.split("\n").filter((line) => /^\s*(\d+\.|[-•*]|\[)/.test(line)).length
  };
}

function compareRuns(plan, cheapResult, expensiveResult) {
  const cheap = measureOutput(cheapResult, plan);
  const expensive = measureOutput(expensiveResult, plan);
  const observations = [];
  if (!expensive.available) {
    observations.push("expensive adapter ไม่พร้อมในรอบนี้ จึงวัดได้เฉพาะ local output; ตั้ง GEMINI_API_KEY เพื่อเทียบเชิงคุณภาพและต้นทุน");
  }
  if (cheap.unknownRequests > 0) {
    observations.push("local adapter ขอข้อมูลเพิ่มเมื่อไม่พอหลักฐาน (ไม่แต่งคำตอบ)");
  }
  if (expensive.available && expensive.certaintyClaims > cheap.certaintyClaims) {
    observations.push("expensive output มีสำนวนมั่นใจ/ปิดประเด็นมากกว่า local ในรอบนี้ — ตรวจสอบว่ามีหลักฐานรองรับทุกข้อหรือไม่");
  }
  if (expensive.available && expensive.hedgingPhrases > cheap.hedgingPhrases) {
    observations.push("expensive output ใช้สำนวนคาดการณ์/นุ่มนวลมากกว่า local");
  }
  return {
    neutral: true,
    note: "เมตริกเหล่านี้วัดรูปแบบการตอบและการเก็บข้อเท็จจริง ไม่ใช่คะแนนความถูกต้องเชิงเทคนิค",
    metrics: { cheap, expensive },
    observations
  };
}

module.exports = { cheapLocalAnswer, expensiveAnswer, measureOutput, compareRuns, HEDGING_PHRASES, CERTAINTY_PHRASES, UNKNOWN_MARKERS };
