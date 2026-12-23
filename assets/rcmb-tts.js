"use strict";

// RCMB Isan TTS — offline-first, ultrathink analysis client.
// Analysis plan comes from /api/tts/plan (local, no provider token).
// Synthesis uses the platform SpeechSynthesis surface; no audio file leaves
// the device. Corpus samples contain metadata only and require explicit consent.
(function attachRcmbTts(global) {
  const state = {
    plan: null,
    speaking: false,
    timerMs: 0,
    boundaryCount: 0,
    voiceName: "",
    voiceLang: "th-TH"
  };

  function supported() {
    return Boolean(global.speechSynthesis && global.SpeechSynthesisUtterance);
  }

  async function analyze(text, level) {
    const response = await fetch("/api/tts/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, level: level || "ultrathink" })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.error || "plan_failed");
    }
    state.plan = payload.plan;
    return payload.plan;
  }

  function listVoices() {
    if (!supported()) return [];
    return global.speechSynthesis.getVoices();
  }

  function pickVoice() {
    const voices = listVoices();
    const thVoices = voices.filter((voice) => String(voice.lang || "").toLowerCase().startsWith("th"));
    return thVoices[0] || voices[0] || null;
  }

  function stablePlanHash(plan) {
    const data = JSON.stringify({
      level: plan.level,
      tokens: plan.stats && plan.stats.tokenCount,
      hits: plan.stats && plan.stats.isanHits,
      utterances: (plan.speech && plan.speech.utterances || []).map((item) => [item.text, item.rate, item.pitch])
    });
    let hash = 2166136261;
    for (let index = 0; index < data.length; index += 1) {
      hash ^= data.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `fnv1a-${(hash >>> 0).toString(16)}`;
  }

  function speak(plan, handlers) {
    return new Promise((resolve, reject) => {
      if (!supported()) {
        const error = new Error("speech_synthesis_unavailable");
        if (handlers && handlers.onError) handlers.onError(error);
        reject(error);
        return;
      }
      global.speechSynthesis.cancel();
      const utterancePlans = (plan.speech && plan.speech.utterances && plan.speech.utterances.length
        ? plan.speech.utterances
        : [{ text: plan.originalText || "", rate: 1, pitch: 1 }]);
      const voice = pickVoice();
      state.voiceName = voice ? voice.name : "default";
      state.voiceLang = voice ? voice.lang : "th-TH";
      state.speaking = true;
      state.timerMs = 0;
      state.boundaryCount = 0;
      let cursor = 0;
      const startedAt = performance.now();

      function next() {
        if (cursor >= utterancePlans.length) {
          state.speaking = false;
          state.timerMs = Math.round(performance.now() - startedAt);
          if (handlers && handlers.onDone) handlers.onDone({ ...state });
          resolve({ ...state });
          return;
        }
        const item = utterancePlans[cursor];
        cursor += 1;
        const utterance = new SpeechSynthesisUtterance(item.text);
        utterance.lang = "th-TH";
        utterance.rate = typeof item.rate === "number" ? item.rate : 1;
        utterance.pitch = typeof item.pitch === "number" ? item.pitch : 1;
        if (voice) utterance.voice = voice;
        utterance.addEventListener("boundary", () => { state.boundaryCount += 1; });
        utterance.addEventListener("end", next);
        utterance.addEventListener("error", (event) => {
          state.speaking = false;
          const error = new Error(event.error || "utterance_failed");
          if (handlers && handlers.onError) handlers.onError(error);
          reject(error);
        });
        if (handlers && handlers.onChunk) handlers.onChunk(cursor, item);
        global.speechSynthesis.speak(utterance);
      }
      next();
    });
  }

  function stop() {
    if (!supported()) return;
    global.speechSynthesis.cancel();
    state.speaking = false;
  }

  async function submitSample(options) {
    const plan = state.plan;
    if (!plan) throw new Error("plan_required");
    const response = await fetch("/api/tts/sample", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        consent: true,
        includeText: Boolean(options.includeText),
        text: options.text || "",
        level: plan.level,
        tokenCount: plan.stats ? plan.stats.tokenCount : 0,
        isanHits: plan.stats ? plan.stats.isanHits : 0,
        voiceName: state.voiceName,
        voiceLang: state.voiceLang,
        utteranceMs: state.timerMs,
        boundaryCount: state.boundaryCount,
        rating: options.rating || null,
        feedback: options.feedback || "",
        planHash: stablePlanHash(plan)
      })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error((payload.errors && payload.errors[0]) || payload.error || "sample_failed");
    return payload;
  }

  function bindUI(doc) {
    const form = doc.getElementById("rcmbTtsForm");
    if (!form) return;
    const textInput = doc.getElementById("rcmbTtsText");
    const levelSelect = doc.getElementById("rcmbTtsLevel");
    const speakBtn = doc.getElementById("rcmbTtsSpeak");
    const stopBtn = doc.getElementById("rcmbTtsStop");
    const status = doc.getElementById("rcmbTtsWarnings");
    const coverage = doc.getElementById("rcmbTtsCoverage");
    const utteranceCount = doc.getElementById("rcmbTtsUtterances");
    const voiceLabel = doc.getElementById("rcmbTtsVoice");
    const tokenCount = doc.getElementById("rcmbTtsTokens");
    const passList = doc.getElementById("rcmbTtsPasses");
    const sampleForm = doc.getElementById("rcmbTtsSampleForm");
    const sendSampleBtn = doc.getElementById("rcmbTtsSendSample");

    function setStatus(message, tone) {
      status.textContent = message;
      status.dataset.state = tone || "idle";
    }

    function renderPlan(plan) {
      coverage.textContent = `${((plan.stats.coverage || 0) * 100).toFixed(1)}% (${plan.stats.isanHits} hit)`;
      utteranceCount.textContent = String(plan.speech.utterances.length);
      tokenCount.textContent = String(plan.stats.tokenCount);
      voiceLabel.textContent = supported() ? `${state.voiceName || "th-TH base"} · ${state.voiceLang}` : "browser TTS unsupported";
      passList.innerHTML = "";
      for (const pass of plan.passes) {
        const item = doc.createElement("li");
        item.textContent = `${pass.name} — ${pass.depth}`;
        passList.appendChild(item);
      }
      const notes = plan.warnings.length ? plan.warnings.join(", ") : "วิเคราะห์เสร็จ ไม่มีคำเตือน";
      setStatus(notes, plan.warnings.length ? "warning" : "ok");
      speakBtn.disabled = !supported() || plan.speech.utterances.length === 0;
      sendSampleBtn.disabled = false;
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setStatus("กำลังวิเคราะห์แบบ ultrathink แบบ local…");
      try {
        const plan = await analyze(textInput.value, levelSelect.value);
        renderPlan(plan);
      } catch (error) {
        setStatus(`วิเคราะห์ไม่สำเร็จ: ${error.message}`, "error");
      }
    });

    speakBtn.addEventListener("click", async () => {
      if (!state.plan) return;
      stopBtn.disabled = false;
      setStatus("กำลังอ่านสำเนียงอีสานด้วยเสียงเครื่อง…");
      try {
        await speak(state.plan, {
          onDone() {
            stopBtn.disabled = true;
            setStatus(`อ่านเสร็จ · ${state.boundaryCount} จังหวะ · ${state.timerMs} ms`, "ok");
          },
          onError(error) {
            stopBtn.disabled = true;
            setStatus(`เครื่องอ่านเสียงไม่พร้อม: ${error.message}`, "error");
          }
        });
      } catch {
        stopBtn.disabled = true;
      }
    });

    stopBtn.addEventListener("click", () => {
      stop();
      stopBtn.disabled = true;
      setStatus("หยุดแล้ว");
    });

    sampleForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const consent = doc.getElementById("rcmbTtsConsent").checked;
      if (!consent) {
        setStatus("ต้องติกรับเงื่อนไขก่อนส่งตัวอย่าง", "warning");
        return;
      }
      const ratingValue = doc.getElementById("rcmbTtsRating").value;
      try {
        await submitSample({
          includeText: doc.getElementById("rcmbTtsKeepText").checked,
          text: textInput.value,
          rating: ratingValue ? Number(ratingValue) : null,
          feedback: doc.getElementById("rcmbTtsFeedback").value
        });
        setStatus("บันทึกตัวอย่างเข้าคลังอีสานแล้ว · ใช้ปรับแผนสำเนียงในรอบถัดไป", "ok");
      } catch (error) {
        setStatus(`บันทึกไม่สำเร็จ: ${error.message}`, "error");
      }
    });

    if (supported() && typeof global.speechSynthesis.addEventListener === "function") {
      global.speechSynthesis.addEventListener("voiceschanged", () => {
        const voice = pickVoice();
        voiceLabel.textContent = voice ? `${voice.name} · ${voice.lang}` : "th-TH base";
      });
    }
  }

  function init() {
    const doc = global.document;
    if (!doc) return;
    if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", () => bindUI(doc));
    } else {
      bindUI(doc);
    }
  }

  global.RCMBTTS = { supported, analyze, speak, stop, submitSample, state, init };
  init();
})(typeof window !== "undefined" ? window : globalThis);
