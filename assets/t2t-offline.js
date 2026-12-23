"use strict";

// Offline-first T2T Bot primary client. Calls /api/t2t/interpret (local rule
// engine). The fallback button delegates to the online clarify-compare module
// only when the user explicitly asks for a model comparison.

(function attachT2TOffline(global) {
  const doc = global.document;
  let lastText = "";

  function $(id) { return doc.getElementById(id); }

  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }

  function setStatus(message, state) {
    const node = $("t2tStatus");
    if (!node) return;
    node.textContent = message;
    node.dataset.state = state || "idle";
  }

  function dlRow(label, value) {
    const row = doc.createElement("div");
    const dt = doc.createElement("dt");
    dt.textContent = label;
    const dd = doc.createElement("dd");
    dd.textContent = value;
    row.append(dt, dd);
    return row;
  }

  const SAFETY_LABELS = {
    repair_without_vehicle_model: "ยังไม่ระบุรุ่นรถ/ยี่ห้อ",
    repair_without_part_identifier: "ยังไม่ระบุชิ้นส่วน/อาการหลัก",
    price_request_without_subject: "ถามราคาแต่ยังไม่ระบุสิ่งที่ถาม",
    urgent_roadside_case_prioritize_safe_stop: "เคสเร่งด่วนข้างทางให้จอดปลอดภัยก่อน",
    not_a_licensed_mechanical_diagnosis: "ผลลัพธ์นี้ไม่ใช่การวินิจฉัยจากช่างที่มีใบอนุญาต"
  };

  function render(result) {
    $("t2tReadiness").value = result.readiness;
    $("t2tIntent").textContent = `${result.plan.intent.intent} (${result.plan.intent.confidence.toFixed(2)})`;
    $("t2tConfidence").textContent = result.confidence;
    $("t2tMissing").textContent = result.missingSlots.length ? result.missingSlots.join(", ") : "ครบสำหรับระดับนี้";

    const trace = $("t2tTrace");
    clear(trace);
    for (const pass of result.trace) {
      const item = doc.createElement("li");
      item.textContent = `${pass.name} — ${pass.depth}${pass.findings.length ? ` · ${pass.findings.join("; ")}` : ""}`;
      trace.appendChild(item);
    }

    const slots = $("t2tSlots");
    clear(slots);
    slots.append(
      dlRow("vehicle", result.slots.vehicle.join(", ") || "—"),
      dlRow("part", result.slots.part.join(", ") || "—"),
      dlRow("symptom", result.slots.symptom.join(", ") || "—"),
      dlRow("side", result.slots.side.join(", ") || "—"),
      dlRow("urgent", result.slots.urgent.join(", ") || "—"),
      dlRow("entities", result.slots.entities.join(", ") || "—")
    );

    const questions = $("t2tQuestions");
    clear(questions);
    for (const question of result.followUpQuestions) {
      const item = doc.createElement("li");
      item.textContent = question;
      questions.appendChild(item);
    }

    $("t2tLocalReply").textContent = result.localReply;
    $("t2tPrompt").textContent = result.plan.cleanPrompt;

    const safety = $("t2tSafety");
    clear(safety);
    for (const flag of result.safety.flags) {
      const item = doc.createElement("li");
      item.textContent = SAFETY_LABELS[flag] || flag;
      safety.appendChild(item);
    }
    $("t2tFallbackBtn").disabled = false;
  }

  async function interpret(text, level) {
    setStatus("THINKING OFFLINE…", "working");
    const response = await fetch("/api/t2t/interpret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, level })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || "interpret_failed");
    render(payload.result);
    setStatus("OFFLINE READY · NO TOKEN USED", "ok");
  }

  function init() {
    const form = $("t2tForm");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      lastText = $("t2tInput").value;
      try {
        await interpret(lastText, $("t2tLevel").value);
      } catch (error) {
        setStatus(error.message, "error");
      }
    });
    $("t2tFallbackBtn").addEventListener("click", () => {
      if (!lastText) return;
      if (global.ClarifyCompare && typeof global.ClarifyCompare.run === "function") {
        global.ClarifyCompare.run(lastText);
        const target = doc.getElementById("clarify-compare");
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();

  global.T2TOffline = { interpret };
})(typeof window !== "undefined" ? window : globalThis);
