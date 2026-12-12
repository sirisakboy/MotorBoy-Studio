(() => {
  "use strict";

  const CORE_URL = "./brand/rcmb/brand-core.v1.json";
  const STORAGE_KEY = "motorboy.rcmb.adapters.v1";
  const $ = (selector) => document.querySelector(selector);
  const form = $("#rcmbConfigForm");
  const appSelect = $("#rcmbAppSelect");
  const status = $("#rcmbConfigStatus");
  const preview = $("#rcmbConfigPreview");
  const fields = {
    enabled: $("#rcmbEnabled"),
    role: $("#rcmbRole"),
    focus: $("#rcmbFocus"),
    priorities: $("#rcmbPriorities"),
    vocabulary: $("#rcmbVocabulary"),
    capabilities: $("#rcmbCapabilities"),
    voice: $("#rcmbVoice"),
    outfit: $("#rcmbOutfit"),
    presentation: $("#rcmbPresentation")
  };

  let core = null;
  let adapters = [];
  let overrides = {};

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function splitList(value) {
    return String(value || "").split("\n").map((item) => item.trim()).filter(Boolean).slice(0, 24);
  }

  function readOverrides() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function getAdapter(appId) {
    const base = adapters.find((item) => item.appId === appId);
    if (!base) return null;
    const saved = overrides[appId];
    return saved && typeof saved === "object" ? { ...clone(base), ...clone(saved) } : clone(base);
  }

  function setStatus(message, state = "idle") {
    status.textContent = message;
    status.dataset.state = state;
  }

  function renderPreview(adapter) {
    preview.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = adapter.label || adapter.appId;
    const role = document.createElement("p");
    role.textContent = adapter.role || "No role configured";
    const focus = document.createElement("small");
    focus.textContent = (adapter.focus || []).slice(0, 3).join(" · ") || "No focus configured";
    const state = document.createElement("span");
    state.className = "rcmb-preview-state";
    state.textContent = adapter.enabled === false ? "ADAPTER DISABLED" : "RCMB CORE · ACTIVE";
    preview.append(title, role, focus, state);
  }

  function renderAdapter() {
    const adapter = getAdapter(appSelect.value);
    if (!adapter) return;
    fields.enabled.checked = adapter.enabled !== false;
    fields.role.value = adapter.role || "";
    fields.focus.value = (adapter.focus || []).join("\n");
    fields.priorities.value = (adapter.priorities || []).join("\n");
    fields.vocabulary.value = adapter.vocabulary || "";
    fields.capabilities.value = (adapter.capabilities || []).join("\n");
    fields.voice.value = adapter.presentation?.voice || "host-default";
    fields.outfit.value = adapter.presentation?.outfit || "host-default";
    fields.presentation.value = adapter.presentation?.surface || "host-default";
    renderPreview(adapter);
    setStatus(overrides[adapter.appId] ? "มีการตั้งค่าเฉพาะแอป · Local" : "ใช้ค่าเริ่มต้นจาก Brand Core", "ready");
  }

  function saveAdapter(event) {
    event.preventDefault();
    const appId = appSelect.value;
    const base = adapters.find((item) => item.appId === appId);
    if (!base) return;
    const next = {
      ...clone(base),
      enabled: fields.enabled.checked,
      role: fields.role.value.trim().slice(0, 240),
      focus: splitList(fields.focus.value),
      priorities: splitList(fields.priorities.value),
      vocabulary: fields.vocabulary.value.trim().slice(0, 240),
      capabilities: splitList(fields.capabilities.value),
      presentation: {
        voice: fields.voice.value,
        outfit: fields.outfit.value,
        surface: fields.presentation.value
      }
    };
    overrides[appId] = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
      renderPreview(next);
      setStatus("บันทึกโปรไฟล์แล้วในอุปกรณ์นี้", "success");
    } catch {
      setStatus("บันทึกไม่ได้ · พื้นที่จัดเก็บไม่พร้อมใช้งาน", "error");
    }
  }

  function resetAdapter() {
    const appId = appSelect.value;
    delete overrides[appId];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
      renderAdapter();
      setStatus("คืนค่าเริ่มต้นจาก Brand Core แล้ว", "success");
    } catch {
      setStatus("คืนค่าไม่สำเร็จ · Local Storage ใช้งานไม่ได้", "error");
    }
  }

  async function init() {
    if (!form || !appSelect) return;
    try {
      const response = await fetch(CORE_URL, { cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("core_fetch_failed");
      core = await response.json();
      adapters = Array.isArray(core.adapters) ? core.adapters : [];
      if (!adapters.length) throw new Error("adapters_missing");
      overrides = readOverrides();
      appSelect.replaceChildren();
      adapters.forEach((adapter) => {
        const option = document.createElement("option");
        option.value = adapter.appId;
        option.textContent = adapter.label || adapter.appId;
        appSelect.append(option);
      });
      appSelect.addEventListener("change", renderAdapter);
      form.addEventListener("submit", saveAdapter);
      $("#rcmbResetProfile")?.addEventListener("click", resetAdapter);
      renderAdapter();
      setStatus(`Brand Core v${core.version || "unknown"} · ${adapters.length} app profiles loaded`, "ready");
    } catch {
      setStatus("โหลด Brand Core ไม่สำเร็จ · ตรวจสอบไฟล์และการเชื่อมต่อ", "error");
      form.querySelectorAll("input, textarea, select, button").forEach((element) => { element.disabled = true; });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
