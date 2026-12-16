(() => {
  "use strict";

  // MotorBoy Studio AI — mascot client for the vendored motorboy-shop backend.
  // The browser sends no secrets. It may pass a user-selected Gemini key only when
  // the user explicitly enables that option; the default route uses server env/cascade.
  const DB_NAME = "motorboy-shop-ai";
  const DB_VERSION = 1;
  const KNOWLEDGE_STORE = "knowledge";
  const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
  const MAX_IMAGE_EDGE = 1280;
  const IMAGE_JPEG_QUALITY = 0.82;
  const MAX_HISTORY = 6;
  const ACTION_NAMES = new Set([
    "create_job", "create_invoice", "update_stock", "add_customer",
    "update_job_status", "schedule_calendar", "sync_store",
    "scan_low_stock", "open_tool"
  ]);
  const SOURCE_LABELS = {
    gemini: "GEMINI",
    workers_ai: "WORKERS AI",
    backup_ai: "PUBLIC AI",
    offline_isan: "OFFLINE ISAN",
    offline_local: "LOCAL OFFLINE"
  };
  const BRAND_POSE_SOURCES = Object.freeze({
    idle: "./assets/mascot/rcmb-poses/01_idle.webp",
    welcome: "./assets/mascot/rcmb-poses/02_welcome.webp",
    explain: "./assets/mascot/rcmb-poses/03_explain.webp",
    think: "./assets/mascot/rcmb-poses/04_think.webp",
    work: "./assets/mascot/rcmb-poses/05_working.webp",
    scan: "./assets/mascot/rcmb-poses/06_scanning.webp",
    connect: "./assets/mascot/rcmb-poses/07_connecting.webp",
    wait: "./assets/mascot/rcmb-poses/08_waiting.webp",
    happy: "./assets/mascot/rcmb-poses/09_success.webp",
    alert: "./assets/mascot/rcmb-poses/10_alert.webp",
    serious: "./assets/mascot/rcmb-poses/11_error.webp",
    tired_happy: "./assets/mascot/rcmb-poses/12_tired_happy.webp"
  });
  const FALLBACK_BRAND_STATES = Object.freeze({
    idle: { pose: "idle" },
    thinking: { pose: "think" },
    explaining: { pose: "explain" },
    processing: { pose: "work" },
    waiting: { pose: "wait" },
    success: { pose: "happy" },
    warning: { pose: "alert" },
    error: { pose: "serious" },
    offline: { pose: "offline" },
    cancelled: { pose: "idle" }
  });
  const LEGACY_POSE_SOURCES = Object.freeze({
    offline: "./assets/mascot/ai-poses/pose-offline.webp",
    offlineMedia: "./assets/mascot/ai-poses/pose-offline-media.webp"
  });
  const CONTEXTS = {
    home: {
      title: "AI Home",
      focus: "ศูนย์รวมงาน AI ของอู่ ถามงานซ่อม อะไหล่ คิวงาน หรือความรู้เทคนิคได้จากจุดเดียว",
      prompt: "ช่วยสรุปแนวทางดูแลรถและงานที่ควรทำต่อ"
    },
    workshop: {
      title: "RCMB Workshop Assistant",
      focus: "ช่วยช่างรับรถ วินิจฉัยอาการ และวางแผนงานซ่อมโดยไม่รัน action อัตโนมัติ",
      prompt: "ช่วยวางแผนรับรถและตรวจอาการเบื้องต้น"
    },
    diagnostic: {
      title: "Vehicle Center · Diagnostic Knowledge",
      focus: "วินิจฉัยจากอาการและค่าที่วัดได้จริง ไม่ฟันธงอะไหล่ก่อนตรวจ",
      prompt: "ช่วยวินิจฉัยอาการรถจากข้อมูลที่วัดได้"
    },
    parts: {
      title: "Parts & Inventory · Parts Knowledge",
      focus: "แยกชื่ออะไหล่ ระบบที่ใช้ และข้อควรระวังก่อนสั่งของ โดยอิงคลังความรู้ร้าน",
      prompt: "ช่วยระบุอะไหล่และตรวจความเข้ารุ่นก่อนสั่ง"
    },
    mascot: {
      title: "RCMB Mascot",
      focus: "คุยกับน้อง Racing MotorBoy ผู้ช่วยช่างประจำร้าน ตอบภาษาอีสานเป็นหลักและคงศัพท์ช่างตามมาตรฐาน",
      prompt: "สวัสดีน้องบอย ช่วยแนะนำวิธีใช้งาน MotorBoy Studio AI"
    },
    assistant: {
      title: "AI Workshop Assistant",
      focus: "วิเคราะห์อาการ แนวตรวจ อะไหล่ และขั้นตอนงานซ่อมอย่างเป็นลำดับ",
      prompt: "ช่วยวิเคราะห์อาการและเรียงลำดับการตรวจจากต้นทุนต่ำไปสูง"
    },
    technical: {
      title: "Technical Library",
      focus: "ค้นความรู้เทคนิคจากคลังร้าน พร้อมแยกสิ่งที่ทราบออกจากสิ่งที่ต้องวัดหน้างาน",
      prompt: "ค้นคลังเทคนิคเรื่องการตั้งศูนย์และบำรุงรักษารถ"
    },
    analysis: {
      title: "MotorBoy Studio · Analysis",
      focus: "วิเคราะห์ภาพที่ช่างแนบพร้อมอาการที่พิมพ์ หากโมเดล vision ไม่พร้อมต้องแจ้งตรงๆ",
      prompt: "วิเคราะห์อาการจากภาพนี้และบอกส่วนที่ต้องตรวจต่อ"
    }
  };

  const state = {
    context: "home",
    history: [],
    sending: false,
    image: null,
    sessionId: `studio-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    records: [],
    brand: null,
    interactionState: "idle"
  };

  const byId = (id) => document.getElementById(id);
  let brandController = null;
  if (typeof window.RCMBBrand?.createController === "function") {
    try {
      brandController = window.RCMBBrand.createController({
        element: byId("mascotPose"),
        assetBaseUrl: "./assets/mascot/",
        interactionStates: FALLBACK_BRAND_STATES
      });
    } catch (error) {
      console.warn("[RCMB] presentation SDK unavailable; using the Studio image fallback", error?.message || error);
    }
  }

  function iconUse(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function scrollToSection(id) {
    const target = byId(id);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function normalizeBrandProfile(profile) {
    if (!profile || profile.appId !== "motorboy-studio" || profile.defaultResponseLanguage !== "isan" || !profile.interactionStates || typeof profile.interactionStates !== "object") return null;
    const interactionStates = {};
    for (const [name, stateInfo] of Object.entries(profile.interactionStates)) {
      const pose = typeof stateInfo?.pose === "string" ? stateInfo.pose : "";
      if (FALLBACK_BRAND_STATES[name] && (BRAND_POSE_SOURCES[pose] || pose === "offline")) {
        interactionStates[name] = { pose };
      }
    }
    if (!interactionStates.idle || !interactionStates.success || !interactionStates.processing) return null;
    return {
      appId: "motorboy-studio",
      label: String(profile.label || "MotorBoy Studio").slice(0, 80),
      coreVersion: String(profile.coreVersion || "").slice(0, 32),
      coreStatus: String(profile.coreStatus || "").slice(0, 24),
      defaultResponseLanguage: "isan",
      interactionStates
    };
  }

  function setPose(mode, evidence = {}) {
    const image = byId("mascotPose");
    if (!image) return false;

    // The media-unavailable illustration is a Studio-specific visual fallback,
    // not one of the shared interaction states exposed by the portable SDK.
    if (mode === "offlineMedia") {
      const source = LEGACY_POSE_SOURCES.offlineMedia;
      if (!image.src.endsWith(source.replace("./", ""))) image.src = source;
      image.dataset.rcmbState = mode;
      return true;
    }

    if (brandController) {
      const applied = brandController.setState(mode, evidence);
      if (applied && Object.hasOwn(FALLBACK_BRAND_STATES, mode)) state.interactionState = mode;
      else if (!Object.hasOwn(FALLBACK_BRAND_STATES, mode)) state.interactionState = "idle";
      return applied;
    }

    if (!Object.hasOwn(FALLBACK_BRAND_STATES, mode)) {
      console.warn(`[RCMB] unknown interaction state: ${String(mode)}; falling back to idle`);
      return setPose("idle");
    }
    if (mode === "success" && evidence.verified !== true) {
      console.warn("[RCMB] success pose requires a verified host-operation result");
      return false;
    }
    if (mode === "processing" && (typeof evidence.operationId !== "string" || !evidence.operationId.trim())) {
      console.warn("[RCMB] processing pose requires an active host-operation id");
      return false;
    }
    const definition = state.brand?.interactionStates?.[mode] || FALLBACK_BRAND_STATES[mode];
    const pose = definition?.pose || "idle";
    const source = BRAND_POSE_SOURCES[pose] || (pose === "offline" ? LEGACY_POSE_SOURCES.offline : "") || BRAND_POSE_SOURCES.idle;
    if (!image.src.endsWith(source.replace("./", ""))) image.src = source;
    image.dataset.rcmbState = mode;
    state.interactionState = mode;
    return true;
  }

  function setInteractionState(name, evidence = {}) {
    return setPose(name, evidence);
  }

  function applyBrandProfile(value) {
    const profile = normalizeBrandProfile(value);
    if (!profile) return false;
    if (brandController && !brandController.configure(profile.interactionStates)) return false;
    state.brand = profile;
    const detail = byId("mascotBackendStatus");
    if (detail) {
      detail.textContent = `motorboy-shop · RCMB Core ${profile.coreVersion || "1.0.0"}${profile.coreStatus === "draft" ? " · DRAFT" : ""}`;
      detail.dataset.brandCoreVersion = profile.coreVersion || "unknown";
    }
    setPose(state.interactionState || "idle");
    return true;
  }

  function setPoseForMeta(meta) {
    if (!meta) {
      setPose("idle");
      return;
    }
    if (meta.mediaAnalyzed === false) setPose("offlineMedia");
    else if (meta.source === "offline_isan" || meta.source === "offline_local") setPose("offline");
    else setPose("explaining");
  }

  function setHealth(mode, label) {
    const badge = byId("mascotHealth");
    const detail = byId("mascotBackendStatus");
    if (badge) {
      badge.dataset.state = mode;
      const text = badge.querySelector("span:last-child");
      if (text) text.textContent = label;
    }
    if (detail) detail.dataset.state = mode;
  }

  async function refreshHealth() {
    setHealth("checking", "CHECKING BACKEND");
    if (typeof window.fetch !== "function") {
      const offlineReady = typeof window.MotorBoyOfflineAI?.answerOfflineIsan === "function";
      setHealth(offlineReady ? "local" : "offline", offlineReady ? "LOCAL-0.1 READY" : "BACKEND UNAVAILABLE");
      const privacy = byId("mascotPrivacyStatus");
      const privacyNote = byId("mascotPrivacyNote");
      if (privacy) privacy.textContent = "Public AI status unknown";
      if (privacyNote) privacyNote.textContent = "เบราว์เซอร์นี้ไม่มี fetch — ใช้ Local-0.1 เท่านั้น อย่าส่งข้อมูลลับจนกว่าจะตรวจสอบการตั้งค่าออนไลน์ได้";
      return;
    }
    try {
      const response = await window.fetch("/api/mascot/health", {
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      if (!response.ok) throw new Error(`health_${response.status}`);
      const health = await response.json();
      if (health?.ok !== true) throw new Error("health_not_ok");
      applyBrandProfile(health.brand);
      const cloud = health.ai?.geminiKeyConfigured ? "GEMINI READY" : "CASCADE READY";
      setHealth("online", `${cloud} · LOCAL-0.1`);
      const source = byId("mascotSourceCommit");
      if (source && health.source?.commit) source.textContent = `motorboy-shop@${health.source.commit.slice(0, 7)}`;
      const endpoint = byId("mascotEndpointStatus");
      if (endpoint) endpoint.textContent = "SERVERLESS / SSE";
      const publicAiSetting = health.ai?.publicAiFallback?.enabled;
      const privacy = byId("mascotPrivacyStatus");
      const privacyNote = byId("mascotPrivacyNote");
      if (typeof publicAiSetting === "boolean") {
        if (privacy) privacy.textContent = publicAiSetting ? "Public AI when online" : "Public AI disabled";
        if (privacyNote) {
          privacyNote.textContent = publicAiSetting
            ? "ออนไลน์อาจส่งคำถามและบริบทที่เกี่ยวข้องให้ AI provider/Public AI — อย่าส่งข้อมูลลับ · AI อาจคลาดเคลื่อน ต้องตรวจหน้างานจริง"
            : "ปิด Public AI แล้ว — ยังอาจใช้คีย์เซิร์ฟเวอร์เมื่อออนไลน์ · อย่าส่งข้อมูลลับ · ต้องตรวจหน้างานจริง";
        }
      } else {
        if (privacy) privacy.textContent = "Public AI status unknown";
        if (privacyNote) {
          privacyNote.textContent = "Health ไม่ได้ระบุสถานะ Public AI — อย่าส่งข้อมูลลับ จนกว่าจะยืนยันการตั้งค่าได้";
        }
      }
    } catch {
      const offlineReady = typeof window.MotorBoyOfflineAI?.answerOfflineIsan === "function";
      setHealth("local", offlineReady ? "LOCAL-0.1 READY" : "BACKEND UNAVAILABLE");
      const privacy = byId("mascotPrivacyStatus");
      const privacyNote = byId("mascotPrivacyNote");
      if (privacy) privacy.textContent = "Public AI status unknown";
      if (privacyNote) {
        privacyNote.textContent = "ยังตรวจสอบ health ไม่ได้ — อย่าส่งข้อมูลลับ จนกว่าจะยืนยันสถานะ Public AI ได้";
      }
    }
  }

  function openKnowledgeDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(KNOWLEDGE_STORE)) {
          const store = database.createObjectStore(KNOWLEDGE_STORE, { keyPath: "id" });
          store.createIndex("type", "type", { unique: false });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
    });
  }

  async function loadKnowledgeRecords() {
    let database;
    try {
      database = await openKnowledgeDatabase();
      const records = await new Promise((resolve, reject) => {
        const transaction = database.transaction(KNOWLEDGE_STORE, "readonly");
        const request = transaction.objectStore(KNOWLEDGE_STORE).getAll();
        request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
        request.onerror = () => reject(request.error || new Error("IndexedDB read failed"));
      });
      state.records = records;
      return records;
    } catch {
      state.records = [];
      return [];
    } finally {
      try { database?.close(); } catch { /* optional */ }
    }
  }

  function scoreRecord(record, query) {
    if (!record || typeof record !== "object") return 0;
    const needle = String(query || "").toLowerCase().trim();
    if (!needle) return 1;
    const tags = Array.isArray(record.tags) ? record.tags : [];
    const fields = [record.title, record.content, record.sku, record.source, ...tags]
      .map((value) => String(value || "").toLowerCase());
    const tokens = [...new Set(needle.split(/\s+/).filter((token) => token.length > 1))];
    return fields.reduce((score, field) => {
      if (!field) return score;
      if (field.includes(needle)) return score + 12;
      return score + tokens.filter((token) => field.includes(token)).length * 2;
    }, 0);
  }

  function relevantRecords(query, limit = 8) {
    return state.records
      .filter((record) => record && typeof record === "object" && !Array.isArray(record))
      .map((record) => ({ record, score: scoreRecord(record, query) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || Number(b.record.updatedAt || 0) - Number(a.record.updatedAt || 0))
      .slice(0, limit)
      .map((entry) => entry.record);
  }

  function compactRecord(record) {
    if (!record || typeof record !== "object") return null;
    const hasPrice = record.price !== null && record.price !== undefined && record.price !== "" && Number.isFinite(Number(record.price));
    const hasStock = record.stock !== null && record.stock !== undefined && record.stock !== "" && Number.isFinite(Number(record.stock));
    return {
      id: String(record.id || "").slice(0, 80),
      type: String(record.type || "").slice(0, 40),
      title: String(record.title || "").slice(0, 160),
      sku: String(record.sku || "").slice(0, 80),
      ...(hasPrice ? { price: Number(record.price) } : {}),
      ...(hasStock ? { stock: Number(record.stock) } : {}),
      content: String(record.content || "").slice(0, 600),
      tags: Array.isArray(record.tags) ? record.tags.slice(0, 8).map((tag) => String(tag).slice(0, 40)) : []
    };
  }

  function recordInventoryText(record) {
    const hasPrice = record.price !== null && record.price !== undefined && record.price !== "" && Number.isFinite(Number(record.price));
    const hasStock = record.stock !== null && record.stock !== undefined && record.stock !== "" && Number.isFinite(Number(record.stock));
    return [
      hasPrice ? `ราคา ${Number(record.price)} บาท` : "",
      hasStock ? `สต็อก ${Number(record.stock)}` : ""
    ].filter(Boolean).join(" · ");
  }

  function centralKnowledgeRecord(record) {
    const bikeModel = [record.title, record.sku].filter(Boolean).join(" · ").slice(0, 160);
    const inventory = recordInventoryText(record);
    const symptomPattern = [
      String(record.content || "").slice(0, 500),
      inventory
    ].filter(Boolean).join(" · ").slice(0, 650);
    if (!bikeModel && !symptomPattern) return null;
    return {
      bikeModel,
      symptomPattern,
      recommendedParts: Array.isArray(record.tags) ? record.tags.slice(0, 4).map((tag) => String(tag).slice(0, 60)) : []
    };
  }

  function learnedPartRecord(record) {
    if (record.type !== "product") return null;
    const title = String(record.title || "").trim().slice(0, 120);
    if (!title) return null;
    const names = [title, String(record.sku || "").trim().slice(0, 80)].filter(Boolean).slice(0, 4);
    return {
      q: title,
      names,
      source: "user",
      ts: Number(record.updatedAt) || Date.now()
    };
  }

  async function buildRequestContext(message) {
    // Read IndexedDB per request so additions/edits in Knowledge Center are not
    // served from a stale chat snapshot.
    const records = (await loadKnowledgeRecords())
      .filter((record) => record && typeof record === "object" && !Array.isArray(record));
    const relevant = relevantRecords(message);
    const compact = relevant.map(compactRecord).filter(Boolean);
    const lowStock = records
      .filter((record) => {
        if (!record || typeof record !== "object") return false;
        const hasStock = record.stock !== null && record.stock !== undefined && record.stock !== "" && Number.isFinite(Number(record.stock));
        return record.type === "product" && hasStock && Number(record.stock) <= 5;
      })
      .slice(0, 12)
      .map((record) => ({
        title: String(record.title || "").slice(0, 120),
        stock: Number(record.stock),
        sku: String(record.sku || "").slice(0, 60)
      }));
    const context = CONTEXTS[state.context] || CONTEXTS.home;
    return {
      knowledgeRecords: compact,
      centralKnowledge: relevant.map(centralKnowledgeRecord).filter(Boolean),
      memories: compact.map((record) => ({
        type: record.type,
        text: [
          record.title,
          record.sku,
          record.content,
          record.tags.length ? `แท็ก: ${record.tags.join(", ")}` : ""
        ].filter(Boolean).join(" · ").slice(0, 700)
      })),
      storeContext: {
        centralKnowledge: compact,
        partsKnowledge: relevant.map(learnedPartRecord).filter(Boolean),
        inventoryStats: {
          totalItems: records.length,
          lowStock
        },
        activeKnowledgeTypes: ["product", "service", "policy", "memory"]
      },
      screenContext: {
        id: state.context,
        title: `MotorBoy Studio AI / ${context.title}`,
        focus: context.focus,
        facts: [
          `Shop AI Database: ${records.length} records in this browser`,
          `Relevant records sent: ${relevant.length}`,
          "Studio has no job/invoice write API; suggested actions require confirmation and export"
        ]
      }
    };
  }

  function stripSuggestionDirectives(value) {
    // RCMB appends hidden quick-reply metadata. It is UI data, not prose for
    // the user; also hide a partially streamed directive until it completes.
    return String(value || "").replace(/<!--\s*SUGGESTIONS\s*:[\s\S]*?(?:-->|$)/gi, "");
  }

  function parseActions(raw) {
    const actions = [];
    const text = stripSuggestionDirectives(raw).replace(/```garage_action\s*([\s\S]*?)```/gi, (_match, payload) => {
      try {
        if (payload.length > 8192 || actions.length >= 4) return "";
        const action = JSON.parse(payload);
        if (action && typeof action === "object" && !Array.isArray(action) && ACTION_NAMES.has(action.action)) actions.push(action);
      } catch { /* malformed model output stays non-executable */ }
      return "";
    }).replace(/```garage_action[\s\S]*$/gi, "")
      .replace(/\n{3,}/g, "\n\n").trim();
    return { text, actions };
  }

  function visibleAssistantText(raw) {
    // Do not flash partial action JSON while an SSE answer is still streaming.
    return stripSuggestionDirectives(raw)
      .replace(/```garage_action[\s\S]*?(?:```|$)/gi, "")
      .replace(/\n{3,}/g, "\n\n")
      .trimStart();
  }

  function responseMetaLabel(meta) {
    if (!meta) return "MOTORBOY STUDIO AI";
    const source = SOURCE_LABELS[meta.source] || String(meta.source || "AI").toUpperCase();
    const model = meta.model ? ` · ${String(meta.model).slice(0, 40)}` : "";
    const department = meta.departmentName ? ` · ${meta.departmentName}` : "";
    const grounded = meta.grounded ? " · GROUNDED" : "";
    return `${source}${model}${department}${grounded}`;
  }

  function addMessage(role, text, options = {}) {
    const list = byId("mascotMessages");
    if (!list) return null;
    const article = document.createElement("article");
    article.className = `mascot-message ${role}`;
    if (options.pending) article.classList.add("pending");

    const avatar = document.createElement("span");
    avatar.className = "mascot-message-avatar";
    if (role === "assistant") {
      const image = document.createElement("img");
      image.src = "./assets/mascot/rcmb-avatar.jpg";
      image.alt = "";
      image.width = 36;
      image.height = 36;
      avatar.append(image);
    } else {
      avatar.textContent = "YOU";
    }

    const body = document.createElement("div");
    body.className = "mascot-message-body";
    const meta = document.createElement("small");
    meta.className = "mascot-message-meta";
    meta.textContent = options.meta || (role === "assistant" ? "RCMB MASCOT" : "ช่าง / ผู้ใช้");
    const bubble = document.createElement("div");
    bubble.className = "mascot-bubble";
    bubble.textContent = text;
    body.append(meta, bubble);
    article.append(avatar, body);
    list.append(article);
    list.scrollTop = list.scrollHeight;
    return { article, bubble, meta, body };
  }

  function addActionCards(message, actions) {
    if (!actions.length || !message?.body) return;
    const wrap = document.createElement("div");
    wrap.className = "mascot-actions";
    for (const action of actions) {
      const card = document.createElement("section");
      card.className = "mascot-action-card";
      const head = document.createElement("div");
      head.className = "mascot-action-head";
      const title = document.createElement("strong");
      title.textContent = String(action.title || action.action).slice(0, 160);
      const target = action.action === "open_tool" && typeof action.data?.tool === "string"
        ? action.data.tool.trim()
        : "";
      const canOpenTool = Boolean(target && window.MotorBoyStudioActions?.canOpenTool?.(target));
      const status = document.createElement("span");
      status.textContent = canOpenTool ? "รอผู้ใช้กดเปิด" : action.action === "open_tool" ? "ไม่อยู่ใน Studio allowlist" : "ยังไม่ดำเนินการ";
      head.append(title, status);
      const summary = document.createElement("p");
      summary.textContent = String(action.summary || "AI เสนอ action นี้จากบริบทสนทนา").slice(0, 500);
      const note = document.createElement("small");
      note.textContent = canOpenTool
        ? "นี่เป็นการนำทางไปยังเครื่องมือใน Studio ที่ allowlist ไว้เท่านั้น · ต้องกดปุ่มเอง · ไม่เรียกคำสั่งโฮสต์หรือ API เขียนข้อมูล"
        : action.action === "open_tool"
          ? "เป้าหมายนี้ไม่มีใน Studio allowlist · ไม่ได้เปิดหรือรัน · ตรวจดู JSON ได้ แต่ไม่มีการเรียก API"
          : "ยังไม่รันใน Studio — ไม่มี API เขียนงาน/บิล/สต็อก คัดลอก JSON เพื่อตรวจทานด้วยตนเองได้";
      const details = document.createElement("details");
      const summaryLabel = document.createElement("summary");
      summaryLabel.textContent = "ดูข้อมูล action";
      const payload = document.createElement("pre");
      payload.textContent = JSON.stringify(action, null, 2);
      details.append(summaryLabel, payload);
      const actionsRow = document.createElement("div");
      actionsRow.className = "mascot-action-buttons";
      if (canOpenTool) {
        const open = document.createElement("button");
        open.type = "button";
        open.className = "button button-small button-primary";
        open.textContent = "เปิดใน MotorBoy Studio";
        open.addEventListener("click", () => {
          const result = window.MotorBoyStudioActions?.openApprovedTool?.(target);
          if (result?.ok) {
            status.textContent = "เปิดแล้ว · LOCAL UI ONLY";
            open.disabled = true;
          } else {
            status.textContent = "เปิดไม่ได้ · ตรวจสอบ Tool Registry";
            open.disabled = true;
          }
        });
        actionsRow.append(open);
      }
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "button button-small button-ghost";
      copy.textContent = "คัดลอก action JSON";
      copy.addEventListener("click", async () => {
        try {
          if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
          await navigator.clipboard.writeText(JSON.stringify(action, null, 2));
          copy.textContent = "คัดลอกแล้ว";
        } catch {
          copy.textContent = "เลือก JSON จากรายละเอียดด้านบน";
          details.open = true;
        }
      });
      actionsRow.append(copy);
      card.append(head, summary, note, details, actionsRow);
      wrap.append(card);
    }
    message.body.append(wrap);
  }

  function localFallback(message, context, mediaAttached) {
    if (typeof window.MotorBoyOfflineAI?.answerOfflineIsan !== "function") return "";
    const matches = relevantRecords(message, 4);
    const transMatch = window.MotorBoyTranslationLab?.lookupForMascot?.(message) || null;
    const knowledgeText = matches.length
      ? [
          "ข้อมูลจาก Shop AI Database ในเครื่อง:",
          ...matches.map((record) => [
            [record.title, record.sku].filter(Boolean).join(" · "),
            record.content,
            recordInventoryText(record),
            record.source ? `ที่มา: ${record.source}` : ""
          ].filter(Boolean).join("\n")),
          "ต้องตรวจสอบกับอะไหล่และหน้างานจริงก่อนฟันธง"
        ].join("\n\n")
      : "";
    const baseAnswer = window.MotorBoyOfflineAI.answerOfflineIsan(message, {
      mediaAttached,
      app: {
        inventory: {
          totalItems: context.storeContext.inventoryStats.totalItems,
          lowStockCount: context.storeContext.inventoryStats.lowStock.length
        }
      }
    }, knowledgeText);
    if (!transMatch) return baseAnswer;
    const transBlock = [
      `[คำแปล + อธิบาย 2 ฝ่าย (กันงง)]`,
      `ไทย: ${transMatch.th} ↔ English: ${transMatch.en}`,
      transMatch.slang ? `ภาษาช่าง/อีสาน: ${transMatch.slang}` : "",
      `ฝั่งลูกค้า (เข้าใจง่าย): ${transMatch.customerExplain}`,
      `ฝั่งช่าง (ตรงจุด): ${transMatch.techExplain}`,
      transMatch.neverConfuse ? `จุดกันงง: ${transMatch.neverConfuse}` : ""
    ].filter(Boolean).join("\n");
    return baseAnswer ? `${baseAnswer}\n\n${transBlock}` : transBlock;
  }

  async function consumeSse(response, onEvent) {
    if (!response.body?.getReader) {
      const text = await response.text();
      for (const line of text.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (!data || data === "[DONE]") continue;
        onEvent(JSON.parse(data));
      }
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (!data || data === "[DONE]") continue;
        onEvent(JSON.parse(data));
      }
    }
  }

  function setSending(sending) {
    state.sending = sending;
    const button = byId("mascotSend");
    const input = byId("mascotInput");
    if (button) {
      button.disabled = sending;
      button.innerHTML = sending
        ? `${iconUse("spark")}<span>กำลังคิด…</span>`
        : `${iconUse("arrow-right")}<span>ส่งถึง RCMB</span>`;
    }
    if (input) input.readOnly = sending;
    const attach = byId("mascotAttach");
    const clear = byId("mascotImageClear");
    if (attach) attach.disabled = sending;
    if (clear) clear.disabled = sending;
    const list = byId("mascotMessages");
    if (list) list.setAttribute("aria-busy", String(sending));
    if (sending) setPose("thinking");
  }

  function staticEndpointError(response) {
    if (response.status === 404 || response.status === 405) return true;
    // API errors are real backend responses (rate limits, validation, 5xx) and
    // must stay visible. Only a successful HTML/JSON body indicates that a
    // static host or SPA fallback answered instead of the SSE function.
    if (!response.ok || !response.headers || typeof response.headers.get !== "function") return false;
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    return Boolean(contentType) && !contentType.includes("text/event-stream");
  }

  async function sendMessage(event) {
    event?.preventDefault();
    if (state.sending) return;
    const input = byId("mascotInput");
    const message = String(input?.value || "").trim();
    if (!message && !state.image) return;

    const outgoing = message || "ช่วยวิเคราะห์ภาพที่แนบและบอกส่วนที่ต้องตรวจต่อ";
    const attachedImage = state.image;
    state.sending = true;
    setSending(true);

    addMessage("user", outgoing + (attachedImage ? "\n📎 แนบภาพ 1 รูป" : ""));
    if (input) input.value = "";
    clearImage();
    const pending = addMessage("assistant", "กำลังอ่านบริบทและเลือกแผนกที่เหมาะกับคำถาม…", {
      pending: true,
      meta: "RCMB · ROUTING"
    });
    if (!pending) {
      setSending(false);
      return;
    }
    pending.article.setAttribute("aria-busy", "true");

    let context = {
      storeContext: { inventoryStats: { totalItems: 0, lowStock: [] } }
    };
    let raw = "";
    let responseMeta = null;
    try {
      context = await buildRequestContext(outgoing);
      if (typeof window.fetch !== "function") throw new TypeError("fetch_unavailable");
      const response = await window.fetch("/api/mascot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({
          message: outgoing,
          images: attachedImage ? [attachedImage] : [],
          history: state.history.slice(-MAX_HISTORY),
          dialect: state.brand?.defaultResponseLanguage || "isan",
          sessionId: state.sessionId,
          knowledgeRecords: context.knowledgeRecords,
          centralKnowledge: context.centralKnowledge,
          memories: context.memories,
          storeContext: context.storeContext,
          screenContext: context.screenContext
        })
      });
      if (!response.ok || staticEndpointError(response)) {
        const failure = await response.json().catch(() => ({}));
        const error = new Error(failure.message || failure.error || `mascot_http_${response.status}`);
        error.status = response.status;
        error.localEndpointUnavailable = response.status === 404 || response.status === 405 || staticEndpointError(response);
        throw error;
      }
      await consumeSse(response, (payload) => {
        if (payload.response) {
          raw += payload.response;
          pending.bubble.textContent = visibleAssistantText(raw);
          pending.article.classList.add("streaming");
          const list = byId("mascotMessages");
          if (list) list.scrollTop = list.scrollHeight;
        }
        if (payload.meta) {
          responseMeta = { ...responseMeta, ...payload.meta };
          pending.meta.textContent = responseMetaLabel(responseMeta);
        }
        if (payload.error) throw new Error(payload.error);
      });
      if (!raw.trim()) throw new Error("empty_mascot_response");
      const parsed = parseActions(raw);
      pending.bubble.textContent = parsed.text || "RCMB เสนอ action ที่ต้องยืนยันด้านล่าง";
      pending.meta.textContent = responseMetaLabel(responseMeta);
      pending.article.classList.remove("pending", "streaming");
      pending.article.setAttribute("aria-busy", "false");
      addActionCards(pending, parsed.actions);
      state.history.push({ role: "user", content: outgoing });
      state.history.push({ role: "assistant", content: parsed.text.slice(0, 4000) });
      state.history = state.history.slice(-MAX_HISTORY);
      setPoseForMeta(responseMeta);
    } catch (error) {
      // Network/static-host failure: use the exact Local-0.1 module from motorboy-shop.
      // HTTP errors such as 429 stay visible instead of being disguised as AI success.
      const canUseLocalFallback = !error.status || error.localEndpointUnavailable === true;
      const fallback = canUseLocalFallback ? localFallback(outgoing, context, Boolean(attachedImage)) : "";
      if (fallback) {
        pending.bubble.textContent = fallback;
        pending.meta.textContent = "LOCAL-0.1 · OFFLINE FALLBACK · motorboy-shop";
        pending.article.classList.remove("pending", "streaming");
        pending.article.setAttribute("aria-busy", "false");
        state.history.push({ role: "user", content: outgoing });
        state.history.push({ role: "assistant", content: fallback.slice(0, 4000) });
        state.history = state.history.slice(-MAX_HISTORY);
        setPose(attachedImage ? "offlineMedia" : "offline");
      } else {
        const messageText = error.status === 429
          ? "ส่งคำถามถี่เกินไป กรุณารอสักครู่แล้วลองใหม่"
          : error.status === 413
            ? "ภาพหรือข้อความมีขนาดใหญ่เกินไป กรุณาลดขนาดภาพแล้วลองใหม่"
            : `ยังติดต่อ backend ไม่ได้: ${String(error.message || error).slice(0, 160)}`;
        pending.bubble.textContent = messageText;
        pending.meta.textContent = "CONNECTION / NOT ANSWERED";
        pending.article.classList.remove("pending", "streaming");
        pending.article.classList.add("error");
        pending.article.setAttribute("aria-busy", "false");
        setPose("error");
      }
    } finally {
      setSending(false);
    }
  }

  function clearImage() {
    state.image = null;
    const input = byId("mascotImageFile");
    const preview = byId("mascotImagePreview");
    const name = byId("mascotImageName");
    const row = byId("mascotImageRow");
    if (input) input.value = "";
    if (preview) {
      preview.hidden = true;
      preview.removeAttribute("src");
    }
    if (name) name.textContent = "";
    if (row) row.hidden = true;
  }

  async function fileToDataUrl(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      throw new Error("รองรับเฉพาะภาพ JPEG, PNG หรือ WebP");
    }
    if (file.size > MAX_IMAGE_BYTES) throw new Error("ภาพใหญ่เกิน 2 MB — กรุณาลดขนาดก่อนแนบ");

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("อ่านไฟล์ภาพไม่สำเร็จ"));
      reader.readAsDataURL(file);
    });

    // Keep the request under Vercel's body limit. If canvas compression is not
    // available (or fails), the original bounded image is used unchanged.
    if (typeof document.createElement !== "function" || typeof Image !== "function") return dataUrl;
    try {
      const image = await new Promise((resolve, reject) => {
        const candidate = new Image();
        candidate.onload = () => resolve(candidate);
        candidate.onerror = () => reject(new Error("image_decode_failed"));
        candidate.src = dataUrl;
      });
      const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
      if (scale >= 1 && file.size <= 1.5 * 1024 * 1024) return dataUrl;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
      canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
      const context = canvas.getContext?.("2d");
      if (!context) return dataUrl;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const compressed = canvas.toDataURL("image/jpeg", IMAGE_JPEG_QUALITY);
      const base64 = compressed.split(",")[1] || "";
      const bytes = Math.floor((base64.length * 3) / 4);
      return bytes <= MAX_IMAGE_BYTES ? compressed : dataUrl;
    } catch {
      return dataUrl;
    }
  }

  async function selectImage(file) {
    const error = byId("mascotImageError");
    if (error) error.textContent = "";
    if (!file) {
      clearImage();
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      state.image = dataUrl;
      const preview = byId("mascotImagePreview");
      const name = byId("mascotImageName");
      const row = byId("mascotImageRow");
      if (preview) {
        preview.src = dataUrl;
        preview.hidden = false;
      }
      if (name) name.textContent = `${file.name} · ${Math.ceil(file.size / 1024)} KB`;
      if (row) row.hidden = false;
    } catch (failure) {
      clearImage();
      if (error) error.textContent = String(failure.message || failure);
    }
  }

  function setContext(name, { prompt = false, focus = true } = {}) {
    if (!CONTEXTS[name]) return;
    state.context = name;
    const context = CONTEXTS[name];
    document.querySelectorAll("[data-studio-context]").forEach((button) => {
      const active = button.dataset.studioContext === name;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const title = byId("mascotContextTitle");
    const focusText = byId("mascotContextFocus");
    if (title) title.textContent = context.title;
    if (focusText) focusText.textContent = context.focus;
    if (prompt) {
      const input = byId("mascotInput");
      if (input) {
        input.value = context.prompt;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    if (focus) byId("mascotInput")?.focus();
  }

  function bind() {
    const form = byId("mascotForm");
    if (!form || form.dataset.bound === "true") return;
    form.dataset.bound = "true";
    form.addEventListener("submit", sendMessage);

    byId("mascotImageFile")?.addEventListener("change", (event) => {
      void selectImage(event.target.files?.[0]);
    });
    byId("mascotImageClear")?.addEventListener("click", clearImage);
    byId("mascotAttach")?.addEventListener("click", () => byId("mascotImageFile")?.click());
    byId("mascotRefreshHealth")?.addEventListener("click", () => void refreshHealth());

    document.querySelectorAll("[data-studio-context]").forEach((button) => {
      button.addEventListener("click", () => {
        const context = button.dataset.studioContext;
        if (context === "knowledge") {
          scrollToSection("shop-ai");
          return;
        }
        if (context === "tools") {
          scrollToSection("tools");
          return;
        }
        if (context === "analysis") {
          setContext("analysis", { prompt: true, focus: false });
          byId("mascotImageFile")?.click();
          return;
        }
        setContext(context, { prompt: button.dataset.studioPrompt === "true" });
      });
    });

    document.querySelectorAll("[data-mascot-prompt]").forEach((button) => {
      button.addEventListener("click", () => {
        const input = byId("mascotInput");
        if (input) {
          input.value = button.dataset.mascotPrompt || "";
          input.focus();
        }
      });
    });

    addMessage("assistant",
      "สวัสดีเด้อ! น้อง RCMB ผู้ช่วยช่างจาก motorboy-shop ใน MotorBoy Studio พร้อมช่วยเบิ่งอาการรถ อะไหล่ คิวงาน หรือรูปแนบเบื้องต้นเด้อ — action ทุกอย่างต้องให้ช่างยืนยันก่อนเสมอ",
      { meta: "RCMB MASCOT · MOTORBOY STUDIO AI" }
    );
    setContext("home", { focus: false });
    void loadKnowledgeRecords();
    void refreshHealth();
  }

  // This file is loaded at the end of <body>, so the chat DOM is already present.
  // Binding immediately also keeps file:// and static-host previews responsive.
  bind();

  // Small deterministic surface for the repository test harness.
  window.MotorBoyMascot = Object.freeze({
    parseActions,
    responseMetaLabel,
    scoreRecord,
    setContext,
    setInteractionState,
    getBrandProfile: () => state.brand ? { ...state.brand, interactionStates: { ...state.brand.interactionStates } } : null,
    buildRequestContext
  });
})();
