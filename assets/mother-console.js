/* MotorBoy Studio — static single-view Mother Console navigation and registry.
 * Existing module handlers, IDs, persistence, APIs and forms remain the source
 * of truth. This file only routes between views and reads their live status.
 */
(() => {
  "use strict";

  const doc = document;
  const $ = (selector, root = doc) => root.querySelector(selector);
  const $$ = (selector, root = doc) => Array.from(root.querySelectorAll(selector));
  const STATUS_LABELS = Object.freeze({
    ready: "พร้อมใช้งาน",
    connected: "เชื่อมต่อแล้ว",
    offline: "ออฟไลน์",
    setup: "ต้องตั้งค่า",
    empty: "ต้องเติมข้อมูล",
    notReady: "ยังไม่พร้อม",
    error: "ผิดพลาด",
    checking: "กำลังตรวจ",
    unknown: "ยังไม่ตรวจ"
  });
  const ROUTE_TITLES = Object.freeze({
    overview: "ภาพรวม",
    apps: "แอพในแบรนด์",
    "mother-tools": "เครื่องมือ",
    menu: "เมนูทั้งหมด",
    categories: "พื้นที่ทำงาน",
    "studio-ai": "RCMB AI",
    repositories: "Repository Vault",
    "shop-ai": "Shop AI Database",
    workbench: "AI Workbench",
    "model-lab": "Model Lab",
    "finance-lab": "Finance Lab",
    "vision-lab": "Video Teacher",
    "game-lab": "Grid Runner",
    "translation-lab": "Translation Lab",
    "rcmb-tts": "RCMB Isan TTS",
    "t2t-offline": "T2T Offline",
    "clarify-compare": "Clarify & Compare",
    study: "Study Library",
    atlas: "Project Atlas",
    "creative-studio": "Creative Studio",
    "commerce-deals": "Commerce & Deals",
    "crypto-lab": "Crypto Lab",
    "news-intelligence": "News Intelligence",
    "live-conversation": "Live Conversation",
    "agent-evolution": "Agent Evolution",
    mcp: "MCP Server",
    "plugin-inventory": "Plugin Inventory",
    "module-detail": "Module Detail",
    "tool-registry": "Tool Registry",
    tools: "Sandbox Tools",
    console: "Shop Console"
  });
  const ROUTE_ALIASES = Object.freeze({
    home: "overview",
    "home-page": "overview",
    workspaces: "categories",
    "workshop-operations": "tools",
    "developer-lab": "tool-registry",
    "shop-ai-database": "shop-ai",
    "video-teacher": "vision-lab",
    "grid-runner": "game-lab",
    "mcp-server": "mcp",
    plugins: "plugin-inventory"
  });
  const MODEL_SUBROUTES = new Set([
    "finance-lab", "vision-lab", "game-lab", "translation-lab",
    "rcmb-tts", "mcp", "plugin-inventory"
  ]);
  const MODEL_ROUTE_GROUP = Object.freeze({
    "finance-lab": "finance",
    "vision-lab": "learning",
    "game-lab": "learning",
    "translation-lab": "translation",
    "rcmb-tts": "translation",
    mcp: "integrations",
    "plugin-inventory": "integrations"
  });

  const latestProbe = new Map();
  const latestProbeAt = new Map();
  const menuItems = [];
  const registry = [];
  let currentRoute = "overview";
  let routeHistory = [];
  let renderQueued = false;

  function nodeText(selector, fallback = "") {
    return String($(selector)?.textContent || fallback).replace(/\s+/g, " ").trim();
  }

  function numericText(selector) {
    const value = Number.parseInt(nodeText(selector).replace(/[^\d-]/g, ""), 10);
    return Number.isFinite(value) ? value : null;
  }

  function status(code, reason, source) {
    return {
      code: STATUS_LABELS[code] ? code : "unknown",
      label: STATUS_LABELS[code] || STATUS_LABELS.unknown,
      reason: String(reason || "ยังไม่มีข้อมูลสถานะจากโมดูล").slice(0, 240),
      source: String(source || "ยังไม่ระบุแหล่งสถานะ")
    };
  }

  function classifyNode(selector, source, options = {}) {
    const node = $(selector);
    if (!node) return status("unknown", options.missingReason || "ไม่พบ status hook ใน build ปัจจุบัน", source);
    const state = String(node.dataset.state || "").toLowerCase();
    const text = String(node.textContent || "").replace(/\s+/g, " ").trim();
    const sample = `${state} ${text}`.toLowerCase();
    if (/not configured|oauth not configured|not connected|owner sign-in required|ต้องตั้งค่า|เชื่อมต่อบัญชี/.test(sample)) {
      return status("setup", text || "ยังไม่ได้ตั้งค่าการเชื่อมต่อ", source);
    }
    if (/checking|loading|working|กำลังตรวจ|กำลังโหลด|กำลังเชื่อม|กำลังดึง/.test(sample) || ["checking", "loading", "working"].includes(state)) {
      return status("checking", text || "กำลังตรวจสถานะจากโมดูล", source);
    }
    if (state === "error" || /request failed|failed|unavailable|error|ไม่สำเร็จ|ผิดพลาด|ไม่พร้อมใช้งาน/.test(sample)) {
      return status("error", text || "โมดูลรายงานข้อผิดพลาด", source);
    }
    if (["connected", "online"].includes(state) || /\bconnected\b|\bonline\b|เชื่อมต่อแล้ว/.test(sample)) {
      return status("connected", text || "โมดูลรายงานว่าเชื่อมต่อแล้ว", source);
    }
    if (["ready", "ok", "local"].includes(state) || /\bready\b|\bonline\b|พร้อมใช้งาน|พร้อมเทรน|เปิดใช้งานได้/.test(sample)) {
      return status(state === "local" ? "offline" : "ready", text || "สถานะจากโมดูลพร้อมใช้งาน", source);
    }
    if (/offline|ออฟไลน์/.test(sample)) return status("offline", text || "โมดูลรายงานว่าออฟไลน์", source);
    if (/empty|no data|ยังไม่มีข้อมูล|ไม่มีข้อมูล/.test(sample)) return status("empty", text || "ยังไม่มีข้อมูล", source);
    if (/not checked|not verified|ยังไม่ตรวจ|ยังไม่ได้ตรวจ/.test(sample)) return status("unknown", text || "ยังไม่ได้ตรวจสถานะ", source);
    return status("unknown", text || options.unknownReason || "โมดูลยังไม่มีผลตรวจสุขภาพ", source);
  }

  function readCount(selector, fallback = "ยังไม่อ่านจำนวน") {
    const value = numericText(selector);
    return value === null ? fallback : String(value);
  }

  function statusFromRegistryTool(toolId) {
    const card = $(`.registry-tool[data-registry-tool="${toolId}"]`);
    const badge = card?.querySelector(".registry-status");
    const badgeText = String(badge?.textContent || "").trim().toUpperCase();
    if (!card || !badge) return status("unknown", `ไม่พบ ${toolId} ใน Tool Registry`, "Tool Registry / browser runtime");
    if (badgeText === "AVAILABLE") return status("ready", `${card.querySelector(".registry-tool-copy strong")?.textContent || toolId} · ${badgeText}`, "Tool Registry / canRunRegistryTool");
    if (/UNAVAILABLE|PLANNED/.test(badgeText)) return status("setup", `${card.querySelector(".registry-tool-copy strong")?.textContent || toolId} · ${badgeText}`, "Tool Registry / browser capability");
    return status("unknown", badgeText || "ยังไม่มีผลประเมิน runtime", "Tool Registry / browser runtime");
  }

  function appStatus(appId) {
    switch (appId) {
      case "motherboy-studio":
        return status("ready", "Static PWA shell โหลดแล้ว · หน้าและข้อมูลทำงานตามแหล่งจริงของแต่ละโมดูล", "index.html · static PWA shell");
      case "rcmb-studio-ai": {
        const result = classifyNode("#mascotHealth", "#mascotHealth · /api/mascot/health");
        if (result.code === "ready") result.code = "connected", result.label = STATUS_LABELS.connected;
        return result;
      }
      case "sandbox-tools": {
        const available = numericText("#registryAvailableCount");
        const total = numericText("#registryEntryCount");
        if (available === null) return status("unknown", "กำลังอ่านจำนวนเครื่องมือจาก Tool Registry", "#registryAvailableCount · canRunRegistryTool");
        if (available === 0) return status("error", "Tool Registry รายงานว่าไม่มีเครื่องมือเรียกใช้ได้", "#registryAvailableCount · canRunRegistryTool");
        return status("ready", `${available} เรียกใช้ได้${total === null ? "" : ` จาก ${total} รายการ`}`, "#registryAvailableCount · canRunRegistryTool");
      }
      case "hardware-tools": {
        const cards = $$('.registry-tool[data-registry-category="serial-hardware"], .registry-tool[data-registry-tool="usb"], .registry-tool[data-registry-tool="bluetooth"]');
        const available = cards.filter((card) => card.querySelector(".registry-status")?.textContent.trim().toUpperCase() === "AVAILABLE").length;
        const names = cards.map((card) => `${card.querySelector(".registry-tool-copy strong")?.textContent || "Hardware"}: ${card.querySelector(".registry-status")?.textContent.trim() || "ยังไม่ตรวจ"}`).join(" · ");
        if (available > 0) return status("setup", `${available} browser hardware APIs รองรับ · ต้องเลือกและอนุญาตอุปกรณ์ก่อนใช้`, "Tool Registry / browser capability probe");
        if (!cards.length) return status("unknown", "ไม่พบรายการ hardware tools ใน registry", "Tool Registry");
        return status("notReady", `เบราว์เซอร์หรือบริบทนี้ยังเรียกใช้ hardware API ไม่ได้ · ${names}`, "Tool Registry / HTTPS + browser API");
      }
      case "repository-vault": {
        const git = classifyNode("#gitRepositoryState", "#gitRepositoryState / #gitRepositoryStatus");
        const dropbox = classifyNode("#dropboxConnectionState", "#dropboxConnectionState / #dropboxStatusMessage");
        const reasons = [
          `Git: ${nodeText("#gitRepositoryState", "ยังไม่ตรวจ")}${nodeText("#gitRepositoryStatus") ? ` · ${nodeText("#gitRepositoryStatus")}` : ""}`,
          `Dropbox: ${nodeText("#dropboxConnectionState", "ยังไม่ตรวจ")}${nodeText("#dropboxStatusMessage") ? ` · ${nodeText("#dropboxStatusMessage")}` : ""}`
        ].join(" | ");
        if (git.code === "error" || dropbox.code === "error") return status("error", reasons, "Git OAuth status + Dropbox status probes");
        if (git.code === "checking" || dropbox.code === "checking") return status("checking", reasons, "Git OAuth status + Dropbox status probes");
        if (git.code === "connected" && dropbox.code === "connected") return status("connected", reasons, "Git provider + Dropbox API status");
        if (git.code === "setup" || dropbox.code === "setup") return status("setup", reasons, "Git OAuth status + Dropbox status probes");
        if (git.code === "connected" || dropbox.code === "connected") return status("setup", reasons, "Git provider + Dropbox API status");
        return status("unknown", reasons, "Git OAuth status + Dropbox status probes");
      }
      case "dropbox-archive":
        return classifyNode("#dropboxConnectionState", "#dropboxConnectionState / #dropboxStatusMessage");
      case "shop-ai-database": {
        const count = numericText("#knowledgeTotal");
        const store = nodeText("#knowledgeStorageStatus", "กำลังตรวจฐานข้อมูล");
        const details = nodeText("#knowledgeStatusText", "กำลังเปิดฐานข้อมูลในเครื่อง");
        if (/unavailable|ไม่พร้อมใช้งาน/i.test(`${store} ${details}`)) return status("error", `${store} · ${details}`, "IndexedDB / #knowledgeStorageStatus");
        if (count === null || /กำลังเปิด|กำลังตรวจ/.test(details)) return status("checking", details, "IndexedDB / #knowledgeStatusText");
        if (count === 0) return status("empty", `0 รายการ · ${store} · ${details}`, "IndexedDB / #knowledgeTotal");
        return status("ready", `${count} รายการ · ${store} · ${details}`, "IndexedDB / #knowledgeTotal");
      }
      case "project-atlas":
        return classifyNode("#atlasStatus", "#atlasStatus · project-index loader");
      case "study-library": {
        const allowlistCount = numericText("#studyAllowlistCount");
        const statusNode = $("#studyStatus");
        const state = String(statusNode?.dataset.state || "").toLowerCase();
        const details = nodeText("#studyStatus", "กำลังตรวจสอบ Study Library");
        if (state === "loading" || /กำลังตรวจสอบ|กำลังอ่าน/.test(details)) return status("checking", details, "#studyStatus + #studyAllowlistCount");
        if (state === "error") return status("error", details, "#studyStatus · /api/study/status");
        if (allowlistCount === 0) return status("notReady", `${details} · allowlist มี 0 URL · ไม่มี web search, crawler หรือ link-following`, "#studyAllowlistCount · study/allowlist.json · /api/study/status");
        if (allowlistCount !== null && allowlistCount > 0) return status("ready", `${details} · เปิด allowlist ${allowlistCount} URL`, "#studyStatus · allowlist/API");
        return status("unknown", details, "#studyStatus · allowlist/API");
      }
      case "intent-trainer": {
        const examples = numericText("#modelDatasetCount");
        const labels = numericText("#modelLabelCount");
        const artifact = nodeText("#modelArtifactStatus", "NO MODEL");
        if (examples === null || labels === null) return status("checking", "กำลังอ่าน dataset ในเบราว์เซอร์", "Model Lab / localStorage dataset");
        if (examples < 2 || labels < 2) return status("empty", `${examples} ตัวอย่าง · ${labels} labels · ต้องมีอย่างน้อย 2 ตัวอย่างและ 2 labels ก่อนเทรน`, "#modelDatasetCount + #modelLabelCount · localStorage");
        return status("ready", `${examples} ตัวอย่าง · ${labels} labels · ${artifact === "NO MODEL" ? "พร้อมเทรนในเบราว์เซอร์" : artifact}`, "#modelDatasetCount + #modelLabelCount · localStorage");
      }
      case "finance-lab": {
        const message = nodeText("#financeDataStatus", "ยังไม่ตรวจข้อมูล Finance Lab");
        const state = String($("#financeDataStatus")?.dataset.state || "").toLowerCase();
        if (state === "error" || /ไม่สำเร็จ|ผิดพลาด|failed/i.test(message)) return status("error", message, "#financeDataStatus");
        if (/synthetic|ข้อมูลสังเคราะห์/i.test(message)) return status("setup", message, "#financeDataStatus · finance dataset");
        if (state === "ready" || numericText("#financePointCount") > 0) return status("ready", message, "#financeDataStatus + #financePointCount");
        return status("unknown", message, "#financeDataStatus · Finance Lab");
      }
      case "video-teacher": {
        const frames = numericText("#visionFrameCount");
        const labels = numericText("#visionLabelCount");
        if (frames === null || labels === null) return status("checking", "กำลังอ่านเฟรมในเบราว์เซอร์", "Video Teacher / browser-local frames");
        if (frames < 4 || labels < 2) return status("empty", `${frames} เฟรม · ${labels} labels · ต้องมีอย่างน้อย 2 labels และ label ละ 2 เฟรมก่อนเทรน`, "#visionFrameCount + #visionLabelCount");
        return status("ready", `${frames} เฟรม · ${labels} labels · โมเดลจะฝึกเมื่อสั่ง`, "Video Teacher / browser-local frames");
      }
      case "grid-runner": {
        const message = nodeText("#gameStatus", "เกมทำงานในเบราว์เซอร์");
        if (/ไม่สำเร็จ|ผิดพลาด|error/i.test(message)) return status("error", message, "#gameStatus · browser-local Q-learning");
        return status("ready", `Browser-local · ${message}`, "#gameCanvas + #gameStatus");
      }
      case "translation-lab": {
        const pairs = numericText("#transPairCount");
        const categories = numericText("#transCategoryCount");
        const message = nodeText("#transTrainStatus", "ยังไม่อ่านชุดคำแปล");
        if (pairs === null || categories === null) return status("checking", message, "Translation Lab / localStorage dataset");
        if (pairs < 2) return status("empty", `${pairs} คู่ · ต้องมีอย่างน้อย 2 คู่คำแปลก่อนเทรน`, "#transPairCount + #transCategoryCount · localStorage dataset");
        return status("ready", `${pairs} คู่ · ${categories} หมวด · ${message}`, "#transPairCount + #transCategoryCount · localStorage dataset");
      }
      case "rcmb-tts": {
        const available = typeof window.speechSynthesis?.speak === "function";
        return status(available ? "ready" : "setup", available
          ? "Browser SpeechSynthesis API พร้อม · ส่งตัวอย่างเพื่อพัฒนาภาษาต้องยินยอม"
          : "เบราว์เซอร์นี้ไม่มี SpeechSynthesis API", "#rcmbTtsForm · window.speechSynthesis");
      }
      case "t2t-offline":
        return classifyNode("#t2tStatus", "#t2tStatus · offline rule engine");
      case "clarify-compare": {
        const node = $("#clarifyStatus");
        const state = String(node?.dataset.state || "").toLowerCase();
        const details = nodeText("#clarifyStatus", "ยังไม่ได้ทดสอบโมดูล");
        if (state === "error") return status("error", details, "#clarifyStatus · clarify API");
        if (["ok", "ready"].includes(state)) return status("ready", `${details} · ผลเปรียบเทียบแบบ expensive ขึ้นกับ key`, "#clarifyStatus · local + key-dependent provider");
        return status("unknown", `${details} · ยังไม่ทดสอบ endpoint`, "#clarifyStatus · local + key-dependent provider");
      }
      case "commerce-deals": {
        const count = numericText("#commerceCount");
        const margin = nodeText("#commerceAvgMargin", "—");
        if (count === null) return status("checking", "กำลังอ่านรายการอะไหล่", "Commerce module / browser storage");
        if (count === 0) return status("empty", "ยังไม่มีรายการอะไหล่", "#commerceCount · Commerce module");
        return status("ready", `${count} รายการ · กำไรเฉลี่ย ${margin}`, "#commerceCount + #commerceAvgMargin · Commerce local state");
      }
      case "creative-studio": {
        const node = $("#creativeStatus");
        const state = String(node?.dataset.state || "").toLowerCase();
        const details = nodeText("#creativeStatus", "ยังไม่ได้ตรวจ provider");
        if (state === "error" || /ไม่สำเร็จ|ผิดพลาด|failed/i.test(details)) return status("error", details, "#creativeStatus · Creative Studio");
        if (/กำลังสร้าง|generating|กำลังออกแบบ/i.test(details)) return status("checking", details, "#creativeStatus · Creative Studio");
        if (/saved|สร้างสำเร็จ|บันทึกแล้ว/i.test(details)) return status("ready", details, "#creativeStatus · Creative Studio");
        return status("unknown", `${details} · ยังไม่ได้ตรวจการสร้างงาน/provider`, "#creativeStatus · Creative Studio");
      }
      case "crypto-lab":
        return classifyNode("#cryptoStatus", "#cryptoStatus · public market API");
      case "news-intelligence":
        return classifyNode("#newsStatus", "#newsStatus · public RSS API");
      case "live-conversation": {
        const details = nodeText("#liveVoiceStatus", "ยังไม่ตรวจการสนทนาเสียง");
        if (/ยืนยัน|consent|permission/i.test(details)) return status("setup", details, "#liveVoiceStatus · browser media permission");
        return classifyNode("#liveVoiceStatus", "#liveVoiceStatus · browser media / voice provider");
      }
      case "agent-evolution": {
        const details = nodeText("#agentEvalStatus", "ยังไม่มีผลประเมิน");
        if (/กำลัง|running|evaluating/i.test(details)) return status("checking", details, "#agentEvalStatus · evaluation module");
        if (/ไม่สำเร็จ|ผิดพลาด|failed/i.test(details)) return status("error", details, "#agentEvalStatus · evaluation module");
        const github = nodeText("#gitHubOAuthStatus", "ยังไม่ตรวจ GitHub OAuth");
        const gitlab = nodeText("#gitLabOAuthStatus", "ยังไม่ตรวจ GitLab OAuth");
        if (/connected/i.test(`${github} ${gitlab}`)) return status("connected", `Evaluation: ${details} · GitHub: ${github} · GitLab: ${gitlab}`, "Agent Evolution + Git OAuth status");
        return status("unknown", `Evaluation: ${details} · GitHub: ${github} · GitLab: ${gitlab}`, "Agent Evolution + Git OAuth status");
      }
      case "git-oauth": {
        const github = nodeText("#gitHubOAuthStatus", "กำลังตรวจ GitHub OAuth");
        const gitlab = nodeText("#gitLabOAuthStatus", "กำลังตรวจ GitLab OAuth");
        const combined = `${github} · ${gitlab}`;
        if (/checking|กำลังตรวจ/i.test(combined)) return status("checking", combined, "#gitHubOAuthStatus + #gitLabOAuthStatus");
        if (/connected/i.test(combined)) return status("connected", combined, "Git OAuth status API");
        if (/not configured|ยังไม่ได้ตั้ง/i.test(combined)) return status("setup", combined, "Git OAuth status API");
        if (/failed|error|unavailable|ผิดพลาด/i.test(combined)) return status("error", combined, "Git OAuth status API");
        return status("unknown", combined, "Git OAuth status API");
      }
      case "mcp-server":
      case "plugin-inventory":
      case "external-api-v1":
        return latestProbe.get(appId) || status("checking", "กำลังตรวจ health endpoint จริง", "same-origin read-only health endpoint");
      case "tool-registry": {
        const available = numericText("#registryAvailableCount");
        const total = numericText("#registryEntryCount");
        if (available === null) return status("checking", "กำลังอ่าน runtime status ของทะเบียน", "Tool Registry / canRunRegistryTool");
        return status(available > 0 ? "ready" : "error", `${available} เรียกใช้ได้${total === null ? "" : ` จาก ${total} รายการ`} · hardware ถูกนับตาม browser API`, "#registryAvailableCount + #registryUnavailableCount");
      }
      case "agent-runtime":
        return status("unknown", "Runtime endpoint ต้องใช้ bearer authorization · ไม่ส่ง probe ที่ไม่มี credential", "/api/agent/status · authentication required");
      case "module-detail":
        return status("ready", "หน้ารายละเอียดโมดูลใน shell นี้", "#module-detail");
      case "shop-console":
        return status("ready", "Terminal drawer และ allowlisted commands ใน shell นี้", "#terminalDrawer · app command handlers");
      default:
        return status("unknown", "ยังไม่มี health source ที่ยืนยันได้", "ไม่มี health source ใน build นี้");
    }
  }

  function register(app) {
    registry.push({
      roles: ["All"],
      ...app,
      status: () => appStatus(app.id)
    });
  }

  [
    { id: "motherboy-studio", name: "MotorBoy Studio", group: "ตัวแม่", icon: "grid", kind: "โมดูลในตัวแม่", target: "overview", healthSource: "Static PWA shell", healthAddress: "index.html" },
    { id: "rcmb-studio-ai", name: "MotorBoy Studio AI · RCMB", group: "ผู้ช่วยอู่และ AI", icon: "spark", kind: "โมดูล + backend service", target: "studio-ai", healthSource: "RCMB backend health + local fallback", healthAddress: "/api/mascot/health" },
    { id: "sandbox-tools", name: "Sandbox Tools · DTC / VIN / JSON", group: "ช่างและ ECU", icon: "wrench", kind: "browser-local tools", target: "mother-tools", healthSource: "Tool Registry runtime capability", healthAddress: "#registryAvailableCount" },
    { id: "hardware-tools", name: "Hardware Tools · read-only", group: "ช่างและ ECU", icon: "hard-drive", kind: "browser capability tools", target: "tool-registry", healthSource: "WebUSB / Web Serial / Web Bluetooth availability", healthAddress: "Tool Registry browser probe" },
    { id: "shop-ai-database", name: "Shop AI Database", group: "AI และข้อมูล", icon: "database", kind: "browser-local database", target: "shop-ai", healthSource: "IndexedDB readiness + record count", healthAddress: "#knowledgeStorageStatus / #knowledgeTotal" },
    { id: "project-atlas", name: "Project Atlas", group: "AI และข้อมูล", icon: "grid", kind: "โมดูลในตัวแม่", target: "atlas", healthSource: "project-index loader", healthAddress: "./atlas/project-index.json" },
    { id: "study-library", name: "Study Library", group: "AI และข้อมูล", icon: "search", kind: "โมดูล + allowlist API", target: "study", healthSource: "Study status + allowlist", healthAddress: "/api/study/status" },
    { id: "intent-trainer", name: "Intent Trainer · Model Lab", group: "AI และข้อมูล", icon: "spark", kind: "browser-local model lab", target: "model-lab", healthSource: "local dataset + artifact state", healthAddress: "#modelDatasetCount / #modelArtifactStatus" },
    { id: "finance-lab", name: "Finance & Revenue Lab", group: "AI และข้อมูล", icon: "spark", kind: "browser-local model lab", target: "finance-lab", healthSource: "Finance dataset status", healthAddress: "#financeDataStatus" },
    { id: "video-teacher", name: "Video Teacher", group: "AI และข้อมูล", icon: "spark", kind: "browser-local model lab", target: "vision-lab", healthSource: "local frame count", healthAddress: "#visionFrameCount" },
    { id: "grid-runner", name: "Grid Runner · Q-learning", group: "AI และข้อมูล", icon: "spark", kind: "browser-local model lab", target: "game-lab", healthSource: "browser game status", healthAddress: "#gameStatus" },
    { id: "translation-lab", name: "Translation Lab", group: "AI และข้อมูล", icon: "spark", kind: "browser-local model lab", target: "translation-lab", healthSource: "local translation pairs", healthAddress: "#transPairCount" },
    { id: "rcmb-tts", name: "RCMB Isan TTS", group: "ผู้ช่วยอู่และ AI", icon: "command", kind: "browser SpeechSynthesis", target: "rcmb-tts", healthSource: "browser SpeechSynthesis surface", healthAddress: "#rcmbTtsForm" },
    { id: "t2t-offline", name: "T2T Offline", group: "ผู้ช่วยอู่และ AI", icon: "search", kind: "browser-local rule engine", target: "t2t-offline", healthSource: "T2T module status", healthAddress: "#t2tStatus" },
    { id: "clarify-compare", name: "Clarify & Compare", group: "ผู้ช่วยอู่และ AI", icon: "search", kind: "local + key-dependent provider", target: "clarify-compare", healthSource: "Clarify module status", healthAddress: "#clarifyStatus" },
    { id: "commerce-deals", name: "Commerce & Deals", group: "ตลาดและสื่อ", icon: "box", kind: "browser-local shop data", target: "commerce-deals", healthSource: "Commerce item count + average margin", healthAddress: "#commerceCount / #commerceAvgMargin" },
    { id: "creative-studio", name: "Creative Studio", group: "ตลาดและสื่อ", icon: "spark", kind: "โมดูลในตัวแม่ + provider-dependent", target: "creative-studio", healthSource: "Creative module status", healthAddress: "#creativeStatus" },
    { id: "crypto-lab", name: "Crypto Lab · read-only", group: "ตลาดและสื่อ", icon: "hard-drive", kind: "public market data / simulator", target: "crypto-lab", healthSource: "Crypto status after user request", healthAddress: "/api/crypto/overview" },
    { id: "news-intelligence", name: "News Intelligence", group: "ตลาดและสื่อ", icon: "search", kind: "public RSS + optional AI digest", target: "news-intelligence", healthSource: "News status after user request", healthAddress: "/api/news/feeds" },
    { id: "live-conversation", name: "Live Conversation", group: "ผู้ช่วยอู่และ AI", icon: "command", kind: "browser microphone + speech APIs", target: "live-conversation", healthSource: "Live voice module state + consent", healthAddress: "#liveVoiceStatus" },
    { id: "agent-evolution", name: "Agent Evolution", group: "ระบบและการเชื่อมต่อ", icon: "branch", kind: "evaluation UI + approval gate", target: "agent-evolution", healthSource: "Evaluation state + Git OAuth status", healthAddress: "#agentEvalStatus / Git OAuth status" },
    { id: "git-oauth", name: "GitHub / GitLab OAuth", group: "ระบบและการเชื่อมต่อ", icon: "branch", kind: "backend OAuth integration", target: "repositories", healthSource: "Git OAuth status API", healthAddress: "/api/auth/status" },
    { id: "repository-vault", name: "Repository Vault", group: "ระบบและการเชื่อมต่อ", icon: "repo", kind: "Git provider + separate Dropbox archive", target: "repositories", healthSource: "Git provider + Dropbox status probes", healthAddress: "/api/auth/status · /api/dropbox?action=status" },
    { id: "dropbox-archive", name: "Dropbox Archive", group: "ระบบและการเชื่อมต่อ", icon: "folder", kind: "backend file-storage integration", target: "repositories", healthSource: "Dropbox connection/configuration status", healthAddress: "/api/dropbox?action=status" },
    { id: "agent-runtime", name: "Agent Runtime", group: "ระบบและการเชื่อมต่อ", icon: "branch", kind: "authenticated backend service", target: "agent-evolution", healthSource: "not probed without bearer authorization", healthAddress: "/api/agent/status" },
    { id: "mcp-server", name: "MCP Server", group: "ระบบและการเชื่อมต่อ", icon: "command", kind: "read-only backend service", target: "mcp", healthSource: "read-only MCP health endpoint", healthAddress: "/api/mcp/health" },
    { id: "plugin-inventory", name: "Plugin Inventory", group: "ระบบและการเชื่อมต่อ", icon: "layers", kind: "built-in inventory service", target: "plugin-inventory", healthSource: "plugin inventory API · external runtime is separate", healthAddress: "/api/plugins" },
    { id: "external-api-v1", name: "External API v1", group: "ระบบและการเชื่อมต่อ", icon: "code", kind: "versioned backend service", target: "module-detail", healthSource: "public read-only API health endpoint", healthAddress: "/api/v1/health" },
    { id: "tool-registry", name: "Tool Registry", group: "ระบบและการเชื่อมต่อ", icon: "command", kind: "in-app registry", target: "tool-registry", healthSource: "canRunRegistryTool + browser APIs", healthAddress: "#registryAvailableCount" },
    { id: "module-detail", name: "Module Detail", group: "ตัวแม่", icon: "layers", kind: "โมดูลในตัวแม่", target: "module-detail", healthSource: "static module detail shell", healthAddress: "#module-detail" },
    { id: "shop-console", name: "Shop Console", group: "ระบบและการเชื่อมต่อ", icon: "terminal", kind: "in-app terminal drawer", target: "console", healthSource: "existing terminal drawer + allowlisted commands", healthAddress: "#terminalDrawer" }
  ].forEach(register);

  const MODULE_BY_ROUTE = new Map();
  registry.forEach((app) => {
    if (!MODULE_BY_ROUTE.has(app.target)) MODULE_BY_ROUTE.set(app.target, app);
  });
  MODEL_SUBROUTES.forEach((route) => {
    const parentApp = registry.find((app) => app.target === route);
    if (parentApp) MODULE_BY_ROUTE.set(route, parentApp);
  });

  function appForRoute(route) {
    if (route === "repositories") return registry.find((app) => app.id === "repository-vault");
    if (route === "tool-registry") return registry.find((app) => app.id === "tool-registry");
    if (route === "module-detail") return registry.find((app) => app.id === "module-detail");
    if (["mother-tools", "tools"].includes(route)) return registry.find((app) => app.id === "sandbox-tools");
    return MODULE_BY_ROUTE.get(route) || null;
  }

  function makeIcon(symbol, className = "icon") {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("aria-hidden", "true");
    const use = doc.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#i-${symbol || "box"}`);
    svg.append(use);
    return svg;
  }

  function formatTime(date) {
    if (!(date instanceof Date) || Number.isNaN(date.valueOf())) return "—";
    return date.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  }

  function snapshot(app) {
    const current = app.status();
    const checkedAt = latestProbeAt.get(app.id) || new Date();
    const record = { ...current, checkedAt };
    app.lastCheckedAt = checkedAt.toISOString();
    app.currentStatus = current.code;
    app.statusReason = current.reason;
    return record;
  }

  function statusChip(code, text) {
    const chip = doc.createElement("span");
    chip.className = `mother-status-chip status-${code}`;
    chip.textContent = text || STATUS_LABELS[code] || STATUS_LABELS.unknown;
    return chip;
  }

  function routeButton(route, label, className = "mother-open-button", icon = "arrow-right") {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = className;
    button.dataset.motherRoute = route;
    button.setAttribute("aria-label", `${label} · ${ROUTE_TITLES[route] || route}`);
    button.append(doc.createTextNode(label), makeIcon(icon));
    return button;
  }

  function appActionLabel(state) {
    switch (state.code) {
      case "ready":
      case "connected": return "เปิดแอพ";
      case "setup": return "เปิดเพื่อตั้งค่า";
      case "empty": return "เปิดเพื่อเติมข้อมูล";
      case "error": return "ตรวจปัญหา";
      case "notReady": return "ดูข้อจำกัด";
      case "offline": return "เปิดในเครื่อง";
      default: return "ดูสถานะ";
    }
  }

  function createAppCard(app) {
    const state = snapshot(app);
    const card = doc.createElement("article");
    card.className = "mother-app-card";
    card.dataset.appId = app.id;
    card.dataset.status = state.code;

    const header = doc.createElement("div");
    header.className = "mother-app-card-header";
    const iconWrap = doc.createElement("span");
    iconWrap.className = "mother-app-icon";
    iconWrap.append(makeIcon(app.icon));
    const titleWrap = doc.createElement("div");
    titleWrap.className = "mother-app-title-wrap";
    const title = doc.createElement("h3");
    title.textContent = app.name;
    const group = doc.createElement("p");
    group.className = "mother-app-group-label";
    group.textContent = app.kind;
    titleWrap.append(title, group);
    header.append(iconWrap, titleWrap, statusChip(state.code, state.label));

    const reason = doc.createElement("p");
    reason.className = "mother-app-reason";
    reason.textContent = state.reason;
    const footer = doc.createElement("div");
    footer.className = "mother-app-card-footer";
    footer.append(routeButton(app.target, appActionLabel(state), "mother-open-button"));

    card.append(header, reason, footer);
    return card;
  }

  function renderAppRegistry() {
    const container = $("#motherAppGroups");
    if (!container) return;
    const groups = new Map();
    for (const app of registry) {
      if (!groups.has(app.group)) groups.set(app.group, []);
      groups.get(app.group).push(app);
    }
    container.replaceChildren();
    for (const [groupName, apps] of groups) {
      const section = doc.createElement("section");
      section.className = "mother-registry-group";
      const heading = doc.createElement("div");
      heading.className = "mother-registry-group-heading";
      const title = doc.createElement("h3");
      title.textContent = groupName;
      const count = doc.createElement("span");
      count.textContent = `${apps.length} รายการ`;
      heading.append(title, count);
      const grid = doc.createElement("div");
      grid.className = "mother-app-grid";
      apps.forEach((app) => grid.append(createAppCard(app)));
      section.append(heading, grid);
      container.append(section);
    }
    const count = $("#motherRegistryCount");
    if (count) count.textContent = `${registry.length} แอพและบริการที่มีปลายทางจริง`;
  }

  const HEALTH_IDS = [
    "rcmb-studio-ai", "shop-ai-database", "project-atlas", "repository-vault",
    "study-library", "tool-registry", "commerce-deals"
  ];
  const PRIORITY_IDS = ["project-atlas", "shop-ai-database", "repository-vault", "study-library"];
  const SEVERITY_ORDER = Object.freeze({ error: 0, setup: 1, empty: 2, notReady: 3, offline: 4, checking: 5, unknown: 6, connected: 7, ready: 8 });

  function renderStatusRow(app, className = "mother-health-row") {
    const state = snapshot(app);
    const row = doc.createElement("button");
    row.type = "button";
    row.className = className;
    row.dataset.motherRoute = app.target;
    row.dataset.status = state.code;
    row.setAttribute("aria-label", `${app.name}: ${state.label}. ${state.reason}`);
    row.append(makeIcon(app.icon));
    const copy = doc.createElement("span");
    copy.className = "mother-status-row-copy";
    const name = doc.createElement("strong");
    name.textContent = app.name;
    const reason = doc.createElement("small");
    reason.textContent = state.reason;
    copy.append(name, reason);
    row.append(copy, statusChip(state.code, state.label), makeIcon("arrow-right"));
    return row;
  }

  function renderOverview() {
    const attention = $("#motherAttentionList");
    const health = $("#motherHealthList");
    if (attention) {
      const candidates = PRIORITY_IDS.map((id) => registry.find((app) => app.id === id)).filter(Boolean);
      const exceptional = registry.filter((app) => !PRIORITY_IDS.includes(app.id) && ["error", "empty", "setup", "notReady"].includes(snapshot(app).code));
      const selected = [...new Set([...candidates.filter((app) => !["ready", "connected"].includes(snapshot(app).code)), ...exceptional])]
        .sort((left, right) => {
          const leftStatus = snapshot(left);
          const rightStatus = snapshot(right);
          return (SEVERITY_ORDER[leftStatus.code] ?? 9) - (SEVERITY_ORDER[rightStatus.code] ?? 9)
            || PRIORITY_IDS.indexOf(left.id) - PRIORITY_IDS.indexOf(right.id)
            || left.name.localeCompare(right.name, "th");
        })
        .slice(0, 6);
      attention.replaceChildren();
      if (!selected.length) {
        const empty = doc.createElement("p");
        empty.className = "mother-no-attention";
        empty.textContent = "ไม่พบรายการที่ต้องจัดการจากสถานะที่ตรวจแล้ว · รายการที่ยังไม่ตรวจอยู่ในทะเบียนแอพ";
        attention.append(empty);
      } else {
        selected.forEach((app) => attention.append(renderStatusRow(app, "mother-attention-row")));
      }
    }
    if (health) {
      health.replaceChildren();
      HEALTH_IDS.map((id) => registry.find((app) => app.id === id)).filter(Boolean)
        .forEach((app) => health.append(renderStatusRow(app)));
    }

    const networkState = $("#motherNetworkState");
    const online = Boolean(navigator.onLine);
    if (networkState) {
      networkState.dataset.state = online ? "ready" : "offline";
      const label = networkState.querySelector("b");
      if (label) label.textContent = online ? "เครือข่ายเบราว์เซอร์ออนไลน์" : "ออฟไลน์ · ใช้ local mode";
    }
    const onlineLabel = $("#motherOnlineLabel");
    if (onlineLabel) {
      onlineLabel.textContent = online ? "LOCAL-FIRST" : "OFFLINE";
      const operational = onlineLabel.closest(".operational");
      if (operational) operational.dataset.state = online ? "ready" : "offline";
    }
    const runtime = nodeText("#systemRuntime", "กำลังอ่าน Tool Registry");
    const callable = runtime.match(/(\d+)\s+callable/i)?.[1]
      || String(numericText("#registryAvailableCount") ?? "—");
    const callableNode = $("#motherCallableTools");
    if (callableNode) callableNode.textContent = callable;
    const toolCount = $("#motherToolRegistryCount");
    if (toolCount) {
      const total = numericText("#registryEntryCount");
      toolCount.textContent = `${callable} เรียกใช้ได้${total === null ? "" : ` จาก ${total} รายการ`}`;
    }
    const activeCore = nodeText("#activeCore", "antiX-core");
    const coreCopy = $("[data-mother-core-copy]");
    if (coreCopy) coreCopy.textContent = activeCore;
    const liveCore = $("#systemCore");
    if (liveCore) liveCore.textContent = activeCore;
  }

  function addMenuItem(group, entry) {
    menuItems.push({ group, ...entry });
  }

  [
    ["AI และผู้ช่วยอู่", [
      ["RCMB Studio AI", "ผู้ช่วยอู่ · สถานะ backend มาจาก health endpoint", "studio-ai", "spark", "rcmb-studio-ai"],
      ["Live Conversation", "เสียงสด · ต้องอนุญาตไมโครโฟนก่อนใช้งาน", "live-conversation", "command", "live-conversation"],
      ["T2T Offline", "ตีความข้อความด้วย rule engine ในเครื่อง", "t2t-offline", "search", "t2t-offline"],
      ["Translation Lab", "ชุดคำแปลและคำตอบสองฝ่ายในเบราว์เซอร์", "translation-lab", "spark", "translation-lab"],
      ["RCMB Isan TTS", "ใช้ SpeechSynthesis ของเบราว์เซอร์", "rcmb-tts", "command", "rcmb-tts"]
    ]],
    ["ฝึกและพัฒนา AI", [
      ["AI Workbench", "ภารกิจฝึกและ progress ในเบราว์เซอร์", "workbench", "layers", ""],
      ["Intent Trainer / Model Lab", "dataset และโมเดล Naive Bayes ใน localStorage", "model-lab", "spark", "intent-trainer"],
      ["Finance Lab", "ข้อมูลและ backtest · ตรวจแหล่งข้อมูลก่อนใช้งาน", "finance-lab", "spark", "finance-lab"],
      ["Video Teacher", "เก็บเฟรมและฝึกโมเดลในเบราว์เซอร์", "vision-lab", "spark", "video-teacher"],
      ["Grid Runner", "Q-learning ในเบราว์เซอร์", "game-lab", "spark", "grid-runner"],
      ["Agent Evolution", "ประเมินทักษะและมี approval gate", "agent-evolution", "branch", "agent-evolution"],
      ["Clarify & Compare", "เริ่มจาก local; provider เพิ่มเติมขึ้นกับการตั้งค่า", "clarify-compare", "search", "clarify-compare"]
    ]],
    ["คลังข้อมูลและความรู้", [
      ["Shop AI Database", "IndexedDB ในเบราว์เซอร์นี้", "shop-ai", "database", "shop-ai-database"],
      ["Study Library", "Allowlist-only · ไม่ค้นเว็บหรือไล่ลิงก์", "study", "search", "study-library"],
      ["Project Atlas", "ดัชนี project และความจำ", "atlas", "grid", "project-atlas"],
      ["Module Detail", "รายละเอียดโมดูลที่มีอยู่ใน shell", "module-detail", "layers", "module-detail"]
    ]],
    ["หน้าร้านและตลาด", [
      ["Workshop Operations", "DTC / VIN และเครื่องมืออ่านอย่างเดียว", "mother-tools", "wrench", "sandbox-tools"],
      ["Commerce & Deals", "รายการอะไหล่และมาร์จินจากโมดูลจริง", "commerce-deals", "box", "commerce-deals"],
      ["Creative Studio", "ฟอร์มทำโปสเตอร์และแคปชัน", "creative-studio", "spark", "creative-studio"],
      ["News Intelligence", "ฟีดข่าวสาธารณะเมื่อผู้ใช้สั่งดึง", "news-intelligence", "search", "news-intelligence"],
      ["Crypto Lab", "ข้อมูลตลาดอ่านอย่างเดียวและตัวจำลองค่าไฟ", "crypto-lab", "hard-drive", "crypto-lab"]
    ]],
    ["พัฒนาและระบบ", [
      ["Developer Lab / Workspaces", "3 พื้นที่ทำงานของตัวแม่", "categories", "code", ""],
      ["Repository Vault", "Git provider กับ Dropbox archive แยกสถานะ", "repositories", "repo", "repository-vault"],
      ["Sandbox Tools", "DTC · VIN · JSON · Text Encoder · SHA-256 · Catalog", "mother-tools", "wrench", "sandbox-tools"],
      ["Tool Registry", "รายการทั้งหมดและสถานะ runtime ที่คำนวณจริง", "tool-registry", "command", "tool-registry"],
      ["MCP Server", "read-only health และ tools/list", "mcp", "command", "mcp-server"],
      ["Plugin Inventory", "manifest; external plugin runtime ไม่ได้ติดตั้ง", "plugin-inventory", "layers", "plugin-inventory"],
      ["External API v1", "API health ไม่เปิดเผย credential", "module-detail", "code", "external-api-v1"],
      ["Shop Console", "เปิด terminal drawer และคำสั่งที่อนุญาต", "console", "terminal", "shop-console"]
    ]],
    ["ตัวแม่และการเชื่อมต่อ", [
      ["สำรอง JSON", "เรียกตัวส่งออกสำรองเดิม", "overview", "download", "", "backup-export"],
      ["GitHub / GitLab OAuth", "สถานะจาก OAuth API", "repositories", "branch", "git-oauth"],
      ["Dropbox Archive", "ไม่มี automatic Git sync", "repositories", "folder", "dropbox-archive"],
      ["Agent Runtime", "ไม่ probe endpoint ที่ต้อง bearer authorization", "agent-evolution", "branch", "agent-runtime"]
    ]],
    ["โครงการภายนอก", [
      ["Arena VPN · 2027-1", "GitHub source เท่านั้น · Bash CLI, WireGuard/OpenVPN และ portal · ไม่มี runtime status ในตัวแม่", "", "shield", "arena-vpn", "", "https://github.com/sirisakboy/2027-1"]
    ]]
  ].forEach(([group, entries]) => entries.forEach(([name, description, route, icon, appId, action, href]) => {
    addMenuItem(group, { name, description, route, icon, appId, action: action || "", href: href || "" });
  }));

  function createMenuCard(item) {
    const isExternal = Boolean(item.href);
    const card = doc.createElement(isExternal ? "a" : "button");
    if (isExternal) {
      card.href = item.href;
      card.target = "_blank";
      card.rel = "noopener noreferrer";
      card.dataset.motherExternalProject = item.appId || "external";
      card.setAttribute("aria-label", `${item.name} · เปิด GitHub repository ในแท็บใหม่`);
    } else {
      card.type = "button";
      card.dataset.motherRoute = item.route;
    }
    card.className = "mother-menu-item";
    card.dataset.motherSearch = `${item.group} ${item.name} ${item.description}`.toLowerCase();
    if (item.action) card.dataset.motherAction = item.action;
    card.append(makeIcon(item.icon));
    const copy = doc.createElement("span");
    copy.className = "mother-menu-item-copy";
    const title = doc.createElement("strong");
    title.textContent = item.name;
    const description = doc.createElement("small");
    description.textContent = item.description;
    copy.append(title, description);
    card.append(copy, makeIcon(isExternal ? "arrow-up-right" : "arrow-right"));
    return card;
  }

  function renderMenu(filter = "") {
    const container = $("#motherMenuGroups");
    if (!container) return;
    const query = String(filter || "").trim().toLowerCase();
    container.replaceChildren();
    const groups = new Map();
    for (const item of menuItems) {
      if (query && !`${item.group} ${item.name} ${item.description}`.toLowerCase().includes(query)) continue;
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
    }
    if (!groups.size) {
      const empty = doc.createElement("p");
      empty.className = "mother-menu-empty";
      empty.textContent = "ไม่พบเมนูที่ตรงกับคำค้น · ลองใช้ชื่อแอพหรือเครื่องมือ";
      container.append(empty);
      return;
    }
    for (const [group, items] of groups) {
      const section = doc.createElement("section");
      section.className = "mother-menu-group";
      const heading = doc.createElement("h3");
      heading.textContent = group;
      const list = doc.createElement("div");
      list.className = "mother-menu-grid";
      items.forEach((item) => list.append(createMenuCard(item)));
      section.append(heading, list);
      container.append(section);
    }
  }

  function moduleForRoute(route) {
    if (route === "vision-lab") return registry.find((app) => app.id === "video-teacher");
    if (route === "game-lab") return registry.find((app) => app.id === "grid-runner");
    if (route === "finance-lab") return registry.find((app) => app.id === "finance-lab");
    if (route === "translation-lab") return registry.find((app) => app.id === "translation-lab");
    if (route === "rcmb-tts") return registry.find((app) => app.id === "rcmb-tts");
    if (route === "mcp") return registry.find((app) => app.id === "mcp-server");
    if (route === "plugin-inventory") return registry.find((app) => app.id === "plugin-inventory");
    return appForRoute(route);
  }

  function renderModuleContext(route) {
    const panel = $("#motherModuleContext");
    const app = moduleForRoute(route);
    if (!panel || !app || ["overview", "apps", "mother-tools", "menu", "categories"].includes(route)) {
      if (panel) panel.hidden = true;
      return;
    }
    const state = snapshot(app);
    panel.hidden = false;
    const statusNode = $("#motherModuleStatus");
    if (statusNode) {
      statusNode.className = `mother-status-chip status-${state.code}`;
      statusNode.textContent = state.label;
    }
    const source = $("#motherModuleSource");
    if (source) source.textContent = `แหล่ง: ${state.source}`;
    const checked = $("#motherModuleChecked");
    if (checked) checked.textContent = `อ่านล่าสุด: ${formatTime(state.checkedAt)}`;
    const reason = $("#motherModuleReason");
    if (reason) reason.textContent = state.reason;
  }

  const ALLOWED_ROUTES = new Set(Object.keys(ROUTE_TITLES));

  function normalizeRoute(value) {
    const raw = String(value || "").replace(/^#/, "").trim();
    const route = ROUTE_ALIASES[raw] || raw;
    if (!ALLOWED_ROUTES.has(route)) return null;
    const node = doc.getElementById(route);
    if (!node || node === $("#motherModuleContext") || node === $("#showcase")) return null;
    return route;
  }

  function topLevelSection(route) {
    const content = $(".content");
    let node = doc.getElementById(route);
    if (!content || !node) return null;
    while (node.parentElement && node.parentElement !== content) node = node.parentElement;
    return node.parentElement === content && node.tagName === "SECTION" ? node : null;
  }

  function applyModelSubview(route) {
    const model = $("#model-lab");
    if (!model) return;
    const group = MODEL_ROUTE_GROUP[route];
    $$('[data-mother-model-group]', model).forEach((node) => {
      node.hidden = Boolean(group && node.dataset.motherModelGroup !== group);
    });
    const modelSections = $$(".model-lab-grid.learning-lab-grid > #vision-lab, .model-lab-grid.learning-lab-grid > #game-lab", model);
    modelSections.forEach((node) => {
      node.hidden = route === "vision-lab" ? node.id !== "vision-lab"
        : route === "game-lab" ? node.id !== "game-lab"
          : false;
    });
    const translationPanels = $$(".model-lab-grid.translation-lab-grid > .model-panel", model);
    if (route === "rcmb-tts") {
      translationPanels.forEach((node) => { node.hidden = node.id !== "rcmb-tts"; });
    } else {
      translationPanels.forEach((node) => { node.hidden = route === "translation-lab" && node.id === "rcmb-tts"; });
    }
    const integrationPanels = $$(".model-lab-grid.model-connectivity-grid > .model-panel", model);
    if (route === "mcp" || route === "plugin-inventory") {
      integrationPanels.forEach((node) => { node.hidden = node.id !== route; });
    } else {
      integrationPanels.forEach((node) => { node.hidden = false; });
    }
  }

  function updateNavigation(route) {
    $$(".nav-item[data-scroll-target]").forEach((item) => {
      const active = item.dataset.scrollTarget === route;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
    });
    const primaryTab = route === "overview" ? "overview"
      : route === "apps" ? "apps"
        : route === "studio-ai" ? "rcmb"
          : ["mother-tools", "tools", "commerce-deals"].includes(route) ? "tools"
            : route === "menu" ? "menu"
              : "menu";
    $$(".mobile-tab[data-mobile-tab]").forEach((tab) => {
      const active = tab.dataset.mobileTab === primaryTab;
      tab.classList.toggle("active", active);
      if (active) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
    window.MotorBoyStudioHooks?.rememberNavigation?.(route);
    const title = ROUTE_TITLES[route] || moduleForRoute(route)?.name || "MotorBoy Studio";
    const desktopTitle = $("#topbarRouteTitle");
    const mobileTitle = $("#topbarSectionTitle");
    if (desktopTitle) desktopTitle.textContent = title;
    if (mobileTitle) mobileTitle.textContent = title;
    doc.title = `${title} — MotorBoy Studio`;
    doc.documentElement.dataset.currentMotherRoute = route;
  }

  function applyRoute(route, { focus = false } = {}) {
    const normalized = normalizeRoute(route) || "overview";
    const content = $(".content");
    const target = topLevelSection(normalized) || $("#overview");
    if (content && target) {
      Array.from(content.children).forEach((child) => {
        if (child.tagName === "FOOTER") {
          child.hidden = true;
          return;
        }
        if (child.id === "motherModuleContext") return;
        child.hidden = child !== target;
      });
    }
    applyModelSubview(normalized);
    currentRoute = normalized;
    updateNavigation(normalized);
    renderModuleContext(normalized);
    renderOverview();
    if (normalized === "apps") renderAppRegistry();
    if (normalized === "menu") renderMenu($("#motherMenuSearch")?.value || "");
    const back = $("#motherPageBack");
    if (back) back.hidden = normalized === "overview";
    if (focus) {
      try { $("#main-content")?.focus({ preventScroll: true }); } catch { $("#main-content")?.focus(); }
    }
    try { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); } catch { /* Older browsers can omit scrollTo options. */ }
  }

  function fullPathWithHash(route) {
    return `${window.location.pathname}${window.location.search}#${route}`;
  }

  function navigate(route, options = {}) {
    const normalized = normalizeRoute(route);
    if (!normalized) return false;
    const push = options.push !== false;
    const hashRoute = routeFromHash();
    if (normalized !== currentRoute || hashRoute !== normalized) {
      const state = { ...(window.history.state || {}), motherConsoleRoute: normalized };
      if (push && normalized !== currentRoute) {
        routeHistory.push(currentRoute);
        window.history.pushState(state, "", fullPathWithHash(normalized));
      } else {
        if (normalized !== currentRoute) routeHistory = [];
        window.history.replaceState(state, "", fullPathWithHash(normalized));
      }
    }
    applyRoute(normalized, { focus: options.focus === true });
    return true;
  }

  function routeFromHash() {
    let raw = "";
    try { raw = decodeURIComponent(window.location.hash.slice(1)); } catch { raw = window.location.hash.slice(1); }
    return normalizeRoute(raw);
  }

  function goBack() {
    if (routeHistory.length) {
      window.history.back();
      return;
    }
    navigate("overview", { push: false, focus: true });
  }

  async function probeJsonEndpoint(appId, path, validate) {
    if (typeof window.fetch !== "function") {
      latestProbe.set(appId, status("unknown", "Fetch API ไม่มีในเบราว์เซอร์นี้", path));
      latestProbeAt.set(appId, new Date());
      requestRender();
      return;
    }
    latestProbe.set(appId, status("checking", `กำลังตรวจ ${path}`, path));
    latestProbeAt.set(appId, new Date());
    requestRender();
    try {
      const response = await window.fetch(path, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      let payload = {};
      try { payload = await response.json(); } catch { /* The endpoint is required to return JSON. */ }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = validate(payload);
      latestProbe.set(appId, result);
    } catch (error) {
      latestProbe.set(appId, status("error", `ตรวจ endpoint ไม่สำเร็จ: ${String(error?.message || error).slice(0, 140)}`, path));
    }
    latestProbeAt.set(appId, new Date());
    requestRender();
  }

  function startHealthProbes() {
    void probeJsonEndpoint("mcp-server", "/api/mcp/health", (payload) => {
      if (payload?.ok !== true || payload.endpoint !== "/api/mcp") throw new Error("MCP health payload ไม่ถูกต้อง");
      const count = Array.isArray(payload.tools) ? payload.tools.length : null;
      return status("connected", `MCP health ตอบกลับ · read-only${count === null ? "" : ` · ${count} tools`}`, "/api/mcp/health");
    });
    void probeJsonEndpoint("plugin-inventory", "/api/plugins", (payload) => {
      const builtIn = Array.isArray(payload.plugins) ? payload.plugins.length : 0;
      const external = Array.isArray(payload.externalPlugins) ? payload.externalPlugins.length : 0;
      const runtime = String(payload.externalPluginRuntime || "unknown");
      if (payload.ok !== true && !Array.isArray(payload.plugins)) throw new Error("plugin inventory payload ไม่ถูกต้อง");
      return status("ready", `Inventory ตอบกลับ · ${builtIn} built-in · ${external} external · runtime ${runtime}`, "/api/plugins · inventory API (ไม่เปิด external plugin runtime)");
    });
    void probeJsonEndpoint("external-api-v1", "/api/v1/health", (payload) => {
      if (payload?.ok !== true || payload.version !== "v1") throw new Error("API health payload ไม่ถูกต้อง");
      if (!payload.apiConfigured || !payload.storageConfigured) {
        return status("setup", `API health ตอบกลับ · API configured: ${Boolean(payload.apiConfigured)} · storage configured: ${Boolean(payload.storageConfigured)}`, "/api/v1/health");
      }
      return status("ready", `API v1 health ตอบกลับ · storage configured: ${Boolean(payload.storageConfigured)}`, "/api/v1/health");
    });
  }

  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    window.requestAnimationFrame(() => {
      renderQueued = false;
      renderOverview();
      if (currentRoute === "apps") renderAppRegistry();
      if (currentRoute === "menu") renderMenu($("#motherMenuSearch")?.value || "");
      renderModuleContext(currentRoute);
    });
  }

  function createCollapsibleDescriptions() {
    $$(".content > section.section .section-heading > p").forEach((paragraph) => {
      if (paragraph.dataset.motherCollapsible === "done" || paragraph.textContent.trim().length < 140) return;
      const details = doc.createElement("details");
      details.className = "mother-description-details";
      const summary = doc.createElement("summary");
      summary.textContent = "อ่านขอบเขตและรายละเอียด";
      const copy = paragraph.cloneNode(true);
      copy.dataset.motherDescriptionCopy = "true";
      details.append(summary, copy);
      paragraph.replaceWith(details);
      paragraph.dataset.motherCollapsible = "done";
    });
  }

  function addApplicationMetadata() {
    registry.forEach((app) => {
      app.openAddress = `#${app.target}`;
      app.kind = String(app.kind || "โมดูลในตัวแม่");
      app.group = String(app.group || "ไม่จัดกลุ่ม");
      app.roles = Array.isArray(app.roles) ? app.roles : ["All"];
      app.healthSource = String(app.healthSource || "ยังไม่มี health source");
      app.healthAddress = String(app.healthAddress || "");
    });
    window.MotorBoyApps = registry;
  }

  function bindEvents() {
    doc.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const action = target.closest("[data-mother-action]");
      if (action?.dataset.motherAction === "backup-export") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const original = $("#studioBackupExportBtn");
        if (original) original.click();
        else window.MotorBoyStudioHooks?.showToast?.("ไม่พบตัวส่งออกสำรองใน build นี้", true);
        return;
      }
      const toolControl = target.closest("[data-mother-tool]");
      if (toolControl) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const openTool = window.MotorBoyStudioHooks?.openTool;
        if (typeof openTool === "function") openTool(toolControl.dataset.motherTool);
        else window.MotorBoyStudioHooks?.showToast?.("เครื่องมือยังไม่โหลดใน build นี้", true);
        return;
      }
      const routeControl = target.closest("[data-mother-route]");
      if (routeControl) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const filter = routeControl.dataset.motherFilter || "";
        navigate(routeControl.dataset.motherRoute, { focus: true });
        if (filter) {
          const filterButton = $(`[data-registry-filter="${filter}"]`);
          if (filterButton) filterButton.click();
        }
        return;
      }
      const legacyRouteControl = target.closest("[data-scroll-target]");
      if (legacyRouteControl && !legacyRouteControl.hasAttribute("data-registry-target")) {
        const route = legacyRouteControl.dataset.scrollTarget;
        if (normalizeRoute(route)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          window.MotorBoyStudioHooks?.closeSidebar?.();
          navigate(route, { focus: true });
          return;
        }
      }
      const anchor = target.closest('a[href^="#"]');
      if (!anchor || anchor.hasAttribute("data-registry-target")) return;
      let route = "";
      try { route = decodeURIComponent(anchor.getAttribute("href").slice(1)); } catch { route = anchor.getAttribute("href").slice(1); }
      if (normalizeRoute(route)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        navigate(route, { focus: true });
      }
    }, true);

    $("#motherPageBack")?.addEventListener("click", goBack);
    $("#motherMenuSearch")?.addEventListener("input", (event) => renderMenu(event.currentTarget.value));
    window.addEventListener("hashchange", () => {
      const route = routeFromHash();
      if (route) {
        routeHistory = [];
        applyRoute(route);
      }
    });
    window.addEventListener("popstate", () => {
      const route = routeFromHash();
      if (route) {
        if (routeHistory.length) routeHistory.pop();
        applyRoute(route);
      }
    });
    window.addEventListener("online", requestRender);
    window.addEventListener("offline", requestRender);
    doc.addEventListener("keydown", (event) => {
      const target = event.target;
      const isTyping = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target?.isContentEditable;
      if (currentRoute === "menu" && event.key === "/" && !isTyping) {
        event.preventDefault();
        event.stopImmediatePropagation();
        $("#motherMenuSearch")?.focus();
      }
    }, true);
  }

  function observeLiveStatus() {
    if (typeof MutationObserver !== "function") return;
    const observer = new MutationObserver(requestRender);
    const selectors = [
      "#mascotHealth", "#systemRuntime", "#systemNetwork", "#activeCore", "#statRepos", "#statOffline",
      "#statKnowledge", "#knowledgeTotal", "#knowledgeStatusText", "#knowledgeStorageStatus", "#gitRepositoryState",
      "#gitRepositoryStatus", "#dropboxConnectionState", "#dropboxStatusMessage", "#atlasStatus", "#studyStatus",
      "#studyAllowlistCount", "#modelDatasetCount", "#modelLabelCount", "#modelArtifactStatus", "#financeDataStatus",
      "#financePointCount", "#visionFrameCount", "#visionLabelCount", "#gameStatus", "#transPairCount",
      "#transCategoryCount", "#transTrainStatus", "#t2tStatus", "#clarifyStatus", "#commerceCount",
      "#commerceAvgMargin", "#creativeStatus", "#cryptoStatus", "#newsStatus", "#liveVoiceStatus",
      "#agentEvalStatus", "#gitHubOAuthStatus", "#gitLabOAuthStatus", "#registryAvailableCount", "#registryEntryCount",
      "#mcpStatus", "#pluginStatus"
    ];
    selectors.forEach((selector) => {
      const node = $(selector);
      if (node) observer.observe(node, { attributes: true, childList: true, characterData: true, subtree: true });
    });
    const registry = $(".registry-tool-list");
    if (registry) observer.observe(registry, { attributes: true, childList: true, characterData: true, subtree: true });
  }

  function init() {
    addApplicationMetadata();
    createCollapsibleDescriptions();
    bindEvents();
    observeLiveStatus();
    renderOverview();
    renderAppRegistry();
    renderMenu();
    startHealthProbes();

    const initial = routeFromHash() || (window.location.hash ? null : "overview");
    if (initial) {
      if (!window.location.hash) window.history.replaceState({ motherConsoleRoute: initial }, "", fullPathWithHash(initial));
      applyRoute(initial);
    } else {
      applyRoute("overview");
    }
  }

  window.MotorBoyMotherConsole = Object.freeze({
    navigate,
    back: goBack,
    syncNavigation: () => updateNavigation(currentRoute),
    getCurrentRoute: () => currentRoute,
    getRegistry: () => registry.map((app) => ({
      appId: app.id,
      name: app.name,
      group: app.group,
      icon: app.icon,
      kind: app.kind,
      openAddress: app.openAddress,
      healthAddress: app.healthAddress,
      healthSource: app.healthSource,
      roles: [...app.roles],
      lastCheckedAt: app.lastCheckedAt || null,
      status: app.currentStatus || "unknown",
      statusReason: app.statusReason || "ยังไม่ตรวจ"
    }))
  });

  init();
})();
