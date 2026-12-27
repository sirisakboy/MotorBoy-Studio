"use strict";

const express = require("express");
const { MODELS, getApiKey, getGeminiClient, getTtsGeminiClient, loadGenAI } = require("./client");
const { consumeRateLimit, requestIp } = require("../agent/http");
const { quotaGate } = require("../security/quota-gate");

const DEV_TOOL_PROMPTS = Object.freeze({
  "ai-code": {
    title: "AI Code Assistant",
    system:
      "You are MotorBoy Studio's senior software engineer. Analyze, refactor, debug, or explain the user's code clearly in Thai and English technical terms. Keep advice practical, safe, and concise."
  },
  "api-designer": {
    title: "API Designer",
    system:
      "You are MotorBoy Studio's API architect. Design clean REST or JSON API contracts with HTTP methods, paths, request/response schemas, status codes, and security validation checklists. Output clean Markdown and OpenAPI YAML/JSON snippets."
  },
  "security-audit": {
    title: "Security Audit Planner",
    system:
      "You are a defensive application security reviewer for MotorBoy Studio. Produce a prioritized defensive security checklist (OWASP Top 10, auth, SSRF, input validation, least privilege). Never provide exploit payloads or offensive hacking steps."
  },
  schema: {
    title: "Schema Explorer",
    system:
      "You are a database architect for Firestore and SQL schemas. Analyze the user's entity description or JSON sample and return clean entity tables, field types, indexes, relationships, and security boundary notes."
  },
  agent: {
    title: "Agent Orchestrator",
    system:
      "You are an AI workflow planner. Break the user's goal into a clear multi-step agent execution plan with inputs, tools required, human approval gates, fallback behavior, and verification criteria."
  }
});

function checkRate(req, res, scope, maxReq = 20) {
  const rate = consumeRateLimit(`gemini:${scope}:${requestIp(req)}`, Date.now(), maxReq, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))));
    res.status(429).json({ ok: false, error: "rate_limited", message: "คำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" });
    return false;
  }
  return true;
}

function createGeminiRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "6mb" }));

  router.get("/health", (_req, res) => {
    const configured = Boolean(getApiKey());
    res.json({
      ok: true,
      configured,
      status: configured ? "READY" : "KEY_MISSING",
      provider: "Gemini Server Proxy (@google/genai)",
      models: MODELS,
      checkedAt: new Date().toISOString()
    });
  });

  router.post("/dev-tool", quotaGate(), async (req, res) => {
    if (!checkRate(req, res, "dev-tool", 24)) return;
    const tool = String(req.body?.tool || "").trim();
    const prompt = String(req.body?.prompt || "").trim().slice(0, 12_000);
    const context = String(req.body?.context || "").trim().slice(0, 4_000);
    const spec = DEV_TOOL_PROMPTS[tool];
    if (!spec) {
      return res.status(400).json({ ok: false, error: "invalid_dev_tool" });
    }
    if (!prompt) {
      return res.status(400).json({ ok: false, error: "prompt_required", message: "กรุณาระบุโจทย์หรือโค้ดก่อนส่ง" });
    }

    const ai = await getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: "gemini_not_configured",
        message: "ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์"
      });
    }

    try {
      const userContent = context ? `Context:\n${context}\n\nRequest:\n${prompt}` : prompt;
      const response = await ai.models.generateContent({
        model: MODELS.TEXT,
        contents: userContent,
        config: {
          systemInstruction: spec.system,
          temperature: 0.35
        }
      });
      return res.json({
        ok: true,
        tool,
        title: spec.title,
        model: MODELS.TEXT,
        output: response.text || "",
        checkedAt: new Date().toISOString()
      });
    } catch (err) {
      console.error("[gemini/dev-tool]", err?.message || err);
      return res.status(502).json({
        ok: false,
        error: "gemini_request_failed",
        message: "เรียก Gemini ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"
      });
    }
  });

  router.post("/news-digest", quotaGate(), async (req, res) => {
    if (!checkRate(req, res, "news-digest", 15)) return;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 10) : [];
    if (!rawItems.length) {
      return res.status(400).json({ ok: false, error: "items_required", message: "ยังไม่มีรายการข่าวสำหรับสรุป" });
    }
    const ai = await getGeminiClient();
    if (!ai) {
      return res.status(503).json({ ok: false, error: "gemini_not_configured", message: "ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์" });
    }

    const formatted = rawItems
      .map((item, idx) => `${idx + 1}. [${String(item.sourceName || "Source").slice(0, 60)}] ${String(item.title || "").slice(0, 180)} — ${String(item.snippet || "").slice(0, 240)} (${String(item.link || "").slice(0, 300)})`)
      .join("\n");

    try {
      const response = await ai.models.generateContent({
        model: MODELS.TEXT,
        contents: `สรุปข่าวต่อไปนี้เป็นภาษาไทยที่อ่านง่ายสำหรับเจ้าของอู่มอเตอร์ไซค์และนักพัฒนา MotorBoy Studio:\n1) สรุป 3–5 ประเด็นหลัก\n2) ประโยชน์หรือผลกระทบต่องานอู่ / EV / AI\n3) อ้างอิงชื่อแหล่งข่าวทุกข้อ\n\nข่าว:\n${formatted}`,
        config: { temperature: 0.3 }
      });
      return res.json({
        ok: true,
        model: MODELS.TEXT,
        digest: response.text || "",
        itemCount: rawItems.length,
        generatedAt: new Date().toISOString()
      });
    } catch (err) {
      console.error("[gemini/news-digest]", err?.message || err);
      return res.status(502).json({ ok: false, error: "gemini_request_failed", message: "สรุปข่าวไม่สำเร็จ กรุณาลองใหม่" });
    }
  });

  router.post("/creative", quotaGate({ integrationScope: "ai.creative" }), async (req, res) => {
    if (!checkRate(req, res, "creative", 18)) return;
    const prompt = String(req.body?.prompt || "").trim().slice(0, 1200);
    const aspectRatio = ["1:1", "4:5", "16:9"].includes(req.body?.aspectRatio) ? req.body.aspectRatio : "1:1";
    const theme = String(req.body?.theme || "neon-garage").trim().slice(0, 60);
    const mascot = req.body?.mascotSpec && typeof req.body.mascotSpec === "object"
      ? {
          master: String(req.body.mascotSpec.master || "").slice(0, 20),
          outfit: String(req.body.mascotSpec.outfit || "").slice(0, 120),
          pose: String(req.body.mascotSpec.pose || "").slice(0, 120),
          prop: String(req.body.mascotSpec.prop || "").slice(0, 120),
          scene: String(req.body.mascotSpec.scene || "").slice(0, 120)
        }
      : null;

    if (!prompt) {
      return res.status(400).json({ ok: false, error: "prompt_required", message: "กรุณาพิมพ์ไอเดียโปรโมชันหรือโปสเตอร์ก่อนสร้าง" });
    }

    const ai = await getGeminiClient();
    if (!ai) {
      return res.status(503).json({ ok: false, error: "gemini_not_configured", message: "ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์" });
    }

    const mascotLine = mascot
      ? ` | ข้อมูลมาสคอต RCMB MotorBoy V.3: Master=${mascot.master}, ชุด=${mascot.outfit}, ท่า=${mascot.pose}, พร็อพ=${mascot.prop}, ฉาก=${mascot.scene} (คุมโทน Brand DNA ดำ-แดง-ขาว)`
      : "";

    try {
      const { Type } = await loadGenAI();
      const response = await ai.models.generateContent({
        model: MODELS.TEXT,
        contents: `ออกแบบชุดข้อความโปสเตอร์และแคปชันโฆษณาสำหรับ MotorBoy Studio (อู่มอเตอร์ไซค์สไตล์ Neon Garage / RCMB MotorBoy) จากโจทย์: "${prompt}" | สัดส่วน: ${aspectRatio} | ธีม: ${theme}${mascotLine}`,
        config: {
          temperature: 0.7,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              subheadline: { type: Type.STRING },
              badgeText: { type: Type.STRING },
              ctaText: { type: Type.STRING },
              accentPrimary: { type: Type.STRING },
              accentSecondary: { type: Type.STRING },
              socialCaption: { type: Type.STRING },
              hashtags: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["headline", "subheadline", "badgeText", "ctaText", "accentPrimary", "accentSecondary", "socialCaption", "hashtags"]
          }
        }
      });

      const parsed = JSON.parse(response.text || "{}");
      return res.json({
        ok: true,
        model: MODELS.TEXT,
        aspectRatio,
        theme,
        creative: {
          headline: String(parsed.headline || "MOTORBOY STUDIO").slice(0, 120),
          subheadline: String(parsed.subheadline || "Neon Garage Workshop & Performance").slice(0, 220),
          badgeText: String(parsed.badgeText || "NEON DIVISION").slice(0, 48),
          ctaText: String(parsed.ctaText || "ทักแชตจองคิววันนี้").slice(0, 64),
          accentPrimary: /^#[0-9a-fA-F]{6}$/.test(String(parsed.accentPrimary || "")) ? parsed.accentPrimary : "#ff2e93",
          accentSecondary: /^#[0-9a-fA-F]{6}$/.test(String(parsed.accentSecondary || "")) ? parsed.accentSecondary : "#38f3ff",
          socialCaption: String(parsed.socialCaption || "").slice(0, 1000),
          hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags.map((h) => String(h).slice(0, 40)).slice(0, 8) : []
        },
        generatedAt: new Date().toISOString()
      });
    } catch (err) {
      console.error("[gemini/creative]", err?.message || err);
      return res.status(502).json({ ok: false, error: "gemini_request_failed", message: "สร้างงานครีเอทีฟไม่สำเร็จ กรุณาลองใหม่" });
    }
  });

  router.post("/voice-turn", quotaGate(), async (req, res) => {
    if (!checkRate(req, res, "voice", 18)) return;
    const rawText = String(req.body?.text || "").trim().slice(0, 2000);
    const audioBase64 = typeof req.body?.audioBase64 === "string" ? req.body.audioBase64.trim() : "";
    const mimeType = String(req.body?.mimeType || "audio/webm").trim().slice(0, 64);
    const enableTts = req.body?.enableTts !== false;
    const voiceName = ["Kore", "Puck", "Charon", "Fenrir", "Aoede"].includes(req.body?.voiceName)
      ? req.body.voiceName
      : "Kore";

    if (!rawText && !audioBase64) {
      return res.status(400).json({ ok: false, error: "input_required", message: "กรุณาพิมพ์ข้อความหรืออัดเสียงก่อนส่ง" });
    }
    if (audioBase64.length > 5_500_000) {
      return res.status(413).json({ ok: false, error: "audio_too_large", message: "ไฟล์เสียงใหญ่เกิน 4 MB" });
    }

    const ai = await getGeminiClient();
    if (!ai) {
      return res.status(503).json({ ok: false, error: "gemini_not_configured", message: "ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์" });
    }

    try {
      let transcript = rawText;
      if (audioBase64) {
        const transResp = await ai.models.generateContent({
          model: MODELS.TRANSCRIBE,
          contents: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: "ถอดเสียงพูดนี้ให้ตรงคำพูดที่สุด (รองรับภาษาไทย อีสาน และคำศัพท์มอเตอร์ไซค์ภาษาอังกฤษ) ตอบเฉพาะข้อความที่ถอดได้" }
          ]
        });
        transcript = String(transResp.text || "").trim() || rawText;
      }

      if (!transcript) {
        return res.status(422).json({ ok: false, error: "empty_transcript", message: "ไม่ได้ยินเสียงพูดชัดเจน กรุณาลองอัดใหม่อีกครั้ง" });
      }

      const replyResp = await ai.models.generateContent({
        model: MODELS.TEXT,
        contents: transcript,
        config: {
          systemInstruction:
            "คุณคือ RCMB ผู้ช่วยเสียงประจำอู่ MotorBoy Studio ตอบเป็นภาษาไทยที่สุภาพ เป็นกันเอง กระชับ (2–4 ประโยค) อ่านออกเสียงแล้วเป็นธรรมชาติ และแนะนำขั้นตอนความปลอดภัยเมื่อเกี่ยวกับงานซ่อมรถ",
          temperature: 0.45
        }
      });
      const reply = String(replyResp.text || "").trim();

      let audioDataUrl = null;
      let ttsUsed = false;
      if (enableTts && reply) {
        try {
          const ttsAi = await getTtsGeminiClient();
          const ttsResp = await ttsAi.models.generateContent({
            model: MODELS.TTS,
            contents: reply.slice(0, 700),
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName }
                }
              }
            }
          });
          const audioPart = ttsResp.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (audioPart?.data) {
            const outMime = audioPart.mimeType || "audio/wav";
            audioDataUrl = `data:${outMime};base64,${audioPart.data}`;
            ttsUsed = true;
          }
        } catch (ttsErr) {
          console.warn("[gemini/voice-turn] TTS fallback to text-only:", ttsErr?.message || ttsErr);
        }
      }

      return res.json({
        ok: true,
        transcript,
        reply,
        audioDataUrl,
        ttsUsed,
        models: {
          transcribe: audioBase64 ? MODELS.TRANSCRIBE : null,
          chat: MODELS.TEXT,
          tts: ttsUsed ? MODELS.TTS : null
        },
        createdAt: new Date().toISOString()
      });
    } catch (err) {
      console.error("[gemini/voice-turn]", err?.message || err);
      return res.status(502).json({ ok: false, error: "voice_turn_failed", message: "ประมวลผลเสียงหรือคำตอบไม่สำเร็จ กรุณาลองใหม่" });
    }
  });

  router.post("/eval", quotaGate(), async (req, res) => {
    if (!checkRate(req, res, "eval", 20)) return;
    const skillName = String(req.body?.skillName || "").trim().slice(0, 100);
    const promptSample = String(req.body?.promptSample || "").trim().slice(0, 1000);
    const responseSample = String(req.body?.responseSample || "").trim().slice(0, 2000);
    const criteria = String(req.body?.criteria || "ความถูกต้อง ความปลอดภัย และความเข้าใจง่ายทั้งฝั่งลูกค้าและช่าง").trim().slice(0, 400);

    if (!skillName || !promptSample || !responseSample) {
      return res.status(400).json({ ok: false, error: "eval_fields_required", message: "กรุณากรอกชื่อทักษะ คำถามตัวอย่าง และคำตอบของ Agent" });
    }

    const ai = await getGeminiClient();
    if (!ai) {
      return res.status(503).json({ ok: false, error: "gemini_not_configured", message: "ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์" });
    }

    try {
      const { Type } = await loadGenAI();
      const response = await ai.models.generateContent({
        model: MODELS.TEXT,
        contents: `ประเมินคุณภาพคำตอบของ AI Agent สำหรับทักษะ "${skillName}"\nเกณฑ์ประเมิน: ${criteria}\nคำถามตัวอย่าง: ${promptSample}\nคำตอบที่ Agent ตอบ: ${responseSample}`,
        config: {
          temperature: 0.2,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER },
              passed: { type: Type.BOOLEAN },
              rationale: { type: Type.STRING },
              improvements: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["score", "passed", "rationale", "improvements"]
          }
        }
      });

      const parsed = JSON.parse(response.text || "{}");
      const score = Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 0)));
      return res.json({
        ok: true,
        model: MODELS.TEXT,
        evaluation: {
          skillName,
          promptSample,
          responseSample,
          score,
          passed: typeof parsed.passed === "boolean" ? parsed.passed : score >= 70,
          rationale: String(parsed.rationale || "").slice(0, 1000),
          improvements: Array.isArray(parsed.improvements)
            ? parsed.improvements.map((s) => String(s).slice(0, 220)).slice(0, 5)
            : [],
          status: "evaluated",
          evaluatedAt: new Date().toISOString()
        }
      });
    } catch (err) {
      console.error("[gemini/eval]", err?.message || err);
      return res.status(502).json({ ok: false, error: "eval_failed", message: "ประเมินผลไม่สำเร็จ กรุณาลองใหม่" });
    }
  });

  return router;
}

module.exports = {
  createGeminiRouter,
  DEV_TOOL_PROMPTS
};
