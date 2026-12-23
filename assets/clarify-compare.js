"use strict";

// Clarify-Then-Compare browser client.
// Local analysis plan comes from /api/clarify/analyze; the compare run calls
// /api/clarify/compare which executes the cheap-local literal adapter and,
// only when GEMINI_API_KEY is configured, the expensive adapter.

(function attachClarifyCompare(global) {
  const doc = global.document;

  function $(id) { return doc.getElementById(id); }

  function setStatus(message, state) {
    const node = $("clarifyStatus");
    if (!node) return;
    node.textContent = message;
    node.dataset.state = state || "idle";
  }

  function clearList(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  async function analyze() {
    const text = $("clarifyInput").value;
    setStatus("ANALYZING", "working");
    const response = await fetch("/api/clarify/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || "analyze_failed");

    $("clarifyIntent").textContent = `${payload.plan.intent.intent} (confidence ${payload.plan.intent.confidence.toFixed(2)})`;
    $("clarifyEntities").textContent = payload.plan.entities.length
      ? payload.plan.entities.map((entity) => entity.raw).join(", ")
      : "—";
    $("clarifyGapCount").textContent = String(payload.plan.ambiguities.length);
    const gapList = $("clarifyGaps");
    clearList(gapList);
    for (const gap of payload.plan.ambiguities) {
      const item = doc.createElement("li");
      item.textContent = `${gap.label} — ${gap.suggestion}`;
      gapList.appendChild(item);
    }
    $("clarifyPrompt").textContent = payload.plan.cleanPrompt;
    $("clarifyRunCompare").disabled = false;
    setStatus("PLAN READY", "ok");
  }

  function metricRow(label, cheap, expensive) {
    const row = doc.createElement("div");
    const dt = doc.createElement("dt");
    dt.textContent = label;
    const dd = doc.createElement("dd");
    dd.textContent = `local ${cheap} · expensive ${expensive}`;
    row.append(dt, dd);
    return row;
  }

  async function compare(forcedText) {
    const text = typeof forcedText === "string" && forcedText.trim() ? forcedText : $("clarifyInput").value;
    if (!text.trim()) return;
    setStatus("RUNNING COMPARE", "working");
    $("clarifyRunCompare").disabled = true;
    try {
      const response = await fetch("/api/clarify/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "compare_failed");
      const cheap = payload.results.cheap;
      const expensive = payload.results.expensive;
      $("clarifyCheapCard").hidden = false;
      $("clarifyCheapModel").textContent = cheap.model || "cheap-local";
      $("clarifyCheapOut").textContent = cheap.text;

      $("clarifyExpensiveCard").hidden = false;
      $("clarifyExpensiveModel").textContent = expensive.available ? expensive.model : "unavailable";
      $("clarifyExpensiveReason").textContent = expensive.available
        ? "พร้อมใช้งานในรอบนี้"
        : (expensive.reason || "ไม่มี provider key จึงไม่เรียกโมเดลใหญ่");
      $("clarifyExpensiveOut").textContent = expensive.available ? expensive.text : "(ไม่มีผลลัพธ์ในรอบนี้)";

      const metrics = payload.comparison.metrics;
      const box = $("clarifyMetrics");
      clearList(box);
      box.append(
        metricRow("available", metrics.cheap.available, metrics.expensive.available),
        metricRow("latencyMs", metrics.cheap.latencyMs, metrics.expensive.latencyMs),
        metricRow("chars", metrics.cheap.chars, metrics.expensive.chars),
        metricRow("entitiesKept", `${metrics.cheap.entitiesKept}/${metrics.cheap.entitiesTotal}`, `${metrics.expensive.entitiesKept}/${metrics.expensive.entitiesTotal}`),
        metricRow("unknownRequests", metrics.cheap.unknownRequests, metrics.expensive.unknownRequests),
        metricRow("hedgingPhrases", metrics.cheap.hedgingPhrases, metrics.expensive.hedgingPhrases),
        metricRow("certaintyClaims", metrics.cheap.certaintyClaims, metrics.expensive.certaintyClaims),
        metricRow("structuredLines", metrics.cheap.structuredLines, metrics.expensive.structuredLines)
      );

      const observations = $("clarifyObservations");
      clearList(observations);
      for (const note of payload.comparison.observations) {
        const item = doc.createElement("li");
        item.textContent = note;
        observations.appendChild(item);
      }
      setStatus("COMPARE DONE · METRICS ARE PATTERN-LEVEL", "ok");
    } catch (error) {
      setStatus(`COMPARE FAILED: ${error.message}`, "error");
    } finally {
      $("clarifyRunCompare").disabled = false;
    }
  }

  function init() {
    const form = $("clarifyForm");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      try { await analyze(); } catch (error) { setStatus(error.message, "error"); }
    });
    $("clarifyRunCompare").addEventListener("click", () => { compare().catch(() => undefined); });
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  global.ClarifyCompare = { analyze, run: (text) => compare(text).catch(() => undefined) };
})(typeof window !== "undefined" ? window : globalThis);
