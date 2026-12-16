/* MotorBoy Studio — allowlisted Study Library.
 * User supplies exact URLs. The server reads only owner-allowlisted pages.
 * There is no web search, crawler, link following, or arbitrary URL proxy.
 */
(() => {
  "use strict";

  const STORAGE_KEY = "motorboy.studio.studyLibrary.v1";
  const $ = (selector) => document.querySelector(selector);
  const state = {
    apiAvailable: false,
    durable: false,
    allowlist: { sources: [] },
    candidates: [],
    sources: [],
    knowledge: []
  };

  function text(value, max = 0) {
    const result = String(value ?? "").normalize("NFKC").trim();
    return max > 0 ? result.slice(0, max) : result;
  }

  function normalizeKnowledge(record) {
    if (!record || typeof record !== "object") return null;
    const url = text(record.url || record.source?.url, 2048);
    const summary = text(record.summary, 4000);
    if (!url || !summary) return null;
    return {
      sourceId: text(record.sourceId || record.source_id, 80),
      url,
      title: text(record.title, 300) || url,
      summary,
      keyPoints: (Array.isArray(record.keyPoints) ? record.keyPoints : record.key_points || [])
        .map((point) => text(point, 700)).filter(Boolean).slice(0, 8),
      facts: Array.isArray(record.facts) ? record.facts.slice(0, 10) : [],
      glossary: Array.isArray(record.glossary) ? record.glossary.slice(0, 12) : [],
      reviewQuestions: (Array.isArray(record.reviewQuestions) ? record.reviewQuestions : record.review_questions || [])
        .map((question) => text(question, 400)).filter(Boolean).slice(0, 6),
      contentHash: text(record.contentHash || record.content_hash, 64),
      method: record.method === "model-synthesis" ? "model-synthesis" : "extractive-local",
      model: text(record.model, 200) || null,
      version: Number(record.version) || 1,
      createdAt: text(record.createdAt || record.created_at, 80),
      updatedAt: text(record.updatedAt || record.updated_at, 80)
    };
  }

  function loadLocal() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      state.sources = (Array.isArray(parsed.sources) ? parsed.sources : []).slice(0, 100);
      state.knowledge = (Array.isArray(parsed.knowledge) ? parsed.knowledge : [])
        .map(normalizeKnowledge).filter(Boolean).slice(0, 100);
    } catch {
      state.sources = [];
      state.knowledge = [];
    }
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        schemaVersion: 1,
        sources: state.sources.slice(0, 100),
        knowledge: state.knowledge.slice(0, 100)
      }));
      return true;
    } catch {
      setStatus("error", "บันทึก local study library ไม่สำเร็จ — พื้นที่ browser อาจเต็ม");
      return false;
    }
  }

  async function api(path, options = {}) {
    try {
      const response = await fetch(path, {
        ...options,
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {})
        },
        credentials: "same-origin",
        cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      return { ok: response.ok, status: response.status, payload };
    } catch {
      return { ok: false, status: 0, payload: {} };
    }
  }

  function setStatus(mode, message) {
    const element = $("#studyStatus");
    if (!element) return;
    element.dataset.state = mode;
    element.textContent = message;
  }

  let submitting = false;

  function hasEnabledAllowlist() {
    return state.apiAvailable && Array.isArray(state.allowlist?.sources) && state.allowlist.sources.some((source) =>
      source && source.enabled !== false && Array.isArray(source.origins) && source.origins.length > 0 &&
      Array.isArray(source.pathPrefixes) && source.pathPrefixes.length > 0
    );
  }

  function canStudyUrl(raw) {
    if (!hasEnabledAllowlist()) return false;
    let url;
    try {
      url = new URL(normalizeStudyInput(raw));
    } catch {
      return false;
    }
    if (
      url.protocol !== "https:" || url.username || url.password ||
      /(?:api[-_]?key|access[-_]?token|auth[-_]?token|credential|password|secret|signature|session|(?:^|[_-])(token|key|auth|sig)(?:$|[_-]))/i.test([...url.searchParams.keys()].join(" ")) ||
      /[\\\\\u0000-\u001f\u007f]/.test(url.pathname) || /%(?:2f|5c|2e)/i.test(url.pathname)
    ) return false;
    let decodedPath;
    try { decodedPath = decodeURIComponent(url.pathname); } catch { return false; }
    if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) return false;
    return state.allowlist.sources.some((source) => {
      if (!source || source.enabled === false || !source.origins?.includes(url.origin)) return false;
      return source.pathPrefixes?.some((prefix) => prefix === "/" || decodedPath === prefix || decodedPath.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`));
    });
  }

  async function loadCandidateCatalog() {
    try {
      const response = await fetch("./study/source-catalog.json", {
        credentials: "same-origin",
        cache: "no-store"
      });
      if (!response.ok) throw new Error("candidate_catalog_unavailable");
      const payload = await response.json();
      if (payload?.schemaVersion !== 1 || !Array.isArray(payload.sources)) throw new Error("candidate_catalog_invalid");
      state.candidates = payload.sources.slice(0, 50).filter((source) =>
        source && typeof source.id === "string" && typeof source.name === "string" && typeof source.candidateUrl === "string"
      ).map((source) => ({
        id: text(source.id, 80),
        group: text(source.group, 40),
        name: text(source.name, 180),
        candidateUrl: text(source.candidateUrl, 2048),
        status: text(source.status, 80) || "review-required",
        reason: text(source.reason, 600) || "Access and reuse terms have not been approved.",
        enabled: false
      }));
    } catch {
      state.candidates = [];
    }
  }

  function allowlistSetupMessage() {
    return "ยังไม่มีเว็บไซต์ที่เปิดใช้งานใน allowlist — เจ้าของระบบต้องกำหนด HTTPS origin และ path prefix ก่อน";
  }

  function setBusy(busy) {
    submitting = Boolean(busy);
    const submit = $("#studySubmit");
    if (!submit) return;
    submit.disabled = submitting || !hasEnabledAllowlist();
    const label = submit.querySelector("[data-study-submit-label]") || submit;
    if (label !== submit) {
      label.textContent = submitting ? "กำลังอ่านเว็บและสรุป…" : "ส่งลิงก์และศึกษา";
    }
  }

  function normalizeStudyInput(raw) {
    let value = text(raw, 2048);
    if (!value) return "";
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
      value = `https://${value}`;
    }
    return value;
  }

  function formatStudyError(payload, statusCode) {
    const error = payload?.error || `http_${statusCode}`;
    const map = {
      url_required: "กรุณาวาง URL เว็บไซต์ที่ต้องการให้ศึกษา",
      url_invalid: "รูปแบบ URL ไม่ถูกต้อง — ตัวอย่าง: https://example.com/guide",
      https_required: "รองรับเฉพาะลิงก์ HTTPS เท่านั้น (ขึ้นต้นด้วย https://)",
      url_credentials_forbidden: "ไม่อนุญาต URL ที่มี username/password ฝังอยู่",
      url_query_credentials_forbidden: "ไม่อนุญาต URL ที่มีพารามิเตอร์ token/key/password",
      local_network_forbidden: "ไม่อนุญาต URL ภายในเครื่องหรือ hostname ที่ resolve ไปยัง IP ส่วนตัว",
      study_dns_resolution_failed: "ตรวจสอบ DNS ของเว็บไซต์ไม่สำเร็จ — ลองใหม่ภายหลัง",
      url_not_allowlisted: "URL นี้ไม่อยู่ในรายการที่อนุญาต",
      study_store_not_configured: "ยังไม่ได้ตั้งค่า Supabase",
      store_network_error: "เชื่อมต่อฐานข้อมูล Supabase ไม่ได้ — เปลี่ยนมาเก็บในเครื่องแทน",
      redirect_blocked: payload?.redirectUrl
        ? `หน้าเว็บถูกเปลี่ยนเส้นทางข้ามโดเมนไปยัง ${payload.redirectUrl} — ลองนำลิงก์ปลายทางนั้นมาส่งศึกษาโดยตรง`
        : "หน้าเว็บมีการเปลี่ยนเส้นทางข้ามโดเมน (blocked redirect)",
      unsupported_content_type: "หน้านี้ไม่ใช่หน้าเว็บ HTML/Text ที่อ่านได้ (เช่น PDF/ไฟล์ภาพ)",
      not_enough_readable_text: "หน้าเว็บนี้มีข้อความให้อ่านน้อยเกินไป หรือต้องใช้ JavaScript เพื่อโหลดเนื้อหา",
      study_page_too_large: "หน้าเว็บมีขนาดใหญ่เกิน 1.5 MB",
      study_fetch_timeout: "เว็บไซต์ต้นทางตอบช้าเกินกำหนด (timeout)",
      study_fetch_network_error: "ไม่สามารถเชื่อมต่อเว็บไซต์ต้นทางได้",
      study_fetch_http_error: `เว็บไซต์ต้นทางตอบกลับ HTTP ${payload?.status || "error"}`,
      rate_limited: "ส่งคำขอศึกษาถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่"
    };
    return map[error] || `ศึกษาไม่สำเร็จ: ${error}`;
  }

  function renderAllowlist() {
    const list = $("#studyAllowlist");
    const count = $("#studyAllowlistCount");
    const sources = Array.isArray(state.allowlist?.sources) ? state.allowlist.sources : [];
    const enabled = sources.filter((source) =>
      source && source.enabled !== false && Array.isArray(source.origins) && source.origins.length > 0 &&
      Array.isArray(source.pathPrefixes) && source.pathPrefixes.length > 0
    );
    if (count) count.textContent = String(enabled.length).padStart(2, "0");
    if (!list) return;
    list.replaceChildren();
    if (!sources.length) {
      const info = document.createElement("p");
      info.className = "model-empty";
      info.textContent = "ยังไม่มีเว็บที่อนุญาต — เจ้าของระบบต้องกำหนด HTTPS origin และ path prefix ก่อนจึงจะส่ง URL เพื่อศึกษาได้";
      list.append(info);
    } else if (!enabled.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ไม่มีเว็บไซต์ที่เปิดใช้งานอยู่ใน allowlist";
      list.append(empty);
    } else {
      for (const source of enabled) {
        const item = document.createElement("div");
        item.className = "study-allowlist-item";
        const title = document.createElement("strong");
        title.textContent = text(source.name, 160) || "Allowed website";
        const origins = document.createElement("code");
        origins.textContent = `${source.origins.join(", ")} · ${source.pathPrefixes.join(", ")}`;
        item.append(title, origins);
        list.append(item);
      }
    }
    const submit = $("#studySubmit");
    if (submit && !submitting) submit.disabled = !hasEnabledAllowlist();
  }

  function renderCandidateCatalog() {
    const list = $("#studyCandidateList");
    if (!list) return;
    list.replaceChildren();
    if (!state.candidates.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "Candidate catalog metadata is unavailable; the active Study allowlist remains unchanged.";
      list.append(empty);
      return;
    }
    for (const candidate of state.candidates) {
      const item = document.createElement("article");
      item.className = "study-candidate-item";
      item.dataset.candidateId = candidate.id;
      item.dataset.enabled = "false";
      const head = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = candidate.name;
      const badge = document.createElement("b");
      badge.textContent = `DISABLED · ${candidate.status.toUpperCase()}`;
      head.append(title, badge);
      const url = document.createElement("code");
      url.textContent = candidate.candidateUrl;
      const reason = document.createElement("p");
      reason.textContent = candidate.reason;
      item.append(head, url, reason);
      list.append(item);
    }
  }

  function renderSources() {
    const list = $("#studySources");
    const count = $("#studySourceCount");
    if (count) count.textContent = `${state.sources.length} SOURCES`;
    if (!list) return;
    list.replaceChildren();
    if (!state.sources.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีลิงก์ — วาง URL เว็บไซต์ HTTPS ด้านบนแล้วกดส่งลิงก์และศึกษา";
      list.append(empty);
      return;
    }
    for (const source of state.sources) {
      const article = document.createElement("article");
      article.className = "study-source-item";
      const head = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = source.title || source.url;
      const badge = document.createElement("b");
      badge.textContent = String(source.status || (state.durable ? "queued" : "local-only")).toUpperCase();
      head.append(title, badge);
      const url = document.createElement("code");
      url.textContent = source.url;
      const meta = document.createElement("small");
      const interval = source.refresh_interval_minutes || source.refreshIntervalMinutes;
      const last = source.last_studied_at || source.lastStudiedAt;
      meta.textContent = [
        interval ? `ทบทวนทุก ${Math.round(interval / 60)} ชม.` : "", 
        last ? `ล่าสุด ${new Date(last).toLocaleString("th-TH")}` : "ยังไม่ได้ศึกษา"
      ].filter(Boolean).join(" · ");
      const actions = document.createElement("div");
      actions.className = "atlas-memory-actions";
      const run = document.createElement("button");
      run.type = "button";
      run.textContent = "ศึกษาเดี๋ยวนี้";
      run.dataset.studyRun = source.id || source.url;
      run.dataset.studyKind = source.id ? "id" : "url";
      actions.append(run);
      article.append(head, url, meta, actions);
      list.append(article);
    }
  }

  function renderKnowledge() {
    const list = $("#studyKnowledge");
    const count = $("#studyKnowledgeCount");
    if (count) count.textContent = `${state.knowledge.length} NOTES`;
    if (!list) return;
    list.replaceChildren();
    if (!state.knowledge.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = state.durable
        ? "ยังไม่มี study notes — ส่งลิงก์แล้วกดศึกษาเดี๋ยวนี้"
        : "ยังไม่มี study notes — ส่งลิงก์ด้านบนเพื่อเริ่มอ่านและสรุปทันที (เก็บในเครื่อง / Export JSON ได้)";
      list.append(empty);
      return;
    }
    for (const note of state.knowledge) {
      const article = document.createElement("article");
      article.className = "study-knowledge-item";
      const head = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = note.title;
      const method = document.createElement("b");
      method.textContent = note.method === "model-synthesis" ? "MODEL SYNTHESIS" : "EXTRACTIVE LOCAL";
      head.append(title, method);
      const summary = document.createElement("p");
      summary.textContent = note.summary;
      const points = document.createElement("ul");
      for (const point of note.keyPoints.slice(0, 5)) {
        const item = document.createElement("li");
        item.textContent = point;
        points.append(item);
      }
      const link = document.createElement("a");
      link.href = note.url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = note.url;
      const meta = document.createElement("small");
      meta.textContent = [
        `v${note.version}`,
        note.updatedAt ? new Date(note.updatedAt).toLocaleString("th-TH") : "",
        state.durable ? "DURABLE MODEL KNOWLEDGE" : "LOCAL ONLY — NOT MODEL-WIDE MEMORY"
      ].filter(Boolean).join(" · ");
      article.append(head, summary);
      if (note.keyPoints.length) article.append(points);
      article.append(link, meta);
      list.append(article);
    }
  }

  function renderAll() {
    renderAllowlist();
    renderCandidateCatalog();
    renderSources();
    renderKnowledge();
    const durable = $("#studyDurable");
    if (durable) durable.textContent = state.durable ? "SUPABASE" : "LOCAL / EXPORT";
  }

  async function refresh() {
    const candidates = loadCandidateCatalog();
    const status = await api("./api/study/status");
    await candidates;
    if (!status.ok) {
      state.apiAvailable = false;
      try {
        const response = await fetch("./study/allowlist.json", { cache: "no-store" });
        if (response.ok) state.allowlist = await response.json();
      } catch {
        state.allowlist = { sources: [] };
      }
      state.durable = false;
      loadLocal();
      renderAll();
      setStatus("error", "Study API ไม่พร้อม — เปิดผ่าน serverless deployment เพื่อดึงเนื้อหาจากเว็บไซต์");
      return;
    }
    state.apiAvailable = true;
    state.allowlist = status.payload.allowlist || { sources: [] };
    state.durable = status.payload.store?.durable === true;
    if (state.durable) {
      const [sources, knowledge] = await Promise.all([
        api("./api/study/sources"),
        api("./api/study/knowledge?limit=50")
      ]);
      if (!sources.ok || !knowledge.ok) {
        state.durable = false;
        loadLocal();
        setStatus("ready", "ALLOWLIST ONLY · Supabase ไม่ตอบสนอง — ใช้ local/export สำหรับ notes; URL ยังถูกจำกัดด้วย HTTPS origin/path ที่อนุญาต");
      } else {
        state.sources = sources.payload.sources || [];
        state.knowledge = (knowledge.payload.results || []).map(normalizeKnowledge).filter(Boolean);
        setStatus("ready", `ALLOWLIST ONLY · ${state.knowledge.length} durable notes · อ่านเฉพาะ HTTPS origin/path ที่อนุญาต`);
      }
    } else {
      loadLocal();
      setStatus("ready", "ALLOWLIST ONLY · Supabase ยังไม่พร้อม — notes เป็น local/export และ URL ยังจำกัดตาม allowlist");
    }
    renderAll();
  }

  async function runStudy(body) {
    if (!hasEnabledAllowlist()) {
      setStatus("error", allowlistSetupMessage());
      return null;
    }
    setBusy(true);
    setStatus("loading", "กำลังอ่าน URL และ compile study notes…");
    try {
      const response = await api("./api/study/run", {
        method: "POST",
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        setStatus("error", formatStudyError(response.payload, response.status));
        return null;
      }
      const note = normalizeKnowledge(response.payload.knowledge);
      if (!note) {
        setStatus("error", "เซิร์ฟเวอร์ส่ง study notes กลับมาไม่ถูกต้อง");
        return null;
      }
      if (response.payload.durable) {
        await refresh();
      } else {
        const sourceUrl = response.payload.source?.url || note.url;
        const source = {
          url: sourceUrl,
          title: note.title,
          status: "local-only",
          refreshIntervalMinutes: Number($("#studyRefresh")?.value || 24) * 60,
          lastStudiedAt: note.updatedAt
        };
        state.sources = [source, ...state.sources.filter((entry) => entry.url !== sourceUrl)].slice(0, 100);
        state.knowledge = [note, ...state.knowledge.filter((entry) => entry.url !== note.url)].slice(0, 100);
        saveLocal();
        state.durable = false;
        renderAll();
        setStatus("ready", `ศึกษาสำเร็จ: ${note.title} · ${note.method === "model-synthesis" ? "model synthesis" : "extractive local"} · บันทึกในเครื่องแล้ว`);
      }
      return note;
    } finally {
      setBusy(false);
    }
  }

  async function submitStudy(event) {
    event.preventDefault();
    if (submitting) return;
    if (!hasEnabledAllowlist()) {
      setStatus("error", allowlistSetupMessage());
      return;
    }
    const input = $("#studyUrl");
    const url = normalizeStudyInput(input?.value);
    const refreshHours = Number($("#studyRefresh")?.value || 24);
    if (!url) {
      setStatus("error", "กรุณาวาง URL เว็บไซต์ที่ต้องการให้ศึกษา");
      input?.focus();
      return;
    }
    if (input && input.value !== url) input.value = url;

    if (!state.durable) {
      await runStudy({ url, refreshHours });
      return;
    }

    setBusy(true);
    setStatus("loading", "กำลังตรวจสอบและบันทึก URL…");
    let submitted;
    try {
      submitted = await api("./api/study/sources", {
        method: "POST",
        body: JSON.stringify({ url, refreshHours })
      });
    } catch {
      submitted = { ok: false, status: 0, payload: {} };
    } finally {
      setBusy(false);
    }

    const err = submitted.payload?.error;
    if (
      err === "study_store_not_configured" ||
      err === "store_network_error" ||
      err === "store_request_aborted" ||
      submitted.status >= 500 ||
      submitted.status === 0
    ) {
      state.durable = false;
      await runStudy({ url, refreshHours });
      return;
    }
    if (!submitted.ok) {
      setStatus("error", formatStudyError(submitted.payload, submitted.status));
      return;
    }
    await runStudy({ sourceId: submitted.payload.source?.id, refreshHours });
  }

  function exportKnowledge() {
    const payload = {
      schema: "motorboy.study-library.v1",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      durable: state.durable,
      sources: state.sources,
      knowledge: state.knowledge
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `motorboy-study-library-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setStatus("ready", `Export ${state.knowledge.length} study notes แล้ว`);
  }

  function bind() {
    if (!$("#study")) return;
    loadLocal();
    renderAll();
    refresh();
    $("#studyForm")?.addEventListener("submit", submitStudy);
    $("#studyExport")?.addEventListener("click", exportKnowledge);
    $("#studyRefreshButton")?.addEventListener("click", refresh);
    $("#studySources")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-study-run]");
      if (!button) return;
      if (button.dataset.studyKind === "id") runStudy({ sourceId: button.dataset.studyRun });
      else runStudy({ url: button.dataset.studyRun, refreshHours: Number($("#studyRefresh")?.value || 24) });
    });
  }

  window.MotorBoyStudy = Object.freeze({
    normalizeKnowledge,
    normalizeStudyInput,
    hasEnabledAllowlist,
    canStudyUrl,
    constants: Object.freeze({
      storageKey: STORAGE_KEY,
      mode: "allowlist-only",
      webSearch: false,
      crawling: false,
      linkFollowing: false,
      candidateSourcesEnabled: false
    })
  });

  bind();
})();
