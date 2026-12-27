(() => {
  "use strict";

  const STORAGE_KEY = "motorboy.studio.catalog.v1";
  const CORE_KEY = "motorboy.studio.core.v1";
  const CORES = ["antiX-core", "TailsOS-core", "Shop-AI-Core"];

  const CATEGORIES = {
    workshop: {
      name: "Workshop Operations",
      thai: "งานอู่ซ่อมรถ",
      icon: "wrench",
      subcategories: ["Service Bay", "ECU & Diagnostics", "Customer Jobs"]
    },
    developer: {
      name: "Developer Lab",
      thai: "งานโปรแกรมเมอร์",
      icon: "code",
      subcategories: ["Web Applications", "APIs & Services", "Tools & Scripts"]
    },
    ai: {
      name: "Shop AI Database",
      thai: "ฐานข้อมูล AI ร้าน",
      icon: "database",
      subcategories: ["Knowledge Base", "Customer Memory", "Prompt & Agents"]
    }
  };

  const TOOLS = {
    dtc: {
      name: "DTC Lookup",
      eyebrow: "WORKSHOP / OBD-II",
      description: "ค้นรหัสขัดข้องจากพจนานุกรมในเครื่อง พร้อมแยกกลุ่มระบบเบื้องต้น"
    },
    vin: {
      name: "VIN Inspector",
      eyebrow: "WORKSHOP / IDENTIFICATION",
      description: "ตรวจรูปแบบ VIN, WMI, ปีรุ่น และ check digit โดยไม่เชื่อมฐานข้อมูลภายนอก"
    },
    json: {
      name: "JSON Workbench",
      eyebrow: "DEVELOPER / DATA",
      description: "ตรวจ syntax, จัดรูปแบบ หรือบีบ JSON — ทุกอย่างเกิดขึ้นในหน้าเว็บนี้"
    },
    base64: {
      name: "Text Encoder",
      eyebrow: "DEVELOPER / ENCODING",
      description: "Base64 และ URL encode/decode แบบ UTF-8 รองรับภาษาไทย"
    },
    hash: {
      name: "SHA-256 Checksum",
      eyebrow: "SECURITY / INTEGRITY",
      description: "คำนวณ SHA-256 ของข้อความหรือไฟล์เพื่อตรวจความถูกต้องของข้อมูล"
    },
    catalog: {
      name: "Catalog Health",
      eyebrow: "LOCAL DATA / DIAGNOSTIC",
      description: "ตรวจสุขภาพ local sample catalog ในเบราว์เซอร์ — ไม่ใช่รายการ GitHub/GitLab และไม่ใช่ live repository"
    }
  };

  const DTC_CODES = {
    P0101: { system: "Fuel & Air Metering", title: "Mass Air Flow circuit range/performance", note: "ตรวจกรองอากาศ ท่อไอดี และเซนเซอร์ MAF" },
    P0128: { system: "Cooling System", title: "Coolant thermostat below regulating temperature", note: "ตรวจเทอร์โมสตัท น้ำยาหล่อเย็น และเซนเซอร์อุณหภูมิ" },
    P0171: { system: "Fuel System", title: "System too lean — Bank 1", note: "ตรวจลมรั่ว ระดับเชื้อเพลิง และค่าเชื้อเพลิงระยะสั้น/ยาว" },
    P0172: { system: "Fuel System", title: "System too rich — Bank 1", note: "ตรวจแรงดันเชื้อเพลิง หัวฉีด และเซนเซอร์ออกซิเจน" },
    P0300: { system: "Ignition / Misfire", title: "Random or multiple cylinder misfire detected", note: "ตรวจหัวเทียน คอยล์ สายหัวเทียน และระบบเชื้อเพลิง" },
    P0301: { system: "Ignition / Misfire", title: "Cylinder 1 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 1" },
    P0302: { system: "Ignition / Misfire", title: "Cylinder 2 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 2" },
    P0303: { system: "Ignition / Misfire", title: "Cylinder 3 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 3" },
    P0304: { system: "Ignition / Misfire", title: "Cylinder 4 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 4" },
    P0420: { system: "Emission Control", title: "Catalyst system efficiency below threshold — Bank 1", note: "ตรวจเซนเซอร์ O2 และตัวเร่งปฏิกิริยาหลังยืนยันว่าไม่มี misfire" },
    P0442: { system: "EVAP", title: "Evaporative emission system small leak", note: "เริ่มจากฝาถังน้ำมัน แล้วตรวจสายและวาล์ว EVAP" },
    P0455: { system: "EVAP", title: "Evaporative emission system large leak", note: "ตรวจฝาถัง สาย EVAP และซีลถังน้ำมัน" },
    P0500: { system: "Vehicle Speed", title: "Vehicle speed sensor malfunction", note: "ตรวจเซนเซอร์ความเร็ว สายไฟ และวงจรที่เกี่ยวข้อง" },
    P0700: { system: "Transmission", title: "Transmission control system malfunction", note: "อ่านรหัสเฉพาะระบบเกียร์เพิ่มจากโมดูล TCM" },
    U0100: { system: "Network Communication", title: "Lost communication with ECM/PCM", note: "ตรวจไฟเลี้ยง กราวด์ ฟิวส์ และเครือข่าย CAN" },
    U0121: { system: "Network Communication", title: "Lost communication with ABS control module", note: "ตรวจการสื่อสาร CAN และสถานะโมดูล ABS" }
  };

  const KNOWLEDGE_TYPES = {
    product: { label: "สินค้า / สต็อก", icon: "box" },
    service: { label: "บริการ / ขั้นตอน", icon: "wrench" },
    policy: { label: "นโยบาย / รับประกัน", icon: "shield" },
    memory: { label: "Customer Memory", icon: "spark" }
  };

  const DB_NAME = "motorboy-shop-ai";
  const DB_VERSION = 1;
  const KNOWLEDGE_STORE = "knowledge";
  const KNOWLEDGE_SEED_KEY = "motorboy.studio.knowledgeSeeded.v1";

  const seedKnowledge = [
    {
      id: "kb-battery-12v-60ah",
      title: "แบตเตอรี่ 12V 60Ah",
      type: "product",
      sku: "BAT-12V-60",
      price: 2890,
      stock: 8,
      tags: ["แบตเตอรี่", "12V", "60Ah"],
      content: "แบตเตอรี่รถยนต์ 12 โวลต์ 60 แอมป์-ชั่วโมง ตรวจสต็อกก่อนเสนอขาย และตรวจขั้วแบตเตอรี่กับค่า CCA ก่อนเปลี่ยน",
      source: "ข้อมูลตัวอย่าง — แก้ไขให้ตรงกับสต็อกร้าน",
      createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000,
      updatedAt: Date.now() - 3 * 24 * 60 * 60 * 1000
    },
    {
      id: "kb-battery-charging-check",
      title: "เช็กแบตเตอรี่และระบบชาร์จ",
      type: "service",
      sku: "SVC-BATT-CHECK",
      price: 150,
      stock: null,
      tags: ["แบตเตอรี่", "ไดชาร์จ", "ตรวจเช็ก"],
      content: "ตรวจ voltage ขณะดับเครื่อง ขณะติดเครื่อง และโหลดไฟ บันทึกค่าก่อน–หลัง ตรวจขั้วสายและรอยรั่วก่อนวินิจฉัยว่าแบตเตอรี่เสื่อม",
      source: "ขั้นตอนตัวอย่างของร้าน",
      createdAt: Date.now() - 2 * 24 * 60 * 60 * 1000,
      updatedAt: Date.now() - 2 * 24 * 60 * 60 * 1000
    },
    {
      id: "kb-battery-warranty",
      title: "เงื่อนไขรับประกันแบตเตอรี่",
      type: "policy",
      sku: "POL-BATT-12M",
      price: null,
      stock: null,
      tags: ["รับประกัน", "แบตเตอรี่", "นโยบาย"],
      content: "รับประกันตามเงื่อนไขผู้ผลิตและเอกสารการขาย เก็บวันที่ติดตั้ง เลขซีเรียล และผลทดสอบก่อน–หลัง ลูกค้าต้องแสดงใบงานหรือใบเสร็จเมื่อเคลม",
      source: "นโยบายตัวอย่าง — ต้องตรวจสอบกับผู้ผลิตจริง",
      createdAt: Date.now() - 24 * 60 * 60 * 1000,
      updatedAt: Date.now() - 24 * 60 * 60 * 1000
    },
    {
      id: "kb-intake-checklist",
      title: "เช็กลิสต์รับรถเข้าอู่",
      type: "memory",
      sku: "MEM-INTAKE",
      price: null,
      stock: null,
      tags: ["รับรถ", "ใบงาน", "ลูกค้า"],
      content: "บันทึกอาการที่ลูกค้าแจ้ง ระดับเชื้อเพลิง สิ่งของมีค่า รอยเสียหายเดิม และรูปหน้ารถก่อนเริ่มงาน ยืนยันช่องทางติดต่อก่อนนัดรับรถ",
      source: "workflow ตัวอย่าง",
      createdAt: Date.now() - 60 * 60 * 1000,
      updatedAt: Date.now() - 60 * 60 * 1000
    }
  ];


  const REGISTRY_TOOLS = {
    dtc: { code: "TB-001", name: "DTC Lookup", category: "workshop", module: "WORKSHOP OPS", runtime: "BROWSER", execution: "LOCAL ONLY", permissions: "NONE", provider: "Built-in local dictionary", fallback: "Not assigned", description: "ค้นรหัสขัดข้องจาก local dictionary ภายใน browser sandbox โดยไม่เรียกบริการภายนอก", input: { code: { type: "string", required: true } }, output: { description: "string", system: "string", severity: "string" } },
    vin: { code: "TB-002", name: "VIN Inspector", category: "workshop", module: "WORKSHOP OPS", runtime: "BROWSER", execution: "LOCAL ONLY", permissions: "NONE", provider: "Built-in VIN validator", fallback: "Not assigned", description: "ตรวจรูปแบบ VIN, WMI, ปีรุ่น และ check digit ภายใน browser โดยไม่เรียกฐานข้อมูลภายนอก", input: { vin: { type: "string", minLength: 17, maxLength: 17, required: true } }, output: { valid: "boolean", wmi: "string", modelYear: "string", checkDigit: "boolean" } },
    json: { code: "TB-003", name: "JSON Workbench", category: "developer", module: "DEVELOPER LAB", runtime: "BROWSER", execution: "LOCAL ONLY", permissions: "NONE", provider: "Native JSON parser", fallback: "Not assigned", description: "ตรวจ syntax, จัดรูปแบบ และบีบอัด JSON ภายในหน้าเว็บ", input: { source: { type: "string", required: true } }, output: { valid: "boolean", formatted: "string", error: "string|null" } },
    base64: { code: "TB-004", name: "Text Encoder", category: "developer", module: "DEVELOPER LAB", runtime: "BROWSER", execution: "LOCAL ONLY", permissions: "NONE", provider: "Web Platform TextEncoder", fallback: "Not assigned", description: "เข้ารหัสและถอดรหัส Base64 / URL ด้วย UTF-8 รองรับภาษาไทย", input: { text: { type: "string", required: true }, operation: { enum: ["base64-encode", "base64-decode", "url-encode", "url-decode"] } }, output: { result: "string", success: "boolean" } },
    hash: { code: "TB-005", name: "SHA-256 Checksum", category: "security", module: "SECURITY LAB", runtime: "BROWSER CRYPTO", execution: "LOCAL ONLY", permissions: "FILE PICKER ON DEMAND", provider: "Web Crypto API", fallback: "Not assigned", description: "คำนวณ SHA-256 ของข้อความหรือไฟล์ที่ผู้ใช้เลือก เพื่อใช้ตรวจความถูกต้องของข้อมูล", input: { source: { type: "string|File", required: true } }, output: { algorithm: "SHA-256", digest: "hex string" } },
    catalog: { code: "TB-006", name: "Catalog Health", category: "data", module: "DATA STUDIO", runtime: "BROWSER", execution: "LOCAL ONLY", permissions: "LOCAL STORAGE", provider: "Local browser catalog", fallback: "Not assigned", description: "ตรวจสุขภาพ metadata repository และสถานะข้อมูลตัวอย่างที่จัดเก็บใน browser", input: { scope: { type: "string", enum: ["repositories", "all"] } }, output: { repositoryCount: "number", categoryCounts: "object", storage: "string" } },
    "ai-code": { code: "TB-007", name: "AI Code Assistant", category: "developer", module: "DEVELOPER LAB", runtime: "GEMINI SERVER PROXY", execution: "ALLOWLISTED · SERVER PROXY", permissions: "Sends prompt to /api/gemini/dev-tool (no API key in browser)", provider: "Gemini Server Proxy (gemini-4-hydrogen)", fallback: "Unavailable when GEMINI_API_KEY is unset", description: "ผู้ช่วยวิเคราะห์ อธิบาย และรีแฟกเตอร์โค้ดผ่าน Gemini Server Proxy โดยไม่เปิดเผยคีย์ในเบราว์เซอร์", input: { prompt: { type: "string", required: true }, context: { type: "string", required: false } }, output: { output: "markdown string", model: "string" } },
    "api-designer": { code: "TB-008", name: "API Designer", category: "developer", module: "DEVELOPER LAB", runtime: "GEMINI SERVER PROXY", execution: "ALLOWLISTED · SERVER PROXY", permissions: "Sends spec request to /api/gemini/dev-tool", provider: "Gemini Server Proxy (gemini-4-hydrogen)", fallback: "Unavailable when GEMINI_API_KEY is unset", description: "ออกแบบ REST/JSON API contract, status codes และ OpenAPI schema ผ่าน Gemini Server Proxy", input: { prompt: { type: "string", required: true } }, output: { output: "markdown/openapi string", model: "string" } },
    "security-audit": { code: "TB-009", name: "Security Audit Planner", category: "security", module: "SECURITY LAB", runtime: "GEMINI SERVER PROXY", execution: "DEFENSIVE CHECKLIST ONLY", permissions: "Defensive review only; never scans external systems", provider: "Gemini Server Proxy (gemini-4-hydrogen)", fallback: "Unavailable when GEMINI_API_KEY is unset", description: "วางแผนตรวจสอบความปลอดภัยเชิงป้องกัน (OWASP, Auth, SSRF, Firestore Rules) โดยไม่สแกนระบบภายนอก", input: { prompt: { type: "string", required: true } }, output: { output: "defensive checklist string", model: "string" } },
    schema: { code: "TB-010", name: "Schema Explorer", category: "data", module: "DATABASE STUDIO", runtime: "GEMINI SERVER PROXY", execution: "ALLOWLISTED · SERVER PROXY", permissions: "Analyzes schema metadata via /api/gemini/dev-tool", provider: "Gemini Server Proxy (gemini-4-hydrogen)", fallback: "Unavailable when GEMINI_API_KEY is unset", description: "สำรวจและออกแบบโครงสร้าง Firestore/SQL entities, indexes และสิทธิ์เข้าถึงข้อมูล", input: { prompt: { type: "string", required: true } }, output: { output: "schema design string", model: "string" } },
    agent: { code: "TB-011", name: "Agent Orchestrator", category: "ai", module: "AI AGENT HUB", runtime: "GEMINI SERVER PROXY", execution: "WORKFLOW PLAN + APPROVAL GATE", permissions: "Plans multi-step workflows without auto-executing external mutations", provider: "Gemini Server Proxy (gemini-4-hydrogen)", fallback: "Unavailable when GEMINI_API_KEY is unset", description: "วางแผนลำดับงาน Agent พร้อมเครื่องมือ จุดตรวจสอบ และ Human Approval Gate", input: { prompt: { type: "string", required: true } }, output: { output: "workflow plan string", model: "string" } },
    knowledge: { code: "TB-012", name: "Knowledge Retriever", category: "ai", module: "AI AGENT HUB", runtime: "BROWSER INDEXEDDB", execution: "LOCAL KEYWORD RETRIEVAL", permissions: "READ LOCAL SHOP AI DATABASE", provider: "Shop AI Database local keyword index", fallback: "Not assigned", description: "ค้นคืนสินค้า บริการ นโยบาย และ Customer Memory จาก IndexedDB ในเครื่อง — ไม่ใช่ vector search และไม่ส่งข้อมูลออก", input: { query: { type: "string", required: true } }, output: { matches: "array", storage: "IndexedDB" } },
    "git": { code: "TB-013", name: "Git", category: "version-control", module: "DEVELOPER LAB", runtime: "OAUTH 2.0 + API ADAPTER", execution: "READ-ONLY INSPECT · CONFIRM WRITES", permissions: "User-approved GitHub/GitLab OAuth session; confirm remote writes", provider: "GitHub / GitLab OAuth 2.0 Server Proxy", fallback: "Requires OAuth popup sign-in", description: "ตรวจสอบสาขา คอมมิต และสถานะ repository จริงผ่าน GitHub/GitLab OAuth 2.0 — การเปลี่ยนแปลงฝั่งรีโมตต้องยืนยันทุกครั้ง", input: { provider: { enum: ["github", "gitlab"] }, repo: { type: "string", required: true } }, output: { branches: "string[]", commits: "array", pullRequests: "array" } },
    "gh": { code: "TB-014", name: "GitHub CLI (gh)", category: "version-control", module: "DEVELOPER LAB", runtime: "GITHUB OAUTH 2.0 ADAPTER", execution: "READ-ONLY + CONFIRMED ISSUE", permissions: "GitHub OAuth popup session; HttpOnly cookie; confirm writes", provider: "GitHub REST API via Server OAuth Proxy", fallback: "Requires GITHUB_CLIENT_ID/SECRET", description: "ตรวจรายการ repository, branches, commits และ Pull Requests จากบัญชี GitHub จริงผ่าน OAuth 2.0", input: { repo: { type: "string", required: true } }, output: { repos: "array", pullRequests: "array" } },
    "gitlab": { code: "TB-015", name: "GitLab", category: "version-control", module: "DEVELOPER LAB", runtime: "GITLAB OAUTH 2.0 ADAPTER", execution: "READ-ONLY PROJECT INSPECT", permissions: "GitLab OAuth popup session; HttpOnly cookie", provider: "GitLab REST API v4 via Server OAuth Proxy", fallback: "Requires GITLAB_CLIENT_ID/SECRET", description: "เชื่อมต่อโปรเจกต์ GitLab จริงเพื่อตรวจสาขา คอมมิต และ Merge Requests แบบปลอดภัย", input: { repo: { type: "string", required: true } }, output: { repos: "array", mergeRequests: "array" } },
    "python": { code: "TB-016", name: "Python", category: "programming", module: "DEVELOPER LAB", runtime: "PYODIDE WASM SANDBOX", execution: "SAME-ORIGIN WORKER · 45S LIMIT", permissions: "No host shell, network, or host filesystem; optional user-picked text inputs only", provider: "Pinned Pyodide 0.26.4 · same-origin WebAssembly Worker", fallback: "Requires Web Worker; runtime assets are cached after a successful online load", description: "รัน Python ใน WebAssembly Worker ที่แยกจากโฮสต์และบล็อก network ของโค้ด ผู้ใช้เลือกไฟล์ข้อความเองได้แบบ read-only; ไฟล์ผลลัพธ์ดาวน์โหลดได้เมื่อกดยินยอม ไม่มีการเขียนทับไฟล์เดิม", input: { source: { type: "string", required: true, maxBytes: 20000 }, files: { type: "selected-text-files[]", maxItems: 10, maxBytesEach: 1000000, maxBytesTotal: 2000000 } }, output: { stdout: "bounded string", stderr: "bounded string", result: "string|null", changedFiles: "optional user-approved downloads" } },
    "java": { code: "TB-017", name: "Java", category: "programming", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL RUNTIME · SANDBOX REQUIRED", permissions: "Workspace file access only; no unrestricted process or network access", provider: "Not configured (Phase 4 Local Shop Bridge JDK)", fallback: "Not configured", description: "Compile and run Java projects in a restricted JDK environment — รอเชื่อมต่อ Phase 4 Local Shop Bridge บนเครื่องคอมที่ร้าน", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "javascript": { code: "TB-018", name: "JavaScript", category: "programming", module: "DEVELOPER LAB", runtime: "QUICKJS WASM ISOLATE", execution: "ALLOWLISTED · 500 MS / 16 MB", permissions: "No host, network, filesystem, timer, or process access", provider: "QuickJS WebAssembly serverless runtime", fallback: "Not configured", description: "รัน JavaScript แบบจำกัดเวลาและหน่วยความจำใน QuickJS isolate ที่แยกจากโฮสต์และเบราว์เซอร์", input: { source: { type: "string", required: true, maxBytes: 20000 } }, output: { result: "JSON value", logs: "string[]", error: "string|null" } },
    "typescript": { code: "TB-019", name: "TypeScript", category: "programming", module: "DEVELOPER LAB", runtime: "SUCRASE + QUICKJS WASM", execution: "TRANSPILE + EXECUTE · NO TYPE CHECK", permissions: "No host, network, filesystem, module resolution, or process access", provider: "Sucrase transpiler + QuickJS WebAssembly", fallback: "Not configured", description: "ตัด type ออกจาก TypeScript แล้วรันใน QuickJS isolate — ไม่ได้ type-check และไม่รองรับ import/module resolution", input: { source: { type: "string", required: true, maxBytes: 20000 } }, output: { result: "JSON value", logs: "string[]", error: "string|null" } },
    "serial-port": { code: "TB-020", name: "Serial Port", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · BROWSER API", execution: "READ-ONLY · USER SELECTS PORT", permissions: "Explicit port selection; no transmit, ECU write, or firmware commands", provider: "Web Serial API (Chromium / secure context)", fallback: "Unavailable when Web Serial or an adapter is absent", description: "เปิดพอร์ตอนุกรมที่ผู้ใช้เลือกและอ่านข้อมูลแบบ real-time โดยไม่ส่งข้อมูลออกไปยังอุปกรณ์", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "ttl": { code: "TB-021", name: "TTL Interface", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · BROWSER API", execution: "READ-ONLY UART MONITOR", permissions: "Explicit adapter selection; verify voltage/pinout; no transmit", provider: "Web Serial API (USB-TTL adapter)", fallback: "Unavailable when Web Serial or an adapter is absent", description: "อ่านข้อมูล UART จากอะแดปเตอร์ USB-TTL ที่ผู้ใช้เลือก ต้องตรวจแรงดันและ pinout ก่อนต่อวงจรจริง", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "k-line": { code: "TB-022", name: "K-Line Interface", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEBSERIAL + @SMONGROT/SDK", execution: "READ-ONLY · WEBSERIAL & BENCH", permissions: "Explicit serial port selection; never writes, clears, or flashes ECU", provider: "@smongrot/sdk v0.1.3 (WebSerial 10400 8N1 + model lookup)", fallback: "Clearly labelled Bench Self-Test (synthetic; never treated as vehicle data)", description: "อ่าน ECM-ID, ค่าสด และ DTC แบบ beta จาก Honda K-Line; ROM/calibration READ และ DTC CLEAR ยังไม่รองรับและปิดไว้; ไม่มี WRITE/FLASH/ROM WRITE", input: { mode: { enum: ["webserial", "bench"] }, makerHint: { enum: ["auto", "keihin", "shindengen"] } }, output: { identity: "object", live: "LiveFrame", dtc: "DtcResult (beta; known Thai mapping only)" } },
    "ftdi": { code: "TB-023", name: "FTDI Adapter", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · FTDI FILTER", execution: "READ-ONLY · USER SELECTS PORT", permissions: "FTDI vendor filter (0x0403); no transmit or firmware operations", provider: "Web Serial API + FTDI USB-serial adapter", fallback: "Unavailable when Web Serial or an FTDI adapter is absent", description: "เลือกพอร์ต FTDI (USB vendor 0x0403) และอ่านข้อมูลอนุกรมโดยไม่เขียนแฟลชหรือส่งคำสั่ง", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "ch340": { code: "TB-024", name: "CH340 Adapter", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · CH340 FILTER", execution: "READ-ONLY · USER SELECTS PORT", permissions: "WCH vendor filter (0x1A86); no transmit or firmware operations", provider: "Web Serial API + CH340/CH341 USB-serial adapter", fallback: "Unavailable when Web Serial or a CH340 adapter is absent", description: "เลือกพอร์ต CH340/CH341 (USB vendor 0x1A86) และอ่านข้อมูลอนุกรมโดยไม่ส่งคำสั่งหรือแฟลชอุปกรณ์", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "wifi": { code: "TB-025", name: "Wi-Fi", category: "network-transfer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "NETWORK · NOT CONNECTED", permissions: "User-approved network scope; no credential collection", provider: "Not configured (Phase 4 Local Shop Bridge OS Network)", fallback: "Not configured", description: "Display planned Wi-Fi interface and connectivity metadata without changing network settings — รอติดตั้ง Phase 4 Local Shop Bridge", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "bluetooth": { code: "TB-026", name: "Bluetooth", category: "network-transfer", module: "DEVELOPER LAB", runtime: "WEB BLUETOOTH · BROWSER API", execution: "READ-ONLY GATT · USER SELECTS DEVICE", permissions: "Explicit device chooser; standard metadata reads only; disconnects after inspection", provider: "Web Bluetooth API (Chromium / secure context)", fallback: "Unavailable when Web Bluetooth or a compatible BLE device is absent", description: "เลือกอุปกรณ์ BLE และอ่านชื่อ รุ่น ผู้ผลิต แบตเตอรี่จาก GATT characteristics มาตรฐาน แล้วตัดการเชื่อมต่อ", input: { namePrefix: { type: "string", required: false, maxLength: 60 } }, output: { device: "object", services: "array", disconnected: "boolean" } },
    "ftp": { code: "TB-027", name: "FTP / SFTP", category: "network-transfer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "NETWORK · NOT CONNECTED", permissions: "Explicit host and path scope; no password storage; confirm uploads/deletes", provider: "Not configured (Phase 4 Local Shop Bridge Transfer)", fallback: "Not configured", description: "Plan scoped file transfers; uploads and deletes require explicit confirmation — รอติดตั้ง Phase 4 Local Shop Bridge", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "ssh": { code: "TB-028", name: "SSH", category: "network-transfer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "REMOTE · NOT CONNECTED", permissions: "Host allowlist and user confirmation; no arbitrary remote command execution", provider: "Not configured (Phase 4 Local Shop Bridge SSH)", fallback: "Not configured", description: "Plan secure remote connectivity and status inspection without enabling remote shell execution — รอติดตั้ง Phase 4 Local Shop Bridge", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "adb": { code: "TB-029", name: "Android Debug Bridge (ADB)", category: "device-management", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "DEVICE · NOT CONNECTED", permissions: "Explicit device selection; confirm install, uninstall and data-changing actions", provider: "Not configured (Phase 4 Local Shop Bridge ADB)", fallback: "Not configured", description: "Inspect Android device metadata and prepare safe development workflows after setup — รอติดตั้ง Phase 4 Local Shop Bridge", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "vm": { code: "TB-030", name: "Virtual Machine (VM)", category: "device-management", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL VIRTUALIZATION · NOT CONNECTED", permissions: "Explicit VM selection; confirm start, stop, snapshot and disk changes", provider: "Not configured (Phase 4 Local Shop Bridge Hypervisor)", fallback: "Not configured", description: "Catalog virtual machine lifecycle and resource metadata; no VM is started by this registry — รอติดตั้ง Phase 4 Local Shop Bridge", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "usb": { code: "TB-031", name: "USB Device Inspector", category: "device-management", module: "DEVELOPER LAB", runtime: "WEBUSB · BROWSER API", execution: "DESCRIPTOR READ · USER SELECTS DEVICE", permissions: "Explicit device chooser; descriptor metadata only; no control transfers or writes", provider: "WebUSB API (Chromium / secure context)", fallback: "Unavailable when WebUSB is absent or the device is protected", description: "เลือกอุปกรณ์ USB และอ่าน descriptor เช่น vendor, product, serial และ configuration โดยไม่ claim interface หรือส่ง control transfer", input: {}, output: { vendorId: "string", productId: "string", product: "string", configurations: "array" } }
  };

  const CORE_REGISTRY_TOOLS = new Set([
    "dtc", "vin", "json", "base64", "hash", "catalog",
    "knowledge", "javascript", "typescript",
    "ai-code", "api-designer", "security-audit", "schema", "agent",
    "python", "git", "gh", "gitlab", "k-line"
  ]);
  const RUNNABLE_REGISTRY_TOOLS = new Set([
    ...CORE_REGISTRY_TOOLS,
    "usb", "serial-port", "ttl", "ftdi", "ch340", "bluetooth"
  ]);
  const HARDWARE_TOOL_API = Object.freeze({
    usb: "webusb",
    "serial-port": "webserial",
    ttl: "webserial",
    ftdi: "webserial",
    ch340: "webserial",
    bluetooth: "webbluetooth"
  });

  function hardwareAvailability() {
    if (!window.MotorBoyHardware) return { webusb: false, webserial: false, webbluetooth: false };
    return window.MotorBoyHardware.availability(window.navigator);
  }

  function canRunRegistryTool(id) {
    const hardwareApi = HARDWARE_TOOL_API[id];
    if (hardwareApi) return Boolean(hardwareAvailability()[hardwareApi]);
    if (id === "python") return Boolean(window.MotorBoyPython?.isAvailable?.());
    if (id === "knowledge") {
      // Until IndexedDB initialization settles, expose the browser capability;
      // the tool still refuses to run until the database actually opened.
      return knowledgeResolved ? knowledgeReady : "indexedDB" in window;
    }
    return RUNNABLE_REGISTRY_TOOLS.has(id);
  }

  const now = Date.now();
  const localSampleCatalogEntries = [
    {
      id: "workshop-os",
      name: "motorboy/workshop-os",
      description: "ระบบเปิดงานซ่อม ติดตามสถานะรถ มอบหมายช่าง และเก็บประวัติการซ่อมของลูกค้า",
      category: "workshop",
      subcategory: "Service Bay",
      language: "TypeScript",
      branch: "main",
      files: 128,
      size: "24 MB",
      updatedAt: now - 18 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "ecu-diagnostic-suite",
      name: "motorboy/ecu-diagnostic-suite",
      description: "เครื่องมือเก็บผลตรวจ ECU, DTC และรายงานก่อน–หลังซ่อม สำหรับงานวินิจฉัยในอู่",
      category: "workshop",
      subcategory: "ECU & Diagnostics",
      language: "Python",
      branch: "main",
      files: 86,
      size: "18 MB",
      updatedAt: now - 2 * 60 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "service-job-cards",
      name: "motorboy/service-job-cards",
      description: "ใบงานดิจิทัลสำหรับหน้าร้าน ลูกค้า ช่าง และคลังอะไหล่ เชื่อมต่อกันแบบ local-first",
      category: "workshop",
      subcategory: "Customer Jobs",
      language: "JavaScript",
      branch: "develop",
      files: 54,
      size: "8 MB",
      updatedAt: now - 26 * 60 * 60 * 1000,
      offline: false,
      private: true,
      core: "antiX-core"
    },
    {
      id: "studio-web-console",
      name: "motorboy/studio-web-console",
      description: "หน้าควบคุม repository และ workspace ของ MotorBoy Studio ใช้งานได้ทั้งออนไลน์และออฟไลน์",
      category: "developer",
      subcategory: "Web Applications",
      language: "JavaScript",
      branch: "main",
      files: 32,
      size: "4 MB",
      updatedAt: now - 35 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "local-first-api",
      name: "motorboy/local-first-api",
      description: "API สำหรับเชื่อมข้อมูลหน้าร้านกับฐานข้อมูลภายใน รองรับคิวซิงก์เมื่อเครือข่ายกลับมา",
      category: "developer",
      subcategory: "APIs & Services",
      language: "Python",
      branch: "main",
      files: 71,
      size: "12 MB",
      updatedAt: now - 5 * 60 * 60 * 1000,
      offline: true,
      private: true,
      core: "antiX-core"
    },
    {
      id: "devbox-toolset",
      name: "motorboy/devbox-toolset",
      description: "สคริปต์ตั้งค่าเครื่องพัฒนา สำรอง Git bundle และตรวจสอบสภาพแวดล้อมก่อนเริ่มงาน",
      category: "developer",
      subcategory: "Tools & Scripts",
      language: "Shell",
      branch: "main",
      files: 24,
      size: "2 MB",
      updatedAt: now - 3 * 24 * 60 * 60 * 1000,
      offline: true,
      private: false,
      core: "TailsOS-core"
    },
    {
      id: "shop-ai-knowledge-base",
      name: "motorboy/shop-ai-knowledge-base",
      description: "คลังความรู้กลางของร้านสำหรับ RAG ครอบคลุมสินค้า บริการ ราคา สต็อก และนโยบายการรับประกัน",
      category: "ai",
      subcategory: "Knowledge Base",
      language: "Python",
      branch: "main",
      files: 96,
      size: "32 MB",
      updatedAt: now - 12 * 60 * 1000,
      offline: true,
      private: true,
      core: "Shop-AI-Core"
    },
    {
      id: "customer-memory-vault",
      name: "motorboy/customer-memory-vault",
      description: "หน่วยความจำบริบทลูกค้าและประวัติการสนทนาแบบแยกสิทธิ์ พร้อมนโยบายเก็บรักษาและลบข้อมูล",
      category: "ai",
      subcategory: "Customer Memory",
      language: "TypeScript",
      branch: "develop",
      files: 64,
      size: "16 MB",
      updatedAt: now - 4 * 60 * 60 * 1000,
      offline: true,
      private: true,
      core: "Shop-AI-Core"
    },
    {
      id: "shop-counter-agent",
      name: "motorboy/shop-counter-agent",
      description: "ผู้ช่วย AI หน้าร้านสำหรับตอบคำถาม ค้นหาสต็อก และส่งต่อให้พนักงานเมื่อคำตอบไม่มั่นใจ",
      category: "ai",
      subcategory: "Prompt & Agents",
      language: "Python",
      branch: "main",
      files: 43,
      size: "9 MB",
      updatedAt: now - 8 * 60 * 60 * 1000,
      offline: false,
      private: true,
      core: "Shop-AI-Core"
    }
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[character]);

  function loadRepositories() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(saved) && saved.length) return saved;
    } catch (error) {
      console.warn("Could not read local catalog", error);
    }
    return localSampleCatalogEntries;
  }

  const savedCore = (() => {
    try { return localStorage.getItem(CORE_KEY); } catch { return null; }
  })();

  const state = {
    repositories: loadRepositories(),
    filter: "all",
    query: "",
    sort: "updated",
    core: CORES.includes(savedCore) ? savedCore : "antiX-core",
    knowledge: [],
    knowledgeQuery: "",
    knowledgeType: "all"
  };

  const repoGrid = $("#repoGrid");
  const emptyState = $("#emptyState");
  const repoSearch = $("#repoSearch");
  const repoSort = $("#repoSort");
  const detailDialog = $("#detailDialog");
  const toolDialog = $("#toolDialog");
  const knowledgeDialog = $("#knowledgeDialog");
  const terminalDrawer = $("#terminalDrawer");
  const repositoryVault = {
    provider: "github",
    gitRepositories: [],
    gitLoaded: false,
    gitLogin: null,
    gitError: "",
    dropboxConfigured: false,
    dropboxConnected: false,
    dropboxReady: false,
    dropboxEntries: [],
    dropboxUploadBusy: false
  };
  const terminalOutput = $("#terminalOutput");
  const terminalInput = $("#terminalInput");
  const mainShell = $("#main-content");
  let toastTimer;
  let terminalBooted = false;
  let terminalReturnFocus = null;
  let terminalReturnNavigation = "overview";
  let activeNavigation = "overview";
  let sidebarReturnFocus = null;
  let knowledgeReady = false;
  let knowledgeResolved = false;

  function timeAgo(timestamp) {
    const seconds = Math.max(1, Math.floor((Date.now() - Number(timestamp)) / 1000));
    if (seconds < 60) return "เมื่อสักครู่";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} นาทีที่แล้ว`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ชม.ที่แล้ว`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} วันที่แล้ว`;
    return new Date(timestamp).toLocaleDateString("th-TH");
  }

  function splitRepoName(fullName) {
    const parts = String(fullName).split("/");
    return { owner: parts.length > 1 ? parts[0] : "operator", name: parts.length > 1 ? parts.slice(1).join("/") : parts[0] };
  }

  function findRepository(query) {
    const needle = String(query || "").trim().toLowerCase();
    if (!needle) return null;
    return state.repositories.find((repo) => {
      const shortName = splitRepoName(repo.name).name.toLowerCase();
      return repo.id.toLowerCase() === needle || repo.name.toLowerCase() === needle || shortName === needle;
    });
  }

  function renderStats() {
    const repositoryCount = repositoryVault.gitLoaded ? repositoryVault.gitRepositories.length : null;
    const fileCount = repositoryVault.dropboxConnected ? repositoryVault.dropboxEntries.filter((entry) => entry.kind === "file").length : null;
    $("#statRepos").textContent = repositoryCount === null ? "—" : String(repositoryCount).padStart(2, "0");
    $("#statOffline").textContent = fileCount === null ? "—" : String(fileCount).padStart(2, "0");
    $("#navRepoCount").textContent = repositoryCount === null ? "—" : repositoryCount;
    $("#repoHeadingCount").textContent = repositoryCount === null ? "—" : repositoryCount;
    $("#navToolCount").textContent = String(Object.keys(TOOLS).length).padStart(2, "0");
    $("#toolCount").textContent = String(Object.keys(TOOLS).length).padStart(2, "0");
    $("#systemRuntime").textContent = `${CORE_REGISTRY_TOOLS.size} callable tools`;
    Object.keys(CATEGORIES).forEach((category) => {
      $$(`[data-category-count="${category}"]`).forEach((element) => {
        element.textContent = state.repositories.filter((repo) => repo.category === category).length;
      });
      $(`[data-category-card="${category}"]`)?.classList.toggle("selected", state.filter === category);
    });
  }

  function repositoryCard(repo) {
    const provider = repo.provider === "gitlab" ? "GitLab" : "GitHub";
    const expectedHost = repo.provider === "gitlab" ? "gitlab.com" : "github.com";
    const fullName = String(repo.fullName || "Repository");
    const branch = String(repo.defaultBranch || "main");
    const language = String(repo.language || "—");
    const timestamp = Date.parse(String(repo.updatedAt || ""));
    const updated = Number.isFinite(timestamp) ? timeAgo(timestamp) : "—";
    let link = "";
    try {
      const parsed = new URL(String(repo.htmlUrl || ""));
      if (parsed.protocol === "https:" && parsed.hostname === expectedHost) link = parsed.href;
    } catch { /* Do not render untrusted provider URLs as links. */ }
    const names = splitRepoName(fullName);
    return `
      <article class="repo-card" data-git-repo="${escapeHTML(fullName)}">
        <div class="repo-card-top">
          <span class="repo-type-icon developer">${icon("repo")}</span>
          <span class="repo-title"><span>${escapeHTML(names.owner)}/</span><strong>${escapeHTML(names.name)}</strong></span>
          <span class="visibility">${repo.private ? icon("lock") : ""}${repo.private ? "PRIVATE" : "PUBLIC"}</span>
        </div>
        <p class="repo-description">Live repository metadata from ${provider}. Git source files remain with the provider; this listing does not imply a Dropbox mirror.</p>
        <div class="repo-tags"><span>${escapeHTML(provider)}</span><span>${escapeHTML(language)}</span></div>
        <div class="repo-meta">
          <span>${icon("branch")} ${escapeHTML(branch)}</span>
          <span class="updated">${escapeHTML(updated)}</span>
          ${link ? `<a class="vault-repo-link" href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>` : ""}
        </div>
      </article>`;
  }

  function renderRepositories() {
    const query = String(repoSearch?.value || "").trim().toLowerCase();
    const repositories = repositoryVault.gitRepositories.filter((repo) => (
      !query || `${repo.fullName} ${repo.defaultBranch} ${repo.language}`.toLowerCase().includes(query)
    )).sort((a, b) => {
      if (repoSort?.value === "name") return String(a.fullName).localeCompare(String(b.fullName));
      return Date.parse(String(b.updatedAt || "")) - Date.parse(String(a.updatedAt || ""));
    });
    repoGrid.innerHTML = repositories.map(repositoryCard).join("");
    repoGrid.hidden = repositories.length === 0;
    emptyState.hidden = repositories.length !== 0;
    const title = $("#repoEmptyTitle");
    const message = $("#repoEmptyMessage");
    if (query) {
      if (title) title.textContent = "ไม่พบ repository ที่ตรงกับคำค้น";
      if (message) message.textContent = "ล้างคำค้นหาหรือโหลดรายการจาก Git provider ใหม่";
    } else if (!repositoryVault.gitLoaded) {
      if (title) title.textContent = "ยังไม่มี repository ที่โหลด";
      if (message) message.textContent = repositoryVault.gitError || "เชื่อม GitHub หรือ GitLab แล้วกด Refresh เพื่ออ่าน metadata จริง";
    } else {
      if (title) title.textContent = "ไม่พบ repository ในบัญชีที่เชื่อมต่อ";
      if (message) message.textContent = "Git provider ตอบกลับเป็นรายการว่าง · ไม่มีการเติม seed/mock repositories";
    }
    renderStats();
  }

  function render() {
    renderStats();
    renderRepositories();
  }

  function setVaultState(element, label, stateName) {
    if (!element) return;
    element.textContent = label;
    element.dataset.state = stateName || "unknown";
  }

  function renderDropboxEntries() {
    const list = $("#dropboxEntryList");
    if (!list) return;
    if (!repositoryVault.dropboxEntries.length) {
      list.innerHTML = '<li class="vault-list-empty">Dropbox Incoming is empty · no archive has been uploaded yet.</li>';
      return;
    }
    list.innerHTML = repositoryVault.dropboxEntries.map((entry) => {
      const size = entry.kind === "file" ? formatVaultBytes(entry.size) : "Folder";
      const timestamp = Date.parse(String(entry.modifiedAt || ""));
      const modified = Number.isFinite(timestamp) ? timeAgo(timestamp) : "";
      return `<li><strong title="${escapeHTML(entry.name)}">${escapeHTML(entry.name)}</strong><span class="vault-file-kind">${escapeHTML(entry.kind.toUpperCase())}</span><small>${escapeHTML(size)}${modified ? ` · ${escapeHTML(modified)}` : ""}</small></li>`;
    }).join("");
  }

  function formatVaultBytes(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return "Size unavailable";
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB"];
    let amount = bytes;
    let unit = -1;
    do { amount /= 1024; unit += 1; } while (amount >= 1024 && unit < units.length - 1);
    return `${amount.toFixed(amount >= 10 ? 0 : 1)} ${units[unit]}`;
  }

  function updateDropboxControls() {
    const selectedFile = $("#dropboxArchiveInput")?.files?.[0];
    $("#dropboxRefresh").disabled = !repositoryVault.dropboxConfigured || repositoryVault.dropboxUploadBusy;
    $("#dropboxListRefresh").disabled = !repositoryVault.dropboxReady || repositoryVault.dropboxUploadBusy;
    $("#dropboxUploadButton").disabled = !repositoryVault.dropboxReady || !selectedFile || repositoryVault.dropboxUploadBusy;
    $("#dropboxOwnerSignIn").disabled = repositoryVault.dropboxUploadBusy;
  }

  function showDropboxState(label, stateName, message) {
    setVaultState($("#dropboxConnectionState"), label, stateName);
    if (message) $("#dropboxStatusMessage").textContent = message;
    updateDropboxControls();
    renderStats();
  }

  async function getDropboxOwnerToken({ promptSignIn = false } = {}) {
    const cloud = window.MotorBoyCloud;
    if (!cloud) throw new Error("Owner sign-in service is not ready. Reload the page and try again.");
    await cloud.init?.();
    let user = cloud.getState?.()?.user || null;
    if (promptSignIn || !user?.isOwner) user = await cloud.signInWithGoogle();
    if (!user?.isOwner) throw new Error("กรุณาเลือกบัญชี Google เจ้าของที่ยืนยันอีเมลแล้ว");
    const token = await cloud.getIdToken();
    if (!token) throw new Error("ไม่สามารถยืนยันบัญชีเจ้าของได้");
    return token;
  }

  async function callDropbox(action, { method = "GET", query = {}, body = null, token = "" } = {}) {
    const params = new URLSearchParams({ action, ...query });
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers["Content-Type"] = "application/json";
    const response = await window.fetch(`/api/dropbox?${params.toString()}`, {
      method,
      headers,
      cache: "no-store",
      credentials: "same-origin",
      ...(body !== null ? { body: JSON.stringify(body) } : {})
    });
    let data = {};
    try { data = await response.json(); } catch { /* Use a generic status below. */ }
    if (!response.ok || !data.ok) {
      const error = new Error(String(data.message || data.error || `Dropbox request failed (${response.status})`));
      error.code = String(data.error || "dropbox_request_failed");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function refreshDropboxList(token) {
    const listing = await callDropbox("list", {
      query: { path: "/Repository Vault/Incoming" },
      token
    });
    repositoryVault.dropboxEntries = Array.isArray(listing.entries) ? listing.entries : [];
    renderDropboxEntries();
    renderStats();
    return listing;
  }

  async function refreshDropboxVault({ promptSignIn = false } = {}) {
    if (!repositoryVault.dropboxConfigured) {
      showDropboxState("NOT CONFIGURED", "error", "Dropbox App Folder credentials are missing from server secrets. No connection or sync is active.");
      return;
    }
    repositoryVault.dropboxUploadBusy = true;
    updateDropboxControls();
    showDropboxState("CHECKING", "unknown", "กำลังยืนยันบัญชีเจ้าของและตรวจ Dropbox App Folder…");
    try {
      const token = await getDropboxOwnerToken({ promptSignIn });
      const status = await callDropbox("status", { token });
      repositoryVault.dropboxConnected = Boolean(status.connected);
      if (!status.vaultExists) {
        repositoryVault.dropboxReady = false;
        repositoryVault.dropboxEntries = [];
        renderDropboxEntries();
        showDropboxState("FOLDER MISSING", "error", `เชื่อม Dropbox ได้ แต่ไม่พบ ${status.vaultPath || "/Repository Vault"} ใน App Folder · ไม่มีการสร้างหรือย้ายไฟล์อัตโนมัติ`);
        return;
      }
      await refreshDropboxList(token);
      repositoryVault.dropboxReady = true;
      showDropboxState("CONNECTED · APP FOLDER", "connected", `ยืนยัน Dropbox account แล้ว · ${status.account?.displayName || "Dropbox account"} · รายการไฟล์อ่านจาก Dropbox จริง · repository sync ยังไม่ได้ตั้งค่า`);
    } catch (error) {
      repositoryVault.dropboxReady = false;
      const needsSignIn = error.code === "owner_auth_required" || error.status === 401;
      const stateName = needsSignIn ? "unknown" : "error";
      const label = needsSignIn ? "OWNER SIGN-IN REQUIRED" : "NOT VERIFIED";
      const message = needsSignIn
        ? "Dropbox server credentials exist · sign in with the verified owner Google account to read the vault."
        : String(error?.message || "ตรวจ Dropbox ไม่สำเร็จ · ยังไม่มีการยืนยัน sync");
      showDropboxState(label, stateName, message);
    } finally {
      repositoryVault.dropboxUploadBusy = false;
      updateDropboxControls();
    }
  }

  async function probeDropboxConfiguration() {
    try {
      const response = await window.fetch("/api/dropbox?action=status", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      let data = {};
      try { data = await response.json(); } catch { /* Report the unavailable endpoint. */ }
      if (response.status === 401 && data.configured) {
        repositoryVault.dropboxConfigured = true;
        showDropboxState("OWNER SIGN-IN REQUIRED", "unknown", "Dropbox server integration is configured · owner sign-in is required before listing files.");
        const cloud = window.MotorBoyCloud;
        await cloud?.init?.();
        if (cloud?.getState?.()?.user?.isOwner) await refreshDropboxVault();
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      repositoryVault.dropboxConfigured = Boolean(data.configured);
      if (!data.configured) {
        repositoryVault.dropboxConnected = false;
        repositoryVault.dropboxReady = false;
        showDropboxState("NOT CONFIGURED", "error", "Dropbox connector ที่ Arena ไม่ใช่ app credential · ตั้งค่า Dropbox App Folder server-side ก่อนจึงจะเปิดดู/อัปโหลดไฟล์ได้");
        return;
      }
      await refreshDropboxVault();
    } catch (error) {
      showDropboxState("NOT VERIFIED", "error", String(error?.message || "ตรวจ Dropbox status ไม่สำเร็จ"));
    }
  }

  async function restoreGitProviderSession() {
    const provider = $("#repoProviderSelect")?.value === "gitlab" ? "gitlab" : "github";
    if (typeof window.fetch !== "function") {
      repositoryVault.gitRepositories = [];
      repositoryVault.gitLoaded = false;
      repositoryVault.gitError = `ยังไม่ได้เชื่อมต่อ ${provider === "gitlab" ? "GitLab" : "GitHub"} · เชื่อมต่อ backend ก่อนโหลด repository จริง`;
      setVaultState($("#gitRepositoryState"), "NOT CONNECTED", "unknown");
      $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
      renderRepositories();
      return;
    }
    try {
      const response = await window.fetch("/api/auth/status", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || `OAuth status failed (${response.status})`);
      const info = provider === "gitlab" ? data.gitlab : data.github;
      if (info?.connected) {
        await loadGitRepositories();
        return;
      }
      repositoryVault.gitRepositories = [];
      repositoryVault.gitLoaded = false;
      repositoryVault.gitLogin = null;
      repositoryVault.gitError = info?.configured
        ? `ยังไม่ได้เชื่อมต่อ ${provider === "gitlab" ? "GitLab" : "GitHub"} · กด Connect เพื่ออ่าน repository จริง`
        : `${provider === "gitlab" ? "GitLab" : "GitHub"} OAuth credentials are not configured on the server`;
      setVaultState($("#gitRepositoryState"), info?.configured ? "NOT CONNECTED" : "OAUTH NOT CONFIGURED", info?.configured ? "unknown" : "error");
      $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
      renderRepositories();
    } catch (error) {
      repositoryVault.gitRepositories = [];
      repositoryVault.gitLoaded = false;
      repositoryVault.gitError = String(error?.message || "ไม่สามารถตรวจสถานะ Git OAuth ได้");
      setVaultState($("#gitRepositoryState"), "STATUS UNAVAILABLE", "error");
      $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
      renderRepositories();
    }
  }

  async function loadGitRepositories() {
    const provider = $("#repoProviderSelect").value === "gitlab" ? "gitlab" : "github";
    repositoryVault.provider = provider;
    repositoryVault.gitRepositories = [];
    repositoryVault.gitLoaded = false;
    repositoryVault.gitError = `กำลังอ่านรายการจริงจาก ${provider === "gitlab" ? "GitLab" : "GitHub"}…`;
    setVaultState($("#gitRepositoryState"), "LOADING", "unknown");
    $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
    renderRepositories();
    try {
      const response = await window.fetch(`/api/git/repos?provider=${encodeURIComponent(provider)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      let data = {};
      try { data = await response.json(); } catch { /* Use HTTP status as the error. */ }
      if (!response.ok || !data.ok) {
        if (response.status === 401 || data.error === "not_connected") {
          repositoryVault.gitError = `ยังไม่ได้เชื่อมต่อ ${provider === "gitlab" ? "GitLab" : "GitHub"} · กด Connect เพื่ออ่าน repository จริง`;
          setVaultState($("#gitRepositoryState"), "NOT CONNECTED", "unknown");
        } else {
          repositoryVault.gitError = String(data.message || data.error || `Git provider request failed (${response.status})`);
          setVaultState($("#gitRepositoryState"), "REQUEST FAILED", "error");
        }
        $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
        renderRepositories();
        return;
      }
      repositoryVault.gitRepositories = (Array.isArray(data.repos) ? data.repos : []).map((repo) => ({ ...repo, provider }));
      repositoryVault.gitLoaded = true;
      repositoryVault.gitLogin = String(data.login || "");
      repositoryVault.gitError = "";
      const providerName = provider === "gitlab" ? "GitLab" : "GitHub";
      setVaultState($("#gitRepositoryState"), `CONNECTED · ${providerName}`, "connected");
      $("#gitRepositoryStatus").textContent = `LIVE METADATA · ${repositoryVault.gitLogin ? `@${repositoryVault.gitLogin} · ` : ""}${repositoryVault.gitRepositories.length} repositories · source files remain on ${providerName}`;
      renderRepositories();
    } catch (error) {
      repositoryVault.gitError = String(error?.message || "ไม่สามารถเชื่อม Git provider ได้");
      setVaultState($("#gitRepositoryState"), "REQUEST FAILED", "error");
      $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
      renderRepositories();
    }
  }

  function encodeVaultChunk(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return window.btoa(binary);
  }

  async function uploadSelectedDropboxArchive() {
    const input = $("#dropboxArchiveInput");
    const file = input?.files?.[0];
    if (!file || !repositoryVault.dropboxReady || repositoryVault.dropboxUploadBusy) return;
    const maxBytes = 512 * 1024 * 1024;
    if (!file.size || file.size > maxBytes) {
      $("#dropboxUploadStatus").textContent = "Archive must be non-empty and no larger than 512 MiB.";
      return;
    }
    const accepted = window.confirm(`Upload ${file.name} (${formatVaultBytes(file.size)}) to Dropbox App Folder /Repository Vault/Incoming?\\n\\nThis is a one-time archive upload, not automatic Git sync.`);
    if (!accepted) return;

    repositoryVault.dropboxUploadBusy = true;
    updateDropboxControls();
    const status = $("#dropboxUploadStatus");
    status.textContent = "กำลังเริ่ม Dropbox upload session…";
    try {
      const token = await getDropboxOwnerToken();
      const started = await callDropbox("upload-start", {
        method: "POST",
        token,
        body: { filename: file.name, size: file.size, confirmed: true }
      });
      const chunkBytes = Math.min(Number(started.chunkBytes) || 2 * 1024 * 1024, 2 * 1024 * 1024);
      let offset = 0;
      while (offset < file.size) {
        const end = Math.min(offset + chunkBytes, file.size);
        const data = encodeVaultChunk(await file.slice(offset, end).arrayBuffer());
        const isFinal = end === file.size;
        const result = await callDropbox(isFinal ? "upload-finish" : "upload-append", {
          method: "POST",
          token,
          body: {
            sessionId: started.sessionId,
            offset,
            totalSize: file.size,
            data,
            ...(isFinal ? { filename: file.name, confirmed: true } : {})
          }
        });
        offset = end;
        status.textContent = isFinal
          ? `Upload confirmed by Dropbox · ${result.path || file.name} · ${formatVaultBytes(file.size)} · automatic Git sync is not configured.`
          : `Uploading archive to Dropbox · ${formatVaultBytes(offset)} / ${formatVaultBytes(file.size)}`;
      }
      input.value = "";
      await refreshDropboxList(token);
      showToast("Dropbox ยืนยันการอัปโหลด archive แล้ว · ไม่มี automatic sync", false);
    } catch (error) {
      status.textContent = `Upload ไม่สำเร็จ · ${String(error?.message || "Dropbox request failed")} · ยังไม่มีการยืนยัน sync`;
    } finally {
      repositoryVault.dropboxUploadBusy = false;
      updateDropboxControls();
    }
  }

  const SECTION_LABELS = {
    overview: "หน้าแรก",
    categories: "พื้นที่ทำงาน",
    "studio-ai": "RCMB AI แชต",
    repositories: "คลังงาน",
    "shop-ai": "คลังความรู้ร้าน",
    workbench: "AI Workbench",
    "model-lab": "ฝึกโมเดล AI",
    "translation-lab": "แปลภาษา 2 ฝ่าย",
    atlas: "Project Atlas",
    study: "ส่งลิงก์ศึกษา",
    "module-detail": "โครงสร้างโมดูล",
    "tool-registry": "แค็ตตาล็อกเครื่องมือ",
    tools: "เครื่องมือช่าง",
    console: "Shop Console"
  };

  function mobileTabForSection(id) {
    if (id === "studio-ai") return "studio-ai";
    if (id === "workbench" || id === "model-lab" || id === "translation-lab") return "train";
    if (id === "study" || id === "shop-ai" || id === "atlas") return "study";
    return "overview";
  }

  function setActiveNavigation(id) {
    if (id && id !== "console") activeNavigation = id;
    $$(".nav-item").forEach((item) => {
      const active = item.dataset.scrollTarget === id || (id === "console" && item.hasAttribute("data-open-terminal"));
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
    });
    const activeTab = mobileTabForSection(id);
    $$(".mobile-tab[data-mobile-tab]").forEach((tab) => {
      if (tab.dataset.mobileTab === "menu") return;
      const active = tab.dataset.mobileTab === activeTab;
      tab.classList.toggle("active", active);
      if (active) tab.setAttribute("aria-current", "location");
      else tab.removeAttribute("aria-current");
    });
    const topbarTitle = $("#topbarSectionTitle");
    if (topbarTitle && SECTION_LABELS[id]) topbarTitle.textContent = SECTION_LABELS[id];
  }

  function scrollToSection(id) {
    const sidebar = $("#sidebar");
    const sidebarWasOpen = sidebar.classList.contains("open");
    const mobileNavigation = sidebarWasOpen && window.matchMedia("(max-width: 960px)").matches;
    if (window.MotorBoyMotherConsole?.navigate) {
      window.MotorBoyMotherConsole.navigate(id);
      closeSidebar();
      if (mobileNavigation && mainShell) {
        try { mainShell.focus({ preventScroll: true }); } catch { mainShell.focus(); }
      }
      return;
    }
    setActiveNavigation(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    closeSidebar();
    if (mobileNavigation && mainShell) {
      try { mainShell.focus({ preventScroll: true }); } catch { mainShell.focus(); }
    }
  }

  function showToast(message, error = false) {
    const toast = $("#toast");
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle("error", error);
    toast.classList.add("show");
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function syncMainInert() {
    const modalOpen = $("#sidebar").classList.contains("open") || terminalDrawer.classList.contains("open");
    mainShell.inert = modalOpen;
    if (modalOpen) mainShell.setAttribute("inert", "");
    else mainShell.removeAttribute("inert");
  }

  function focusableIn(container) {
    return $$("a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])", container)
      .filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true" && !element.closest("[hidden]"));
  }

  function trapTab(container, event) {
    const focusable = focusableIn(container);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }

  function openSidebar(trigger = null) {
    const sidebar = $("#sidebar");
    sidebarReturnFocus = trigger instanceof HTMLElement ? trigger : $("#mobileMenu");
    sidebar.classList.add("open");
    $("#sidebarBackdrop").classList.add("show");
    $("#mobileMenu").setAttribute("aria-expanded", "true");
    $("#mobileTabMenu")?.setAttribute("aria-expanded", "true");
    if (window.matchMedia("(max-width: 960px)").matches) {
      sidebar.setAttribute("role", "dialog");
      sidebar.setAttribute("aria-modal", "true");
    }
    syncMainInert();
    $("#sidebarClose").focus();
  }

  function closeSidebar(restoreFocus = false) {
    const sidebar = $("#sidebar");
    sidebar.classList.remove("open");
    sidebar.removeAttribute("role");
    sidebar.removeAttribute("aria-modal");
    $("#sidebarBackdrop").classList.remove("show");
    $("#mobileMenu").setAttribute("aria-expanded", "false");
    $("#mobileTabMenu")?.setAttribute("aria-expanded", "false");
    syncMainInert();
    if (restoreFocus && window.matchMedia("(max-width: 960px)").matches) {
      (sidebarReturnFocus || $("#mobileMenu")).focus();
    }
    sidebarReturnFocus = null;
  }

  function closeDialog(id) {
    const dialog = document.getElementById(id);
    if (!dialog) return;
    if (id === "toolDialog") {
      stopHardwareSerial(true);
      window.MotorBoyKLine?.stopLive?.();
    }
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }

  function openRepositoryDetail(id) {
    const repo = state.repositories.find((item) => item.id === id);
    if (!repo) return;
    closeTerminal();
    const category = CATEGORIES[repo.category] || CATEGORIES.developer;
    $("#detailContent").innerHTML = `
      <div class="detail-wrap">
        <div class="detail-hero">
          <span class="repo-type-icon ${escapeHTML(repo.category)}">${icon(category.icon)}</span>
          <div><h2>${escapeHTML(splitRepoName(repo.name).name)}</h2><p>${escapeHTML(category.name)} / ${escapeHTML(repo.subcategory)}</p></div>
          <button class="icon-button" data-close-dialog="detailDialog" aria-label="ปิด">${icon("x")}</button>
        </div>
        <p class="detail-description">${escapeHTML(repo.description)}</p>
        <div class="repo-tags"><span>${escapeHTML(repo.language)}</span><span>${escapeHTML(repo.core)}</span>${repo.offline ? '<span class="offline-tag">OFFLINE READY</span>' : ""}</div>
        <div class="detail-grid">
          <div><small>BRANCH</small><strong>${escapeHTML(repo.branch)}</strong></div>
          <div><small>FILES</small><strong>${escapeHTML(repo.files)}</strong></div>
          <div><small>SIZE</small><strong>${escapeHTML(repo.size)}</strong></div>
          <div><small>VISIBILITY</small><strong>${repo.private ? "Private" : "Public"}</strong></div>
          <div><small>UPDATED</small><strong>${escapeHTML(timeAgo(repo.updatedAt))}</strong></div>
          <div><small>STORAGE</small><strong>Local sample catalog</strong></div>
        </div>
        <div class="dialog-note">${icon("shield")}<span>นี่คือ sample metadata สำหรับเครื่องมือภายใน ไม่ใช่ Git repository จริง ไม่ได้ถูกนับใน Repository Vault และไม่ได้ซิงก์ไป Dropbox</span></div>
        <div class="detail-actions">
          <button class="button button-ghost" data-export-repo="${escapeHTML(repo.id)}">${icon("download")} Export metadata</button>
          <button class="button button-primary" data-sandbox-repo="${escapeHTML(repo.id)}">${icon("terminal")} Open in console</button>
        </div>
      </div>`;
    if (typeof detailDialog.showModal === "function") detailDialog.showModal();
    else detailDialog.setAttribute("open", "");
  }

  function downloadJSON(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let workbenchApplyRemote = null;

  function initWorkbenchTraining() {
    const missions = $$("#workbench .workbench-mission[data-training-mission]");
    if (!missions.length) return;

    const storageKey = "motorboy.studio.workbench.trainingProgress.v1";
    const savedSteps = new Set();
    let storageReadable = true;
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (parsed?.version === 1 && Array.isArray(parsed.completedSteps)) {
        parsed.completedSteps.slice(0, 24).forEach((id) => {
          if (typeof id === "string" && id.length <= 100) savedSteps.add(id);
        });
      }
    } catch {
      storageReadable = false;
    }

    const allSteps = [];
    missions.forEach((mission) => {
      const missionId = mission.dataset.trainingMission;
      const title = $(".workbench-mission-heading strong", mission)?.textContent.trim() || missionId;
      const rows = $$(".workbench-mission-body ol > li", mission);
      rows.forEach((row, index) => {
        const stepId = `${missionId}:${index + 1}`;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "workbench-step-checkbox";
        checkbox.dataset.workbenchStepId = stepId;
        checkbox.checked = savedSteps.has(stepId);
        checkbox.setAttribute("aria-label", `ทำขั้นตอนนี้แล้ว: ${title} · ${row.textContent.trim()}`);
        row.prepend(checkbox);
        const step = { id: stepId, mission, row, checkbox, title, text: row.textContent.trim() };
        allSteps.push(step);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) savedSteps.add(stepId);
          else savedSteps.delete(stepId);
          if (persist()) {
            storageStatus.textContent = "บันทึกความคืบหน้าในเบราว์เซอร์นี้แล้ว · ไม่มีข้อมูลถูกส่งออก";
          }
          updateProgress();
        });
      });
    });

    const validStepIds = new Set(allSteps.map((step) => step.id));
    savedSteps.forEach((id) => { if (!validStepIds.has(id)) savedSteps.delete(id); });

    const meter = $("#workbenchProgressMeter");
    const progressBar = $("#workbenchProgressBar");
    const progressLabel = $("#workbenchProgressLabel");
    const storageStatus = $("#workbenchProgressStorage");
    const continueButton = $("#workbenchContinue");
    const exportButton = $("#workbenchExportProgress");
    const resetButton = $("#workbenchResetProgress");
    if (meter) meter.hidden = false;
    [continueButton, exportButton, resetButton].forEach((button) => { if (button) button.hidden = false; });

    function persist() {
      try {
        const sortedSteps = [...savedSteps].sort();
        localStorage.setItem(storageKey, JSON.stringify({ version: 1, completedSteps: sortedSteps }));
        storageReadable = true;
        if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
          window.MotorBoyCloud.saveWorkbenchProgress(sortedSteps).catch(() => {});
        }
        window.MotorBoyOwnerSync?.schedulePush?.({ replaceWorkbench: true });
        return true;
      } catch {
        storageReadable = false;
        storageStatus.textContent = "บันทึกอัตโนมัติไม่ได้ในเบราว์เซอร์นี้ · ใช้ Export progress เพื่อเก็บไฟล์";
        return false;
      }
    }

    function updateProgress() {
      const completed = allSteps.filter((step) => step.checkbox.checked).length;
      let completedMissions = 0;
      missions.forEach((mission) => {
        const steps = allSteps.filter((step) => step.mission === mission);
        const done = steps.filter((step) => step.checkbox.checked).length;
        const status = $("[data-workbench-mission-progress]", mission);
        const finished = steps.length > 0 && done === steps.length;
        if (finished) completedMissions += 1;
        if (status) {
          status.hidden = false;
          status.textContent = `${done}/${steps.length} ขั้นตอน · ${finished ? "COMPLETE" : done ? "IN PROGRESS" : "NOT STARTED"}`;
        }
        mission.dataset.trainingStatus = finished ? "complete" : done ? "in-progress" : "not-started";
        steps.forEach((step) => step.row.classList.toggle("is-complete", step.checkbox.checked));
      });
      if (progressBar) {
        progressBar.max = Math.max(1, allSteps.length);
        progressBar.value = completed;
        progressBar.setAttribute("aria-valuetext", `${completed} จาก ${allSteps.length} ขั้นตอน`);
      }
      if (progressLabel) progressLabel.textContent = `${completed} / ${allSteps.length} ขั้นตอน · ${completedMissions} / ${missions.length} ภารกิจเสร็จ`;
      if (storageStatus) {
        storageStatus.textContent = !storageReadable
          ? "บันทึก localStorage ไม่ได้ในเบราว์เซอร์นี้ · ใช้ Export progress เพื่อเก็บไฟล์"
          : completed
            ? "บันทึกไว้ในเบราว์เซอร์นี้เท่านั้น · เป็น progress ที่ผู้ฝึกยืนยันเอง"
            : "ติ๊กหลังลงมือจริง · progress จะเก็บเฉพาะในเบราว์เซอร์นี้";
      }
      if (continueButton) continueButton.disabled = completed === allSteps.length;
    }

    continueButton?.addEventListener("click", () => {
      const next = allSteps.find((step) => !step.checkbox.checked);
      if (!next) return;
      next.mission.open = true;
      next.checkbox.focus();
      next.checkbox.scrollIntoView?.({ behavior: "smooth", block: "center" });
    });

    exportButton?.addEventListener("click", () => {
      const report = {
        format: "motorboy-studio-workbench-progress",
        version: 1,
        exportedAt: new Date().toISOString(),
        storage: "browser-local",
        selfReported: true,
        completedSteps: allSteps.filter((step) => step.checkbox.checked).map((step) => step.id),
        missions: missions.map((mission) => {
          const steps = allSteps.filter((step) => step.mission === mission);
          return {
            id: mission.dataset.trainingMission,
            title: $(".workbench-mission-heading strong", mission)?.textContent.trim() || mission.dataset.trainingMission,
            completedSteps: steps.filter((step) => step.checkbox.checked).length,
            totalSteps: steps.length,
            steps: steps.map((step) => ({ instruction: step.text, completed: step.checkbox.checked }))
          };
        })
      };
      downloadJSON(report, "motorboy-workbench-training-progress.json");
      storageStatus.textContent = "ส่งออกรายงาน JSON แล้ว · ตรวจเนื้อหาก่อนแชร์";
    });

    resetButton?.addEventListener("click", () => {
      savedSteps.clear();
      allSteps.forEach((step) => { step.checkbox.checked = false; });
      try {
        localStorage.removeItem(storageKey);
        storageReadable = true;
      } catch {
        storageReadable = false;
      }
      updateProgress();
      if (storageReadable) storageStatus.textContent = "ล้าง progress ในเบราว์เซอร์นี้แล้ว · เริ่มฝึกรอบใหม่ได้";
      window.MotorBoyOwnerSync?.schedulePush?.({ replaceWorkbench: true });
    });

    workbenchApplyRemote = (remoteSteps) => {
      if (!Array.isArray(remoteSteps)) return;
      let changed = false;
      remoteSteps.forEach((stepId) => {
        if (validStepIds.has(stepId) && !savedSteps.has(stepId)) {
          savedSteps.add(stepId);
          changed = true;
        }
      });
      if (!changed) return;
      allSteps.forEach((step) => {
        step.checkbox.checked = savedSteps.has(step.id);
      });
      try {
        localStorage.setItem(storageKey, JSON.stringify({ version: 1, completedSteps: [...savedSteps].sort() }));
        storageReadable = true;
      } catch { /* ignore */ }
      updateProgress();
    };

    updateProgress();
  }

  function setActiveCore(core, notify = true) {
    if (!CORES.includes(core)) return;
    state.core = core;
    try { localStorage.setItem(CORE_KEY, core); } catch { /* local preference only */ }
    ["#activeCore", "#systemCore", "#previewCore", "#terminalCore"].forEach((selector) => {
      $(selector).textContent = core;
    });
    if (notify) showToast(`เปลี่ยน Core เป็น ${core}`);
  }

  let localClockTimer = null;

  function updateLocalClock() {
    $("#localTime").textContent = new Date().toLocaleTimeString("th-TH", { hour12: false });
  }

  function startLocalClock() {
    if (localClockTimer !== null || document.hidden) return;
    updateLocalClock();
    localClockTimer = window.setInterval(updateLocalClock, 1000);
  }

  function stopLocalClock() {
    if (localClockTimer === null) return;
    window.clearInterval(localClockTimer);
    localClockTimer = null;
  }

  function updateNetwork() {
    const online = navigator.onLine;
    $("#networkPill").classList.toggle("offline", !online);
    $("#networkLabel").textContent = online ? "ONLINE / LOCAL-FIRST" : "OFFLINE / LOCAL MODE";
    $("#systemNetwork").textContent = online ? "Online / Local cache" : "Offline / LAN";
  }

  let knowledgeDB;

  function openKnowledgeDB() {
    if (knowledgeDB) return Promise.resolve(knowledgeDB);
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB is not available"));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(KNOWLEDGE_STORE)) {
          const store = database.createObjectStore(KNOWLEDGE_STORE, { keyPath: "id" });
          store.createIndex("type", "type", { unique: false });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
      };
      request.onsuccess = () => {
        knowledgeDB = request.result;
        knowledgeDB.onversionchange = () => knowledgeDB.close();
        resolve(knowledgeDB);
      };
      request.onerror = () => reject(request.error || new Error("Cannot open IndexedDB"));
    });
  }

  async function getKnowledgeRecords() {
    const database = await openKnowledgeDB();
    return new Promise((resolve, reject) => {
      const request = database.transaction(KNOWLEDGE_STORE, "readonly").objectStore(KNOWLEDGE_STORE).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error || new Error("Cannot read knowledge records"));
    });
  }

  async function putKnowledgeRecord(record) {
    const database = await openKnowledgeDB();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(KNOWLEDGE_STORE, "readwrite");
      transaction.objectStore(KNOWLEDGE_STORE).put(record);
      transaction.oncomplete = () => resolve(record);
      transaction.onerror = () => reject(transaction.error || new Error("Cannot save knowledge record"));
      transaction.onabort = () => reject(transaction.error || new Error("Save aborted"));
    });
  }

  async function putKnowledgeRecords(records) {
    const database = await openKnowledgeDB();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(KNOWLEDGE_STORE, "readwrite");
      const store = transaction.objectStore(KNOWLEDGE_STORE);
      records.forEach((record) => store.put(record));
      transaction.oncomplete = () => resolve(records);
      transaction.onerror = () => reject(transaction.error || new Error("Cannot import knowledge records"));
      transaction.onabort = () => reject(transaction.error || new Error("Import aborted"));
    });
  }

  async function removeKnowledgeRecord(id) {
    const database = await openKnowledgeDB();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(KNOWLEDGE_STORE, "readwrite");
      transaction.objectStore(KNOWLEDGE_STORE).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Cannot delete knowledge record"));
      transaction.onabort = () => reject(transaction.error || new Error("Delete aborted"));
    });
  }

  function filteredKnowledge() {
    const query = state.knowledgeQuery.trim().toLowerCase();
    return state.knowledge
      .filter((record) => state.knowledgeType === "all" || record.type === state.knowledgeType)
      .filter((record) => {
        if (!query) return true;
        const haystack = [record.title, record.content, record.sku, record.source, ...(record.tags || [])].join(" ").toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
  }

  function knowledgeCard(record) {
    const type = KNOWLEDGE_TYPES[record.type] || KNOWLEDGE_TYPES.memory;
    const tags = (record.tags || []).slice(0, 4).map((tag) => `<span>${escapeHTML(tag)}</span>`).join("");
    const price = record.price === null || record.price === undefined ? "" : `<strong>฿${escapeHTML(Number(record.price).toLocaleString("th-TH"))}</strong>`;
    const stock = record.stock === null || record.stock === undefined ? "" : `<span>สต็อก ${escapeHTML(record.stock)}</span>`;
    return `
      <article class="knowledge-card" data-knowledge-id="${escapeHTML(record.id)}" tabindex="0" role="button" aria-label="แก้ไข ${escapeHTML(record.title)}">
        <div class="knowledge-card-top">
          <span class="knowledge-type ${escapeHTML(record.type)}">${icon(type.icon)} ${escapeHTML(type.label)}</span>
          ${record.sku ? `<span class="knowledge-sku">${escapeHTML(record.sku)}</span>` : ""}
        </div>
        <h3>${escapeHTML(record.title)}</h3>
        <p>${escapeHTML(record.content)}</p>
        <div class="knowledge-tags">${tags}</div>
        <div class="knowledge-card-footer">${price}${stock}<span class="updated">${escapeHTML(timeAgo(record.updatedAt))}</span></div>
      </article>`;
  }

  function renderKnowledge() {
    if (typeof document === "undefined" || !document.querySelector) return;
    const records = filteredKnowledge();
    const grid = $("#knowledgeGrid");
    grid.innerHTML = records.map(knowledgeCard).join("");
    grid.hidden = records.length === 0;
    $("#knowledgeEmpty").hidden = records.length !== 0;
    $("#knowledgeTotal").textContent = String(state.knowledge.length).padStart(2, "0");
    $("#knowledgeProducts").textContent = String(state.knowledge.filter((record) => record.type === "product").length).padStart(2, "0");
    $("#knowledgeServices").textContent = String(state.knowledge.filter((record) => record.type === "service").length).padStart(2, "0");
    $("#statKnowledge").textContent = String(state.knowledge.length).padStart(2, "0");
    $("#navKnowledgeCount").textContent = state.knowledge.length;
    const latest = state.knowledge.reduce((max, record) => Math.max(max, Number(record.updatedAt) || 0), 0);
    $("#knowledgeUpdated").textContent = latest ? timeAgo(latest) : "—";
    $("#knowledgeStatusText").textContent = knowledgeReady
      ? `${state.knowledge.length} รายการ · ค้นคืนในเครื่อง · ไม่ได้เชื่อมโมเดล AI`
      : "IndexedDB ไม่พร้อมใช้งาน";
    $("#knowledgeStorageStatus").textContent = knowledgeReady ? "LOCAL INDEXEDDB" : "STORAGE UNAVAILABLE";
    $("#knowledgeStorageStatus").parentElement.classList.toggle("unavailable", !knowledgeReady);
  }

  async function initKnowledge() {
    try {
      await openKnowledgeDB();
      let records = await getKnowledgeRecords();
      let seeded = false;
      try { seeded = localStorage.getItem(KNOWLEDGE_SEED_KEY) === "1"; } catch { /* optional seed marker */ }
      if (!seeded) {
        if (records.length === 0) await putKnowledgeRecords(seedKnowledge);
        try { localStorage.setItem(KNOWLEDGE_SEED_KEY, "1"); } catch { /* optional seed marker */ }
        records = await getKnowledgeRecords();
      }
      state.knowledge = records.sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
      knowledgeReady = true;
    } catch (error) {
      console.warn("Could not initialize Shop AI Database", error);
      state.knowledge = [];
      knowledgeReady = false;
    }
    knowledgeResolved = true;
    if (typeof document === "undefined" || !document.documentElement) return;
    renderKnowledge();
    updateRegistry();
  }

  function openKnowledgeDialog(id = "") {
    if (!knowledgeReady) {
      showToast("IndexedDB ไม่พร้อมใช้งานในเบราว์เซอร์นี้", true);
      return;
    }
    closeTerminal();
    const record = state.knowledge.find((item) => item.id === id);
    $("#knowledgeForm").reset();
    $("#knowledgeId").value = record?.id || "";
    $("#knowledgeDialogTitle").textContent = record ? "แก้ไขความรู้" : "เพิ่มความรู้เข้าร้าน";
    $("#knowledgeTitle").value = record?.title || "";
    $("#knowledgeRecordType").value = record?.type || "product";
    $("#knowledgeSku").value = record?.sku || "";
    $("#knowledgePrice").value = record?.price ?? "";
    $("#knowledgeStock").value = record?.stock ?? "";
    $("#knowledgeTags").value = (record?.tags || []).join(", ");
    $("#knowledgeContent").value = record?.content || "";
    $("#knowledgeSource").value = record?.source || "";
    $("#deleteKnowledge").hidden = !record;
    if (typeof knowledgeDialog.showModal === "function") knowledgeDialog.showModal();
    else knowledgeDialog.setAttribute("open", "");
    setTimeout(() => $("#knowledgeTitle").focus(), 60);
  }

  function knowledgeId() {
    return `kb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async function saveKnowledgeRecord(event) {
    event.preventDefault();
    if (!knowledgeReady) return;
    const id = $("#knowledgeId").value || knowledgeId();
    const existing = state.knowledge.find((item) => item.id === id);
    const priceValue = $("#knowledgePrice").value;
    const stockValue = $("#knowledgeStock").value;
    const record = {
      id,
      title: $("#knowledgeTitle").value.trim(),
      type: Object.hasOwn(KNOWLEDGE_TYPES, $("#knowledgeRecordType").value) ? $("#knowledgeRecordType").value : "memory",
      sku: $("#knowledgeSku").value.trim(),
      price: priceValue === "" ? null : Math.max(0, Number(priceValue)),
      stock: stockValue === "" ? null : Math.max(0, Math.floor(Number(stockValue))),
      tags: $("#knowledgeTags").value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
      content: $("#knowledgeContent").value.trim(),
      source: $("#knowledgeSource").value.trim(),
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now()
    };
    if (!record.title || !record.content || !Number.isFinite(record.price ?? 0) || !Number.isFinite(record.stock ?? 0)) {
      showToast("ข้อมูลไม่ครบหรือตัวเลขไม่ถูกต้อง", true);
      return;
    }
    try {
      await putKnowledgeRecord(record);
      state.knowledge = [record, ...state.knowledge.filter((item) => item.id !== id)];
      renderKnowledge();
      closeDialog("knowledgeDialog");
      showToast(existing ? "อัปเดตความรู้แล้ว" : "เพิ่มความรู้ใน Shop AI Database แล้ว");
      if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
        window.MotorBoyCloud.saveShopKnowledgeRecord(record).catch(() => {});
      }
      window.MotorBoyOwnerSync?.schedulePush?.();
    } catch (error) {
      showToast(`บันทึกไม่สำเร็จ: ${error.message}`, true);
    }
  }

  async function deleteKnowledgeRecord() {
    const id = $("#knowledgeId").value;
    const record = state.knowledge.find((item) => item.id === id);
    if (!record || !window.confirm(`ลบ “${record.title}” ออกจาก Shop AI Database?`)) return;
    try {
      await removeKnowledgeRecord(id);
      state.knowledge = state.knowledge.filter((item) => item.id !== id);
      renderKnowledge();
      closeDialog("knowledgeDialog");
      showToast("ลบความรู้แล้ว");
      if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
        window.MotorBoyCloud.removeDoc("shopKnowledge", id).catch(() => {});
      }
      window.MotorBoyOwnerSync?.schedulePush?.({ deletedKnowledgeIds: [id] });
    } catch (error) {
      showToast(`ลบไม่สำเร็จ: ${error.message}`, true);
    }
  }

  function exportKnowledge() {
    if (!knowledgeReady) { showToast("ฐานข้อมูลยังไม่พร้อม", true); return; }
    downloadJSON({
      schema: "motorboy.shop-ai.v1",
      exportedAt: new Date().toISOString(),
      records: state.knowledge
    }, `motorboy-shop-ai-${new Date().toISOString().slice(0, 10)}.json`);
    showToast("Export Shop AI Database แล้ว — เก็บไฟล์ให้ปลอดภัย");
  }

  function normalizeKnowledgeRecord(raw) {
    if (!raw || typeof raw !== "object") return null;
    const title = String(raw.title || "").trim().slice(0, 120);
    const content = String(raw.content || "").trim().slice(0, 4000);
    if (!title || !content) return null;
    const now = Date.now();
    const id = String(raw.id || "").trim().replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 80) || knowledgeId();
    return {
      id,
      title,
      content,
      type: Object.hasOwn(KNOWLEDGE_TYPES, raw.type) ? raw.type : "memory",
      sku: String(raw.sku || "").trim().slice(0, 48),
      price: raw.price === null || raw.price === "" || raw.price === undefined ? null : Math.max(0, Number(raw.price) || 0),
      stock: raw.stock === null || raw.stock === "" || raw.stock === undefined ? null : Math.max(0, Math.floor(Number(raw.stock) || 0)),
      tags: Array.isArray(raw.tags) ? raw.tags.map((tag) => String(tag).trim().slice(0, 40)).filter(Boolean).slice(0, 12) : [],
      source: String(raw.source || "").trim().slice(0, 160),
      createdAt: Number(raw.createdAt) || now,
      updatedAt: Number(raw.updatedAt) || now
    };
  }

  function readTextFile(file) {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Cannot read file"));
      reader.readAsText(file);
    });
  }

  async function importKnowledgeFile(file) {
    if (!file || !knowledgeReady) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast("ไฟล์ใหญ่เกิน 5 MB", true);
      return;
    }
    try {
      const parsed = JSON.parse(await readTextFile(file));
      const input = Array.isArray(parsed) ? parsed : parsed.records;
      if (!Array.isArray(input)) throw new Error("ไม่พบ records array");
      const records = input.slice(0, 1000).map(normalizeKnowledgeRecord).filter(Boolean);
      if (!records.length) throw new Error("ไม่มีข้อมูลที่นำเข้าได้");
      if (!window.confirm(`นำเข้า ${records.length} รายการ? ID ที่ซ้ำจะถูกอัปเดต`)) return;
      await putKnowledgeRecords(records);
      const merged = new Map(state.knowledge.map((record) => [record.id, record]));
      records.forEach((record) => merged.set(record.id, record));
      state.knowledge = Array.from(merged.values()).sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
      renderKnowledge();
      showToast(`นำเข้า ${records.length} รายการแล้ว`);
    } catch (error) {
      showToast(`Import ไม่สำเร็จ: ${error.message}`, true);
    } finally {
      $("#knowledgeImportFile").value = "";
    }
  }

  function searchKnowledge(query) {
    const needle = String(query || "").trim().toLowerCase();
    if (!needle) return [];
    return state.knowledge.filter((record) => {
      const haystack = [record.title, record.content, record.sku, record.source, ...(record.tags || [])].join(" ").toLowerCase();
      return haystack.includes(needle);
    }).sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
  }

  // Provider Adapter Foundation — supports local mock contract + real Gemini Server Proxy probe.
  const PROVIDER_ADAPTERS = Object.freeze({
    "mock-local": Object.freeze({
      id: "mock-local",
      name: "Local Mock Provider",
      mode: "SIMULATED",
      capabilities: Object.freeze(["CHAT", "STREAMING SIMULATION", "TOOL CALL SIMULATION"]),
      async healthCheck() {
        return { ok: true, status: "MOCK READY", detail: "Local adapter contract responded; no external request was made." };
      }
    }),
    "gemini-server": Object.freeze({
      id: "gemini-server",
      name: "Gemini Server Proxy (@google/genai)",
      mode: "LIVE SERVER PROXY",
      capabilities: Object.freeze(["TEXT + JSON", "5 AI DEV TOOLS", "TRANSCRIBE + TTS", "EVAL HARNESS"]),
      async healthCheck() {
        const resp = await window.fetch("/api/gemini/health", { headers: { Accept: "application/json" }, cache: "no-store" });
        const data = await resp.json();
        return {
          ok: Boolean(resp.ok && data.ok && data.configured),
          status: data.status || (resp.ok ? "READY" : "UNAVAILABLE"),
          detail: data.configured
            ? `เชื่อมต่อ Gemini Server Proxy แล้ว (${data.models?.text || "gemini-4-hydrogen"})`
            : "Server พร้อม แต่ยังไม่ได้ตั้งค่า GEMINI_API_KEY"
        };
      }
    })
  });
  let providerAdapterId = "mock-local";
  let providerTested = false;

  function renderProviderAdapter() {
    const adapter = PROVIDER_ADAPTERS[providerAdapterId];
    if (!adapter) return;
    $("#providerAdapterTitle").textContent = adapter.name;
    $("#providerAdapterState").textContent =
      providerAdapterId === "mock-local"
        ? (providerTested ? "MOCK HEALTHY" : "MOCK READY")
        : (providerTested ? "GEMINI HEALTHY" : "SERVER PROXY");
    $("#providerCapabilities").replaceChildren(...adapter.capabilities.map((capability) => {
      const tag = document.createElement("span");
      tag.textContent = capability;
      return tag;
    }));
  }

  async function runProviderHealthCheck(button) {
    const adapter = PROVIDER_ADAPTERS[providerAdapterId];
    if (!adapter || !button) return;
    const result = $("#providerHealthResult");
    button.disabled = true;
    button.textContent = "กำลังทดสอบ...";
    result.textContent = providerAdapterId === "mock-local" ? "กำลังตรวจ Mock Adapter ภายในเครื่อง" : "กำลังตรวจสอบ /api/gemini/health…";
    try {
      const health = await adapter.healthCheck();
      providerTested = health.ok;
      $("#providerAdapterState").textContent =
        providerAdapterId === "mock-local"
          ? (health.ok ? "MOCK HEALTHY" : health.status)
          : (health.ok ? "GEMINI HEALTHY" : health.status);
      result.textContent =
        providerAdapterId === "mock-local"
          ? (health.ok ? "ผ่าน · Mock Adapter ตอบกลับ · ไม่มีการเชื่อมต่อเครือข่าย" : "ไม่ผ่าน · Mock Adapter ไม่พร้อม")
          : (health.ok ? `ผ่าน · ${health.detail}` : `ยังไม่พร้อม · ${health.detail}`);
      result.dataset.result = health.ok ? "success" : "error";
    } catch (error) {
      providerTested = false;
      $("#providerAdapterState").textContent = providerAdapterId === "mock-local" ? "MOCK ERROR" : "ERROR";
      result.textContent = "ทดสอบไม่สำเร็จ · " + String(error.message || error);
      result.dataset.result = "error";
    } finally {
      button.disabled = false;
      button.textContent = providerAdapterId === "mock-local" ? "ทดสอบ Mock Adapter" : "ตรวจสอบ Gemini Proxy";
    }
  }

  // Tool Registry — local metadata filtering and detail selection only.
  let registryFilter = "all";
  let registryQuery = "";
  let selectedRegistryTool = "dtc";

  function renderRegistryDetail(id) {
    const tool = REGISTRY_TOOLS[id];
    if (!tool) return;
    $("#registryToolId").textContent = tool.code;
    $("#registryDetailTitle").textContent = tool.name;
    $("#registryDetailDescription").textContent = tool.description;
    $("#registryDetailModule").textContent = tool.module;
    $("#registryDetailRuntime").textContent = tool.runtime;
    $("#registryDetailExecution").textContent = tool.execution;
    $("#registryDetailPermissions").textContent = tool.permissions;
    $("#registryPrimaryProvider").textContent = tool.provider;
    $("#registryFallbackProvider").textContent = tool.fallback;
    $("#registryInputSchema").textContent = JSON.stringify(tool.input, null, 2);
    $("#registryOutputSchema").textContent = JSON.stringify(tool.output, null, 2);
    const status = $("#registryDetailStatus");
    const runnable = canRunRegistryTool(id);
    const hardwareApi = HARDWARE_TOOL_API[id];
    status.textContent = tool.runtime === "NOT CONFIGURED" ? "PLANNED" : runnable ? "AVAILABLE" : "UNAVAILABLE";
    status.classList.toggle("available", runnable);
    status.classList.toggle("planned", !runnable);
    const runButton = $("#registryRunTool");
    runButton.disabled = !runnable;
    runButton.dataset.registryRun = runnable ? id : "";
    runButton.textContent = runnable
      ? id === "javascript" || id === "typescript" ? "Execute code"
        : id === "python" ? "Open Python sandbox"
          : id === "knowledge" ? "Retrieve knowledge"
            : hardwareApi ? "Select device / connect" : "เปิดเครื่องมือ"
      : hardwareApi ? "BROWSER API UNAVAILABLE" : id === "python" ? "WEB WORKER UNAVAILABLE" : "RUNTIME UNAVAILABLE";
    $("#registryRunStatus").textContent = runnable
      ? id === "javascript" || id === "typescript"
        ? "Calls the allowlisted serverless isolate; no arbitrary host command is exposed"
        : id === "python"
          ? "Local Pyodide worker; standard library only, no code network access or host filesystem; downloads require a separate click"
          : hardwareApi
            ? "Requires a user gesture and explicit device chooser; access is read-only"
            : "Callable through the verified browser/local runtime"
      : hardwareApi
        ? `Fail-closed: ${hardwareApi} is not available in this browser or context`
        : id === "python"
          ? "Fail-closed: Web Worker is unavailable in this browser"
          : "Fail-closed: this entry remains metadata-only until its runtime is implemented";
  }

  function updateRegistry() {
    const cards = $$(".registry-tool[data-registry-tool]");
    const query = registryQuery.trim().toLocaleLowerCase();
    const visible = cards.filter((card) => {
      const categoryMatch = registryFilter === "all" || card.dataset.registryCategory === registryFilter;
      const haystack = (card.dataset.registrySearch || card.textContent).toLocaleLowerCase();
      const show = categoryMatch && (!query || haystack.includes(query));
      card.hidden = !show;
      return show;
    });
    const selected = visible.find((card) => card.dataset.registryTool === selectedRegistryTool) || visible[0];
    cards.forEach((card) => {
      const active = Boolean(selected && card === selected);
      card.classList.toggle("selected", active);
      card.setAttribute("aria-pressed", String(active));
      const id = card.dataset.registryTool;
      if (HARDWARE_TOOL_API[id] || id === "python") {
        const available = canRunRegistryTool(id);
        const badge = card.querySelector(".registry-status");
        card.classList.toggle("planned", !available);
        if (badge) {
          badge.textContent = available ? "AVAILABLE" : "UNAVAILABLE";
          badge.classList.toggle("available", available);
          badge.classList.toggle("planned", !available);
        }
      }
    });
    $("#registryVisibleCount").textContent = String(visible.length).padStart(2, "0");
    $("#registryEntryCount").textContent = String(visible.length).padStart(2, "0");
    $("#registryAvailableCount").textContent = String(cards.filter((card) => canRunRegistryTool(card.dataset.registryTool)).length).padStart(2, "0");
    $("#registryUnavailableCount").textContent = String(cards.filter((card) => !canRunRegistryTool(card.dataset.registryTool)).length).padStart(2, "0");
    $("#registryEmpty").hidden = visible.length !== 0;
    $("#registryDetail").hidden = visible.length === 0;
    if (selected) {
      selectedRegistryTool = selected.dataset.registryTool;
      renderRegistryDetail(selectedRegistryTool);
    }
    $$("[data-registry-filter]").forEach((button) => {
      const active = button.dataset.registryFilter === registryFilter;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function selectRegistryTool(card) {
    if (!card || card.hidden) return;
    selectedRegistryTool = card.dataset.registryTool;
    updateRegistry();
  }

  function serialToolTemplate(id) {
    return `
      <div class="tool-form-row">
        <label class="form-field"><span>Baud rate</span><select id="serialBaud">
          <option value="9600">9600</option>
          <option value="19200">19200</option>
          <option value="38400">38400</option>
          <option value="57600">57600</option>
          <option value="115200">115200</option>
        </select></label>
        <button class="button button-primary" type="button" data-serial-start="${id}">Select port &amp; read</button>
        <button class="button button-ghost" type="button" data-serial-stop disabled>Stop</button>
      </div>
      <p class="tool-status" id="serialStatus" aria-live="polite">Read-only Web Serial · 8 data bits · no parity · 1 stop bit</p>
      <label class="form-field tool-stack"><span>Received data</span><textarea id="serialOutput" readonly rows="10" spellcheck="false" placeholder="ข้อมูลที่อ่านได้จะแสดงที่นี่"></textarea></label>
      <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="serialOutput">${icon("command")} Copy received data</button></div>`;
  }

  function toolHeader(id) {
    const tool = TOOLS[id] || REGISTRY_TOOLS[id];
    if (!tool) return "";
    const eyebrow = tool.eyebrow || tool.module || "TOOL REGISTRY";
    return `
      <div class="dialog-head">
        <div><p class="section-index">SANDBOX / ${escapeHTML(eyebrow)}</p><h2>${escapeHTML(tool.name)}</h2></div>
        <button class="icon-button" type="button" data-close-dialog="toolDialog" aria-label="ปิด">${icon("x")}</button>
      </div>
      <p class="tool-subtitle">${escapeHTML(tool.description)}</p>`;
  }

  function openTool(id) {
    if (!TOOLS[id] && !canRunRegistryTool(id)) return;
    closeTerminal();
    const templates = {
      dtc: `
        <form id="dtcForm">
          <div class="tool-form-row">
            <label class="form-field"><span>DTC code</span><input id="dtcInput" value="P0300" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น P0300"></label>
            <button class="button button-primary" type="submit">${icon("search")} Lookup</button>
          </div>
        </form>
        <div class="tool-result" id="dtcResult" aria-live="polite">พร้อมค้นหา — รองรับรูปแบบ P/C/B/U ตามด้วยตัวเลขหรือ A–F</div>`,
      vin: `
        <form id="vinForm">
          <div class="tool-form-row">
            <label class="form-field"><span>Vehicle Identification Number</span><input id="vinInput" value="1HGCM82633A004352" maxlength="17" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
            <button class="button button-primary" type="submit">${icon("search")} Inspect</button>
          </div>
        </form>
        <div class="tool-result" id="vinResult" aria-live="polite">VIN ต้องมี 17 ตัวอักษร และไม่มี I, O หรือ Q</div>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-vin-example>ใช้ VIN ตัวอย่าง</button></div>`,
      json: `
        <label class="form-field tool-stack"><span>JSON input</span><textarea id="jsonInput" spellcheck="false">{"shop":"MotorBoy Studio","job":1042,"status":"diagnosing","items":["DTC scan","battery test"]}</textarea></label>
        <div class="tool-actions">
          <button class="button button-small button-primary" type="button" data-json-action="format">Format</button>
          <button class="button button-small button-ghost" type="button" data-json-action="minify">Minify</button>
          <button class="button button-small button-ghost" type="button" data-json-action="validate">Validate</button>
        </div>
        <p class="tool-status" id="jsonStatus" aria-live="polite">พร้อมตรวจ JSON</p>
        <label class="form-field tool-stack"><span>Output</span><textarea id="jsonOutput" readonly spellcheck="false" placeholder="ผลลัพธ์จะแสดงที่นี่"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="jsonOutput">${icon("command")} Copy output</button></div>`,
      base64: `
        <label class="form-field tool-stack"><span>Input</span><textarea id="encoderInput" spellcheck="false">MotorBoy Studio — งานซ่อม 1042</textarea></label>
        <div class="tool-actions">
          <button class="button button-small button-primary" type="button" data-encoder-action="base64-encode">Base64 encode</button>
          <button class="button button-small button-ghost" type="button" data-encoder-action="base64-decode">Base64 decode</button>
          <button class="button button-small button-ghost" type="button" data-encoder-action="url-encode">URL encode</button>
          <button class="button button-small button-ghost" type="button" data-encoder-action="url-decode">URL decode</button>
        </div>
        <p class="tool-status" id="encoderStatus" aria-live="polite">รองรับ UTF-8 และภาษาไทย</p>
        <label class="form-field tool-stack"><span>Output</span><textarea id="encoderOutput" readonly spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="encoderOutput">${icon("command")} Copy output</button></div>`,
      usb: `
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-hardware-usb>Select USB device</button></div>
        <p class="tool-status" id="usbStatus" aria-live="polite">WebUSB descriptor read · no interface claim · no control transfer</p>
        <label class="form-field tool-stack"><span>Descriptor</span><textarea id="usbOutput" readonly rows="12" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="usbOutput">${icon("command")} Copy descriptor</button></div>`,
      bluetooth: `
        <div class="tool-form-row">
          <label class="form-field"><span>Name prefix (optional)</span><input id="bluetoothNamePrefix" maxlength="60" autocomplete="off" placeholder="เว้นว่างเพื่อเปิด device chooser ทั้งหมด"></label>
          <button class="button button-primary" type="button" data-hardware-bluetooth>Select BLE device</button>
        </div>
        <p class="tool-status" id="bluetoothStatus" aria-live="polite">Web Bluetooth · standard GATT metadata reads · disconnects when finished</p>
        <label class="form-field tool-stack"><span>Device metadata</span><textarea id="bluetoothOutput" readonly rows="12" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="bluetoothOutput">${icon("command")} Copy metadata</button></div>`,
      "serial-port": serialToolTemplate("serial-port"),
      ttl: serialToolTemplate("ttl"),
      ftdi: serialToolTemplate("ftdi"),
      ch340: serialToolTemplate("ch340"),
      javascript: `
        <label class="form-field tool-stack"><span>JavaScript source</span><textarea id="javascriptSource" rows="9" spellcheck="false">const jobs = [1200, 2450, 890];
const total = jobs.reduce((sum, value) => sum + value, 0);
console.log("jobs:", jobs.length);
total;</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-code-run="javascript">Run in QuickJS</button></div>
        <p class="tool-status" id="javascriptStatus" aria-live="polite">Serverless QuickJS isolate · 500 ms · 16 MB · no host access</p>
        <label class="form-field tool-stack"><span>Result</span><textarea id="javascriptOutput" readonly rows="8" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="javascriptOutput">${icon("command")} Copy result</button></div>`,
      typescript: `
        <label class="form-field tool-stack"><span>TypeScript source</span><textarea id="typescriptSource" rows="9" spellcheck="false">type Job = { id: number; amount: number };
const jobs: Job[] = [
  { id: 1042, amount: 1200 },
  { id: 1043, amount: 2450 }
];
const total: number = jobs.reduce((sum, job) => sum + job.amount, 0);
console.log("jobs:", jobs.length);
total;</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-code-run="typescript">Transpile &amp; run</button></div>
        <p class="tool-status" id="typescriptStatus" aria-live="polite">Sucrase strips types · no type-check · QuickJS isolate · 500 ms · 16 MB</p>
        <label class="form-field tool-stack"><span>Result</span><textarea id="typescriptOutput" readonly rows="8" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="typescriptOutput">${icon("command")} Copy result</button></div>`,
      knowledge: `
        <form id="knowledgeSearchForm">
          <div class="tool-form-row">
            <label class="form-field"><span>Shop AI Database query</span><input id="knowledgeToolQuery" value="แบตเตอรี่" autocomplete="off" placeholder="ค้นหาสินค้า บริการ นโยบาย หรือความจำร้าน"></label>
            <button class="button button-primary" type="submit">${icon("search")} Retrieve</button>
          </div>
        </form>
        <p class="tool-status" id="knowledgeToolStatus" aria-live="polite">ค้น keyword ใน IndexedDB ภายในเครื่องเท่านั้น</p>
        <pre class="tool-result" id="knowledgeToolOutput" aria-live="polite">พร้อมค้นคืนจาก Shop AI Database</pre>`,
      hash: `
        <label class="form-field tool-stack"><span>ข้อความ</span><textarea id="hashInput" spellcheck="false" placeholder="พิมพ์ข้อความเพื่อคำนวณ SHA-256">MotorBoy Studio</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-hash-text>คำนวณข้อความ</button></div>
        <label class="tool-file"><input id="hashFile" type="file"><small>ไฟล์สูงสุด 25 MB · อ่านและ hash ในเครื่องเท่านั้น</small></label>
        <p class="tool-status" id="hashStatus" aria-live="polite">กำลังคำนวณ…</p>
        <label class="form-field tool-stack"><span>SHA-256</span><textarea id="hashOutput" readonly rows="3" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="hashOutput">${icon("command")} Copy checksum</button></div>`,
      catalog: `
        <div class="tool-actions">
          <button class="button button-small button-primary" type="button" data-catalog-action="run">${icon("check")} Run health check</button>
          <button class="button button-small button-ghost" type="button" data-catalog-action="export">${icon("download")} Export catalog</button>
        </div>
        <div class="tool-health-grid" id="catalogHealth" aria-live="polite"></div>
        <div class="tool-result" id="catalogResult">กำลังตรวจ catalog…</div>`,
      "ai-code": `
        <label class="form-field tool-stack"><span>โค้ดหรือคำถามด้านพัฒนาโปรแกรม</span><textarea id="geminiDevPrompt" rows="7" spellcheck="false" placeholder="วางโค้ดที่อยากให้รีวิว รีแฟกเตอร์ หรืออธิบาย...">function calcMargin(cost, sell) { return ((sell - cost) / sell) * 100; }</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-gemini-dev-run="ai-code">${icon("spark")} วิเคราะห์ด้วย Gemini</button></div>
        <p class="tool-status" id="geminiDevStatus" aria-live="polite">Gemini Server Proxy (gemini-4-hydrogen) · ไม่มี API Key ในเบราว์เซอร์</p>
        <label class="form-field tool-stack"><span>ผลลัพธ์จาก AI Code Assistant</span><textarea id="geminiDevOutput" readonly rows="10" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="geminiDevOutput">${icon("command")} Copy output</button></div>`,
      "api-designer": `
        <label class="form-field tool-stack"><span>ระบุระบบหรือ Endpoint ที่ต้องการออกแบบ</span><textarea id="geminiDevPrompt" rows="6" spellcheck="false" placeholder="เช่น REST API สำหรับใบงานซ่อมรถ (สร้าง ดู อัปเดตสถานะ)">ออกแบบ REST API สำหรับระบบนัดคิวซ่อมรถ MotorBoy Studio พร้อมสถานะงานและ validation</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-gemini-dev-run="api-designer">${icon("spark")} ออกแบบ API Contract</button></div>
        <p class="tool-status" id="geminiDevStatus" aria-live="polite">Gemini Server Proxy · สร้าง OpenAPI + Security Checklist</p>
        <label class="form-field tool-stack"><span>API Specification</span><textarea id="geminiDevOutput" readonly rows="10" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="geminiDevOutput">${icon("command")} Copy spec</button></div>`,
      "security-audit": `
        <label class="form-field tool-stack"><span>อธิบายฟีเจอร์หรือสถาปัตยกรรมที่ต้องการตรวจเชิงป้องกัน</span><textarea id="geminiDevPrompt" rows="6" spellcheck="false" placeholder="เช่น Endpoint อัปโหลดรูปและซิงก์ Firestore">ตรวจความเสี่ยงเชิงป้องกันสำหรับ Express API ที่รับ URL ภายนอกและเก็บข้อมูลร้านใน Firestore</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-gemini-dev-run="security-audit">${icon("shield")} สร้าง Defensive Checklist</button></div>
        <p class="tool-status" id="geminiDevStatus" aria-live="polite">Defensive Security Only · ไม่สแกนหรือทดสอบระบบภายนอก</p>
        <label class="form-field tool-stack"><span>Defensive Audit Plan</span><textarea id="geminiDevOutput" readonly rows="10" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="geminiDevOutput">${icon("command")} Copy checklist</button></div>`,
      schema: `
        <label class="form-field tool-stack"><span>ระบุ Entities หรือตัวอย่าง JSON</span><textarea id="geminiDevPrompt" rows="6" spellcheck="false" placeholder="เช่น อะไหล่ ซัพพลายเออร์ ใบงานซ่อม ประวัติลูกค้า">ออกแบบ Firestore schema + indexes สำหรับระบบใบงานซ่อมรถ อะไหล่ และประวัติการรับประกันของร้าน</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-gemini-dev-run="schema">${icon("database")} วิเคราะห์ Schema</button></div>
        <p class="tool-status" id="geminiDevStatus" aria-live="polite">Gemini Schema Explorer · ออกแบบ Entity, Index และ Rules</p>
        <label class="form-field tool-stack"><span>Schema Blueprint</span><textarea id="geminiDevOutput" readonly rows="10" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="geminiDevOutput">${icon("command")} Copy schema</button></div>`,
      agent: `
        <label class="form-field tool-stack"><span>เป้าหมาย Workflow ที่ต้องการวางแผน</span><textarea id="geminiDevPrompt" rows="6" spellcheck="false" placeholder="เช่น รับคำถามลูกค้า -> ค้นสต็อก -> เสนอราคาให้ช่างยืนยัน">วางแผน Agent workflow สำหรับรับอาการรถจากลูกค้า ค้นหาอะไหล่ในคลัง และส่งใบประเมินราคาให้ช่างกดอนุมัติ</textarea></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-gemini-dev-run="agent">${icon("layers")} วางแผน Workflow</button></div>
        <p class="tool-status" id="geminiDevStatus" aria-live="polite">Planning Mode + Approval Gates · ไม่สั่งรันอัตโนมัติ</p>
        <label class="form-field tool-stack"><span>Orchestration Plan</span><textarea id="geminiDevOutput" readonly rows="10" spellcheck="false"></textarea></label>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="geminiDevOutput">${icon("command")} Copy plan</button></div>`,
      python: `
        <label class="form-field tool-stack"><span>Python source (isolated WebAssembly Worker)</span><textarea id="pythonSource" rows="9" spellcheck="false">parts = [
    {"name": "Brake Pad", "cost": 145, "sell": 260},
    {"name": "Drive Belt", "cost": 410, "sell": 680},
]
total_profit = sum(p["sell"] - p["cost"] for p in parts)
print("Total unit profit (THB):", total_profit)
total_profit</textarea></label>
        <label class="form-field tool-stack"><span>Optional input files · select explicitly (read-only)</span><input id="pythonFiles" type="file" multiple accept=".txt,.csv,.tsv,.json,.md,.py,text/plain,text/csv,application/json"><small>Text only · up to 10 files · 1 MB each / 2 MB total · files are copied into a disposable virtual workspace, never read from host paths.</small></label>
        <label class="python-download-consent"><input id="pythonAllowDownloads" type="checkbox"><span>Allow changed virtual text files to be returned for manual download. This never writes to the selected originals or the project.</span></label>
        <div class="tool-actions"><button class="button button-small button-primary" type="button" data-python-run>${icon("code")} Run Python (WASM)</button><button class="button button-small button-ghost" type="button" data-python-download hidden>${icon("download")} Download generated files</button></div>
        <p class="tool-status" id="pythonStatus" aria-live="polite">Same-origin Pyodide Worker · 45s hard timeout · standard library only · network and host filesystem disabled</p>
        <label class="form-field tool-stack"><span>Python Output</span><textarea id="pythonOutput" readonly rows="8" spellcheck="false"></textarea></label>
        <p class="tool-status">Runtime files load from this site and are cached after a successful online load. Do not select passwords, tokens, private keys, or customer-identifying files.</p>
        <div class="tool-actions"><button class="button button-small button-ghost" type="button" data-copy-target="pythonOutput">${icon("command")} Copy output</button></div>`,
      git: gitToolTemplate("github", "Git"),
      gh: gitToolTemplate("github", "GitHub CLI (gh)"),
      gitlab: gitToolTemplate("gitlab", "GitLab"),
      "k-line": `
        <div class="tool-form-row">
          <label class="form-field"><span>ECU Maker Hint (optional)</span>
            <select id="klineMakerHint">
              <option value="auto">Auto-detect (แนะนำ)</option>
              <option value="keihin">Keihin (DTC READ beta)</option>
              <option value="shindengen">Shindengen</option>
            </select>
          </label>
          <button class="button button-primary" type="button" data-kline-action="connect-webserial">${icon("hard-drive")} ต่อสาย K-Line (WebSerial)</button>
        </div>
        <div class="tool-actions">
          <button class="button button-small button-ghost" type="button" data-kline-action="connect-bench">ทดสอบ Bench ECU (ข้อมูลจำลอง)</button>
          <button class="button button-small button-primary" type="button" data-kline-action="identify" id="klineIdentifyBtn" disabled>1. อ่าน ECU ID จริง (identify)</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="live-toggle" id="klineLiveBtn" disabled>2. อ่านค่าสด (live)</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="dtc" id="klineDtcBtn" disabled>3. อ่าน DTC (beta)</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="disconnect" id="klineDisconnectBtn" disabled>ตัดการเชื่อมต่อ</button>
        </div>
        <div class="kline-safety-panel" role="note" aria-label="K-Line capability and safety limits">
          <strong>ขอบเขตความปลอดภัย</strong>
          <span>อ่าน ECU ID / ค่าสด / DTC แบบ read-only ได้ · ROM READ และ DTC CLEAR/ECU RESET ยังปิดไว้: การลบโค้ดหรือรีเซ็ตไม่ปลดล็อก ROM READ; protocol ยังไม่ยืนยันกับ ECU จริงและไม่มี exact-match profile ที่ระบุช่วงอ่าน ROM ที่ยืนยันแล้ว</span>
          <span>Bench เป็นข้อมูลสังเคราะห์สำหรับทดสอบเท่านั้น ห้ามใช้หรือบันทึกแทนผลจากรถจริง · ไม่มี WRITE / FLASH / ROM WRITE</span>
        </div>
        <div class="kline-safety-panel" role="note" aria-label="Unverified Honda profile candidate index">
          <strong>Honda source candidates — ดูได้อย่างเดียว</strong>
          <span>นำเข้าเฉพาะ metadata จาก index ของ sirisakboy/file; ทั้งหมดเป็น draft/unverified ไม่ใช่ native profile, ไม่ auto-match กับ ECU ID และไม่กำหนด ROM range</span>
          <label class="form-field tool-stack"><span>Candidate ROM ID (ไม่ใช่ ECU ID)</span>
            <select id="klineProfileCandidate"><option value="">กำลังโหลด candidate index…</option></select>
          </label>
          <span id="klineCandidateSource" aria-live="polite">ยังไม่โหลด source index</span>
          <a id="klineCandidateSourceLink" href="https://github.com/sirisakboy/file/blob/651b64ec71415ffcabf10bb5663a33b2870ab339/MOTORBOY-STUDIO-PROFILE-INDEX.csv" target="_blank" rel="noopener noreferrer">เปิด source index (commit pinned)</a>
          <span id="klineCandidateDetails" class="kline-candidate-details">เลือก candidate เพื่อดู inventory metadata เท่านั้น</span>
        </div>
        <div class="tool-actions kline-disabled-actions" aria-label="Unsupported K-Line operations">
          <button class="button button-small button-ghost" type="button" data-kline-action="read-rom" disabled aria-disabled="true" title="ปิดไว้: ยังไม่มี hardware-verified protocol และ exact-ECU profile พร้อมช่วงอ่านที่ยืนยัน">ROM READ / สร้าง .bin — ปิดไว้</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="dtc-clear" disabled aria-disabled="true" title="ปิดไว้จนกว่าจะยืนยันโปรโตคอล DTC CLEAR ได้">DTC CLEAR — ปิดไว้</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="save-bin-server" id="klineSaveBinBtn" disabled aria-disabled="true" title="ไม่มีไฟล์ .bin จากการอ่าน ROM จริง">บันทึก .bin ขึ้น Server — ปิดไว้</button>
        </div>
        <p class="tool-status" id="klineStatus" aria-live="polite">พร้อมเชื่อมต่อ @smongrot/sdk v0.1.3 (10400 baud 8N1 · read-only · ROM READ / DTC CLEAR ปิดไว้)</p>
        <div class="kline-telemetry-grid" aria-label="Honda ECU Live Telemetry">
          <div class="kline-metric"><small>ECM-ID</small><strong id="klineValEcm">—</strong></div>
          <div class="kline-metric"><small>RPM</small><strong id="klineValRpm">—</strong></div>
          <div class="kline-metric"><small>COOLANT (ECT)</small><strong id="klineValTemp">—</strong></div>
          <div class="kline-metric"><small>BATTERY (V)</small><strong id="klineValBatt">—</strong></div>
          <div class="kline-metric"><small>O2 / TPS</small><strong id="klineValO2">—</strong></div>
          <div class="kline-metric"><small>ENGINE</small><strong id="klineValEngine">—</strong></div>
        </div>
        <label class="form-field tool-stack"><span>K-Line Diagnostic Output (real ECU data or explicitly labelled Bench JSON)</span><textarea id="klineOutput" readonly rows="10" spellcheck="false"></textarea></label>
        <div class="tool-actions">
          <button class="button button-small button-ghost" type="button" data-copy-target="klineOutput">${icon("command")} Copy JSON</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="export-profile" id="klineExportJsonBtn" disabled>Export Diagnostic JSON (ตั้งชื่อตาม ECU ID)</button>
          <button class="button button-small button-ghost" type="button" data-kline-action="save-server-profile" id="klineSaveServerBtn" disabled aria-disabled="true" title="ยังไม่มี private ECU Scan Storage แยก; ห้ามบันทึกลง Shop Knowledge">Cloud ECU Scan Save — ปิดไว้</button>
        </div>`
    };
    const notes = {
      dtc: "พจนานุกรมนี้เป็นข้อมูลเริ่มต้น ไม่ใช่ฐานข้อมูล OEM ครบถ้วน ต้องอ่านรหัสจริงจากรถและตรวจตาม service manual",
      vin: "ผลนี้เป็น structural decode เท่านั้น ไม่ยืนยันเจ้าของ ประวัติอุบัติเหตุ หรือข้อมูลทะเบียน และไม่ส่ง VIN ออกนอกเครื่อง",
      json: "เครื่องมือไม่ใช้ eval และไม่ส่ง JSON ไปยังเซิร์ฟเวอร์ เหมาะกับข้อมูลที่ไม่ควรเปิดเผย",
      base64: "Encoding ไม่ใช่การเข้ารหัสลับ อย่าใช้ Base64 เพื่อป้องกันข้อมูลลับ",
      usb: "ต้องใช้เบราว์เซอร์ที่รองรับ WebUSB และ HTTPS/localhost ผู้ใช้ต้องเลือกอุปกรณ์ทุกครั้ง เครื่องมืออ่าน descriptor เท่านั้นและไม่ claim interface, control transfer หรือเขียนข้อมูล",
      bluetooth: "ต้องใช้ Web Bluetooth และอุปกรณ์ BLE ที่เปิดให้เชื่อมต่อ อ่านเฉพาะ GATT metadata มาตรฐานตามสิทธิ์ที่อุปกรณ์อนุญาต แล้วตัดการเชื่อมต่อเมื่อเสร็จ",
      "serial-port": "Web Serial ต้องเลือกพอร์ตและ baud rate ให้ตรงกับอุปกรณ์ ต้องมีไดรเวอร์ OS และอะแดปเตอร์ เครื่องมือนี้ไม่ส่งข้อมูลออกและไม่อนุญาตคำสั่งเขียน ECU/แฟลช",
      ttl: "ตรวจแรงดันและ pinout ของ USB-TTL ก่อนต่อวงจร เลือก baud rate ให้ตรง อ่านได้อย่างเดียวและไม่มีการ transmit",
      ftdi: "ตัวเลือกพอร์ตถูกกรองด้วย FTDI vendor ID 0x0403 แต่ยังต้องตรวจสอบอุปกรณ์จริงก่อนเชื่อมต่อ ไม่มีการเขียน firmware หรือส่งข้อมูลออก",
      ch340: "ตัวเลือกพอร์ตถูกกรองด้วย WCH vendor ID 0x1A86 สำหรับ CH340/CH341 ต้องติดตั้งไดรเวอร์ของระบบปฏิบัติการ และไม่มีการเขียน firmware หรือส่งข้อมูลออก",
      javascript: "โค้ดรันใน QuickJS WebAssembly isolate บน serverless function ไม่มี host, network, filesystem, timer หรือ process access และถูกจำกัดที่ 500 ms / 16 MB",
      typescript: "Sucrase ตัด type เท่านั้น ไม่ได้ type-check และไม่ resolve import โค้ดที่ได้รันใน QuickJS isolate เช่นเดียวกับ JavaScript",
      knowledge: "ค้นคืนแบบ keyword จากข้อมูล Shop AI Database ใน IndexedDB ของเบราว์เซอร์นี้ ไม่ใช่ vector search และไม่มีการส่งข้อมูลออก",
      hash: "SHA-256 ใช้ตรวจความเหมือนกันของข้อมูล ไม่ใช่การรับรองตัวตนผู้ส่ง และไม่ต้องใช้อินเทอร์เน็ต",
      catalog: "การตรวจนี้ไม่แก้ไขข้อมูล การ Export เป็นไฟล์ JSON ที่คุณเลือกบันทึกเอง",
      "ai-code": "เรียกผ่าน /api/gemini/dev-tool บนเซิร์ฟเวอร์ — อย่าใส่รหัสผ่านหรือความลับในโค้ดที่ส่งตรวจ",
      "api-designer": "สร้างข้อเสนอ API contract เพื่อนำไปตรวจทานก่อนใช้งานจริง",
      "security-audit": "สร้างเช็กลิสต์ป้องกันเท่านั้น ไม่มีการสแกนหรือทดสอบเจาะระบบจริง",
      schema: "ใช้เป็นแบบร่างโครงสร้างข้อมูลและตรวจร่วมกับ security rules ก่อนใช้งานจริง",
      agent: "วางแผนขั้นตอนและจุดยืนยันโดยมนุษย์ ไม่มีการรันคำสั่งภายนอกอัตโนมัติ",
      python: "รัน Python ภายในเบราว์เซอร์ด้วย Pyodide WebAssembly Worker แยกจากระบบปฏิบัติการและเซิร์ฟเวอร์ (ครั้งแรกอาจโหลด WASM สักครู่)",
      git: "เชื่อมต่อผ่าน OAuth 2.0 แบบ HttpOnly cookie เพื่อดูสาขาและคอมมิตแบบปลอดภัย",
      gh: "ใช้ GitHub OAuth 2.0 ผ่านเซิร์ฟเวอร์ — ไม่เก็บ Personal Access Token ในเบราว์เซอร์",
      gitlab: "ใช้ GitLab OAuth 2.0 ผ่านเซิร์ฟเวอร์ — อ่านข้อมูลโปรเจกต์และ Merge Requests แบบปลอดภัย",
      "k-line": "Read-only (@smongrot/sdk v0.1.3): ECU ID, live data และ DTC READ beta · ROM READ ปิดไว้จนกว่าจะยืนยัน protocol กับ ECU จริงและมี profile ระบุ ROM range ที่ยืนยันแล้ว · candidate index เป็น metadata unverified · DTC CLEAR, WRITE, FLASH และ ROM WRITE ปิดไว้"
    };
    $("#toolContent").innerHTML = `<div class="tool-wrap">${toolHeader(id)}${templates[id]}<div class="dialog-note">${icon("shield")}<span>${escapeHTML(notes[id])}</span></div></div>`;
    if (typeof toolDialog.showModal === "function") toolDialog.showModal();
    else toolDialog.setAttribute("open", "");
    if (id === "hash") runHashText();
    if (id === "catalog") runCatalogHealth();
    if (id === "git" || id === "gh" || id === "gitlab") loadGitDialogStatus(id === "gitlab" ? "gitlab" : "github");
    if (id === "k-line") {
      syncKLineDialogState();
      loadHondaProfileCandidates();
    }
    setTimeout(() => $(".tool-wrap input:not([type=file]), .tool-wrap textarea:not([readonly])", toolDialog)?.focus(), 60);
  }

  const SAFE_STUDIO_OPEN_TARGETS = Object.freeze({
    tools: { section: "tools" },
    tool_registry: { section: "tool-registry" },
    developer_lab: { section: "tool-registry" },
    study_library: { section: "study" },
    project_atlas: { section: "atlas" },
    creative_studio: { section: "creative-studio" },
    dtc: { tool: "dtc" },
    vin: { tool: "vin" },
    json: { tool: "json" },
    base64: { tool: "base64" },
    hash: { tool: "hash" },
    catalog: { tool: "catalog" },
    knowledge: { tool: "knowledge" },
    javascript: { tool: "javascript" },
    typescript: { tool: "typescript" },
    python: { tool: "python" },
    "ai-code": { tool: "ai-code" },
    "api-designer": { tool: "api-designer" },
    "security-audit": { tool: "security-audit" },
    schema: { tool: "schema" },
    agent: { tool: "agent" },
    "k-line": { tool: "k-line" }
  });

  function normalizedStudioTarget(target) {
    return typeof target === "string" ? target.trim().toLowerCase() : "";
  }

  function canOpenStudioTarget(target) {
    const route = SAFE_STUDIO_OPEN_TARGETS[normalizedStudioTarget(target)];
    if (!route) return false;
    if (route.section) return Boolean(document.getElementById(route.section));
    return Boolean(TOOLS[route.tool] || canRunRegistryTool(route.tool));
  }

  window.MotorBoyStudioActions = Object.freeze({
    canOpenTool: canOpenStudioTarget,
    openApprovedTool(target) {
      const route = SAFE_STUDIO_OPEN_TARGETS[normalizedStudioTarget(target)];
      if (!route || !canOpenStudioTarget(target)) return { ok: false, error: "studio_tool_not_allowlisted" };
      if (route.section) {
        closeTerminal();
        scrollToSection(route.section);
        return { ok: true, kind: "section", target: route.section };
      }
      openTool(route.tool);
      return { ok: true, kind: "tool", target: route.tool };
    }
  });

  let lastKLineReport = null;
  let klineCandidateIndex = new Map();

  function renderKLineCandidateDetails() {
    const select = $("#klineProfileCandidate", toolDialog);
    const details = $("#klineCandidateDetails", toolDialog);
    if (!select || !details) return;
    const candidate = klineCandidateIndex.get(select.value);
    if (!candidate) {
      details.textContent = "เลือก candidate เพื่อดู inventory metadata เท่านั้น; ไม่มีรายการใดใช้ auto-match หรือกำหนด ROM range";
      return;
    }

    const sizes = Array.isArray(candidate.inventoryBinSizesBytes) && candidate.inventoryBinSizesBytes.length
      ? candidate.inventoryBinSizesBytes.map((bytes) => `${bytes} bytes`).join(", ")
      : "not listed";
    const modelClaims = Array.isArray(candidate.sourceModelPartYearClaims) && candidate.sourceModelPartYearClaims.length
      ? candidate.sourceModelPartYearClaims.join("; ")
      : "ไม่มี model/year claim ใน index แถวนี้";
    details.textContent = [
      `Source key: ${candidate.profileKey} · status: ${candidate.profileStatus}`,
      `Candidate ROM ID: ${candidate.candidateRomId} (${candidate.romIdStatus}); ไม่ใช่ ECU ID และไม่ใช้จับคู่กล่อง`,
      `Source group: ${candidate.sourcePathGroup || "not listed"} · ยังไม่ยืนยัน model/year: ${modelClaims}`,
      `ไฟล์ BIN ใน inventory: ${candidate.inventoryBinFileCount}; ขนาดที่พบ: ${sizes} · เป็นสถิติไฟล์ต้นทางเท่านั้น ไม่ใช่ ROM read length`,
      `Unique SHA-256 count: ${candidate.uniqueSha256Count} · checksum ของ calibration ยังไม่ยืนยัน`,
      `MotorBoy native format: ${candidate.motorboyNativeFormatStatus} · XDF: ${candidate.xdfLinkStatus}`,
      `ROM read range: ไม่มี · auto-match: ปิด · ${candidate.verificationGaps}`
    ].join("\n");
  }

  function populateKLineProfileCandidateOptions(candidates) {
    const select = $("#klineProfileCandidate", toolDialog);
    if (!select) return new Map();
    const nextIndex = new Map();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "เลือก source candidate…";
    select.replaceChildren(placeholder);
    for (const candidate of candidates) {
      if (!candidate || typeof candidate.profileKey !== "string" || typeof candidate.candidateRomId !== "string"
        || candidate.romReadRange !== null || candidate.profileStatus !== "draft_candidate_unverified") continue;
      const option = document.createElement("option");
      option.value = candidate.profileKey;
      option.textContent = `${candidate.candidateRomId} · ${candidate.profileKey} · unverified`;
      select.append(option);
      nextIndex.set(candidate.profileKey, candidate);
    }
    return nextIndex;
  }

  async function loadHondaProfileCandidates() {
    const select = $("#klineProfileCandidate", toolDialog);
    const sourceStatus = $("#klineCandidateSource", toolDialog);
    if (!select || !sourceStatus) return;
    if (klineCandidateIndex.size) {
      klineCandidateIndex = populateKLineProfileCandidateOptions([...klineCandidateIndex.values()]);
      sourceStatus.textContent = `${klineCandidateIndex.size} candidate records · metadata-only · compatibility and ROM bounds unverified`;
      renderKLineCandidateDetails();
      return;
    }
    if (typeof window.fetch !== "function") {
      sourceStatus.textContent = "Source index unavailable in this environment; ROM READ remains disabled";
      return;
    }

    sourceStatus.textContent = "กำลังโหลด metadata จาก source index…";
    try {
      const response = await window.fetch("/api/kline/profile-candidates", {
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      const data = await response.json();
      if (!response.ok || data?.ok !== true || data.profileCompatibilityConfirmed !== false
        || data.romReadRangeInference !== false || data.binaryContentReturned !== false
        || !Array.isArray(data.candidates)) {
        throw new Error("candidate index response failed its safety checks");
      }

      klineCandidateIndex = populateKLineProfileCandidateOptions(data.candidates);
      sourceStatus.textContent = `${klineCandidateIndex.size} candidate records · metadata-only · no native profiles or verified ROM bounds · source: ${String(data.sourceRef || "unknown")}`;
      renderKLineCandidateDetails();
    } catch (error) {
      sourceStatus.textContent = `โหลด source candidate index ไม่สำเร็จ: ${error?.message || error} · ROM READ remains disabled`;
    }
  }

  function formatKLineField(reading, unit = "", digits = 0) {
    if (!reading || reading.status !== "ok" || reading.value === undefined || reading.value === null) return "—";
    const num = Number(reading.value);
    if (!Number.isFinite(num)) return "—";
    return `${digits > 0 ? num.toFixed(digits) : Math.round(num)}${unit}`;
  }

  function syncKLineDialogState() {
    const kline = window.MotorBoyKLine;
    const status = $("#klineStatus", toolDialog);
    const idBtn = $("#klineIdentifyBtn", toolDialog);
    const liveBtn = $("#klineLiveBtn", toolDialog);
    const dtcBtn = $("#klineDtcBtn", toolDialog);
    const discBtn = $("#klineDisconnectBtn", toolDialog);
    const exportJsonBtn = $("#klineExportJsonBtn", toolDialog);
    const saveServerBtn = $("#klineSaveServerBtn", toolDialog);
    const saveBinBtn = $("#klineSaveBinBtn", toolDialog);
    const romReadBtn = $('[data-kline-action="read-rom"]', toolDialog);
    const dtcClearBtn = $('[data-kline-action="dtc-clear"]', toolDialog);
    const wsBtn = $('[data-kline-action="connect-webserial"]', toolDialog);
    if (!status) return;
    if (!kline) {
      status.textContent = "กำลังโหลดโมดูล @smongrot/sdk…";
      return;
    }
    const st = kline.getState();
    if (wsBtn && !kline.isWebSerialAvailable()) {
      wsBtn.title = "ต้องใช้ Chrome/Edge บนเดสก์ท็อปที่รองรับ Web Serial";
    }
    [idBtn, liveBtn, dtcBtn, discBtn].forEach((b) => { if (b) b.disabled = !st.connected; });
    if (idBtn) idBtn.textContent = st.mode === "bench" ? "1. Bench ECU ID (simulation)" : "1. อ่าน ECU ID จริง (identify)";
    if (dtcBtn) dtcBtn.textContent = st.mode === "bench" ? "3. Bench DTC simulation" : "3. อ่าน DTC (beta)";
    if (liveBtn) liveBtn.textContent = st.liveRunning
      ? st.mode === "bench" ? "หยุด Bench simulation" : "หยุดอ่านค่าสด"
      : st.mode === "bench" ? "2. Bench live (simulation)" : "2. อ่านค่าสด (live)";

    const profile = kline.createDiagnosticProfile?.(lastKLineReport) || null;
    if (exportJsonBtn) exportJsonBtn.disabled = !profile;
    if (saveServerBtn) {
      saveServerBtn.disabled = true;
      saveServerBtn.setAttribute("aria-disabled", "true");
      saveServerBtn.title = "Cloud SAVE ปิดไว้จนกว่าจะมี private ECU Scan Storage แยกพร้อมสิทธิ์เฉพาะและ consent flow";
    }
    [saveBinBtn, romReadBtn, dtcClearBtn].forEach((b) => {
      if (b) {
        b.disabled = true;
        b.setAttribute("aria-disabled", "true");
      }
    });
    if (st.connected) {
      status.textContent = st.mode === "webserial"
        ? "CONNECTED · กล่องจริงผ่าน WebSerial (10400 8N1) · ROM READ / DTC CLEAR ปิดไว้ (รอ protocol และ exact-profile range ที่ยืนยันแล้ว)"
        : "CONNECTED · BENCH SIMULATION (ข้อมูลจำลอง ไม่ใช่ผลจากรถจริง)";
    }
  }

  async function runKLineAction(action, button) {
    const kline = window.MotorBoyKLine;
    const status = $("#klineStatus", toolDialog);
    const out = $("#klineOutput", toolDialog);
    const makerHintRaw = $("#klineMakerHint", toolDialog)?.value || "auto";
    const makerHint = makerHintRaw === "keihin" || makerHintRaw === "shindengen" ? makerHintRaw : undefined;
    if (!status || !out) return;
    if (!kline) {
      status.textContent = "ไม่พบ @smongrot/sdk browser client (ลองรีเฟรชหน้า)";
      return;
    }

    const disabledActions = new Set(["read-rom", "dtc-clear", "save-bin-server", "save-server-profile", "write", "ecu-write", "flash", "ecu-flash", "rom-write"]);
    if (disabledActions.has(action)) {
      const reason = action === "dtc-clear"
        ? "DTC CLEAR ปิดไว้: ยังไม่มีโปรโตคอลที่ยืนยันสำหรับ ECU/adapter นี้ และคำสั่งนี้เปลี่ยนสถานะ ECU"
        : action === "read-rom"
          ? "ROM READ ปิดไว้: source routine ยังไม่ยืนยันกับ ECU จริง และไม่มี exact-match profile ที่ยืนยัน ID/address/length; ไม่มี frame ถูกส่งและไม่มี .bin ถูกสร้าง"
          : action === "save-bin-server" || action === "save-server-profile"
            ? "Cloud SAVE ปิดไว้: ยังไม่มี private ECU Scan Storage แยกพร้อมสิทธิ์เฉพาะและ consent flow; ห้ามบันทึกข้อมูลรถใน Shop Knowledge"
            : "WRITE / FLASH / ROM WRITE ไม่รองรับและไม่มีทางส่งคำสั่งนี้ไปยัง ECU";
      status.textContent = reason;
      out.value = JSON.stringify({ ok: false, action, enabled: false, framesSent: 0, reason }, null, 2);
      return;
    }

    if (button) button.disabled = true;
    try {
      if (action === "export-profile") {
        const profile = kline.createDiagnosticProfile?.(lastKLineReport) || null;
        if (!profile) {
          throw new Error("ต้องอ่าน ECU ID จากกล่องจริงผ่าน WebSerial ก่อน; ห้ามใช้ Part Number หรือ Bench แทน ECU ID");
        }
        const ecuId = profile.metadata.ecuId;
        const compactReadAt = String(profile.metadata.readAt || "").replace(/\D/g, "").slice(0, 17);
        const fileName = `ECU-${ecuId}-${compactReadAt || Date.now()}.json`;
        profile.metadata.fileName = fileName;
        downloadJSON(profile, fileName);
        status.textContent = `Exported ${fileName} · local diagnostic JSON only; no ROM .bin was read or created`;
        out.value = JSON.stringify({ exported: true, storage: "local-download", fileName, ecuId, kind: profile.kind, rawBinCreated: false }, null, 2);
        return;
      }

      if (action === "connect-webserial") {
        status.textContent = "กำลังเปิดหน้าต่างเลือกพอร์ต USB K-Line (WebSerial 10400 8N1)…";
        await kline.connectWebSerial({ makerHint });
        const connectedAt = new Date().toISOString();
        lastKLineReport = { mode: "webserial", connectedAt, at: connectedAt };
        out.value = JSON.stringify({ connected: true, mode: "webserial", sdk: kline.sdkName, readOnly: true, romRead: false, dtcClear: false, ecuWrite: false, flash: false, romWrite: false }, null, 2);
        syncKLineDialogState();
        showToast("เชื่อมต่อสาย K-Line (WebSerial) สำเร็จ");
      } else if (action === "connect-bench") {
        status.textContent = "กำลังเชื่อมต่อ Bench ECU Self-Test (@smongrot/sdk)…";
        await kline.connectBench({ makerHint });
        const connectedAt = new Date().toISOString();
        lastKLineReport = { mode: "bench-self-test", connectedAt, at: connectedAt };
        out.value = JSON.stringify({ connected: true, mode: "bench-self-test", source: "bench-simulation-not-vehicle-data", sdk: kline.sdkName, note: "ข้อมูลสังเคราะห์สำหรับทดสอบเท่านั้น; ห้ามบันทึกเป็นโปรไฟล์รถจริง" }, null, 2);
        syncKLineDialogState();
      } else if (action === "identify") {
        status.textContent = "กำลังแสกนหากล่อง ECU (identify)…";
        const identity = await kline.identify();
        const identityReadAt = new Date().toISOString();
        const source = kline.getState().mode === "webserial" ? "real-ecu" : "bench-simulation";
        const ecmEl = $("#klineValEcm", toolDialog);
        if (ecmEl) ecmEl.textContent = identity?.ecmId ? (source === "real-ecu" ? identity.ecmId : `BENCH · ${identity.ecmId}`) : "—";
        lastKLineReport = { ...(lastKLineReport || {}), identity, identityReadAt, lastReadAt: identityReadAt };
        out.value = JSON.stringify({ step: "identify", mode: lastKLineReport.mode, source, identity }, null, 2);
        status.textContent = source === "real-ecu"
          ? identity?.ecmId
            ? `อ่าน ECU ID จากกล่องจริง: ${identity.ecmId}${identity.model?.model ? ` · ${identity.model.model}` : " (ไม่มีข้อมูลรุ่นที่ยืนยันได้)"}`
            : "ไม่สามารถอ่าน ECU ID จากกล่องจริงได้"
          : `BENCH SIMULATION · ID ${identity?.ecmId || "—"} เป็นข้อมูลทดสอบ ไม่ใช่ ECU ID ของรถจริง`;
        syncKLineDialogState();
      } else if (action === "live-toggle") {
        if (kline.getState().liveRunning) {
          kline.stopLive();
          status.textContent = "หยุดการอ่านค่าสดแล้ว";
          syncKLineDialogState();
          return;
        }
        status.textContent = "กำลังอ่านค่าสดจากกล่อง ECU (live stream)…";
        syncKLineDialogState();
        await kline.startLive(
          (frame, count) => {
            const f = frame?.fields || {};
            const rpmText = formatKLineField(f.rpm, " rpm", 0);
            const tempText = formatKLineField(f.ect ?? f.ect_c ?? f.eot_c ?? f.coolant_c ?? f.temp_c, "°C", 1);
            const battText = formatKLineField(f.batt ?? f.battery_v ?? f.batt_v ?? f.vbatt, " V", 1);
            const o2Val = formatKLineField(f.o2r ?? f.o2_v ?? f.o2, " V", 2);
            const tpsVal = formatKLineField(f.tps ?? f.tps_pct ?? f.tps_deg, "%", 1);
            const o2Tps = o2Val !== "—" ? o2Val : tpsVal;
            if ($("#klineValRpm", toolDialog)) $("#klineValRpm", toolDialog).textContent = rpmText;
            if ($("#klineValTemp", toolDialog)) $("#klineValTemp", toolDialog).textContent = tempText;
            if ($("#klineValBatt", toolDialog)) $("#klineValBatt", toolDialog).textContent = battText;
            if ($("#klineValO2", toolDialog)) $("#klineValO2", toolDialog).textContent = o2Tps;
            if ($("#klineValEngine", toolDialog)) $("#klineValEngine", toolDialog).textContent = String(frame?.engine || "unknown").toUpperCase();
            const liveReadAt = Number.isFinite(Number(frame?.at)) ? new Date(Number(frame.at)).toISOString() : new Date().toISOString();
            lastKLineReport = {
              ...(lastKLineReport || {}),
              liveSummary: { rpm: rpmText, temp: tempText, battery: battText, o2OrTps: o2Tps, engine: frame?.engine || "unknown" },
              liveFrame: frame,
              lastReadAt: liveReadAt
            };
            const liveSource = kline.getState().mode === "webserial" ? "real-ecu" : "bench-simulation";
            out.value = JSON.stringify({ step: "live", mode: lastKLineReport.mode, source: liveSource, frameCount: count, profile: frame?.profile, engine: frame?.engine, fields: f }, null, 2);
            status.textContent = liveSource === "real-ecu"
              ? `LIVE · Frame #${count} · Profile ${frame?.profile || "auto"} · Engine ${frame?.engine || "unknown"}`
              : `BENCH SIMULATION LIVE · Frame #${count} · not vehicle data`;
            syncKLineDialogState();
          },
          (err) => {
            if (err) status.textContent = `LIVE หยุดเนื่องจาก: ${err?.message || err}`;
            syncKLineDialogState();
          }
        );
      } else if (action === "dtc") {
        status.textContent = "กำลังอ่านโค้ดเสียจากกล่อง ECU (dtc.read · beta)…";
        const dtc = await kline.readDtc({ maker: makerHint });
        const dtcReadAt = new Date().toISOString();
        const source = kline.getState().mode === "webserial" ? "real-ecu" : "bench-simulation";
        const codes = Array.isArray(dtc.codes) ? dtc.codes.map((code) => {
          const thai = kline.describeDtcThai?.(code.label) || null;
          return {
            ...code,
            meaningTh: thai?.meaningTh || null,
            translationStatus: thai ? "mapped-beta" : "unknown"
          };
        }) : [];
        const dtcReport = { ...dtc, codes, source, readAt: dtcReadAt };
        lastKLineReport = { ...(lastKLineReport || {}), dtc: dtcReport, lastReadAt: dtcReadAt };
        out.value = JSON.stringify({ step: "dtc.read", mode: lastKLineReport.mode, source, dtc: dtcReport }, null, 2);
        const sourceLabel = source === "real-ecu" ? "อ่านจาก ECU จริง" : "BENCH SIMULATION · ไม่ใช่ข้อมูลรถจริง";
        status.textContent = `${sourceLabel} · DTC (${String(dtc.outcome || "unknown").toUpperCase()}) · พบ ${codes.length} โค้ด${dtc.reason ? ` · reason: ${dtc.reason}` : ""} · คำแปลไทยเฉพาะรหัสที่มีในตาราง (beta)`;
        syncKLineDialogState();
      } else if (action === "disconnect") {
        await kline.disconnect();
        status.textContent = "ตัดการเชื่อมต่อ K-Line เรียบร้อยแล้ว";
        syncKLineDialogState();
      }
    } catch (err) {
      status.textContent = `ไม่สำเร็จ: ${err?.message || err}`;
      out.value = JSON.stringify({ ok: false, action, error: err?.code || "KLINE_ERROR", message: err?.message || String(err) }, null, 2);
      syncKLineDialogState();
    } finally {
      if (button && action !== "live-toggle") button.disabled = false;
      syncKLineDialogState();
    }
  }

  function gitToolTemplate(defaultProvider, label) {
    return `
      <div class="tool-actions">
        <button class="button button-small button-primary" type="button" data-git-dialog-connect="${defaultProvider}">${icon("branch")} Connect ${defaultProvider === "gitlab" ? "GitLab" : "GitHub"} OAuth</button>
        <button class="button button-small button-ghost" type="button" data-git-dialog-repos="${defaultProvider}">Load Repositories</button>
      </div>
      <p class="tool-status" id="gitDialogStatus" aria-live="polite">กำลังตรวจสถานะ OAuth สำหรับ ${escapeHTML(label)}…</p>
      <div class="tool-form-row">
        <label class="form-field"><span>Repository (owner/repo)</span><input id="gitDialogRepoInput" placeholder="เช่น username/motorboy-studio" autocomplete="off" spellcheck="false"></label>
        <button class="button button-primary" type="button" data-git-dialog-inspect="${defaultProvider}">Inspect</button>
      </div>
      <label class="form-field tool-stack"><span>Branches / Commits / PRs</span><textarea id="gitDialogOutput" readonly rows="10" spellcheck="false"></textarea></label>`;
  }

  async function loadGitDialogStatus(provider) {
    const status = $("#gitDialogStatus", toolDialog);
    if (!status) return;
    try {
      const resp = await window.fetch("/api/auth/status", { cache: "no-store" });
      const data = await resp.json();
      const info = provider === "gitlab" ? data.gitlab : data.github;
      status.textContent = info?.connected
        ? `CONNECTED · @${info.login} (${provider})`
        : info?.configured
          ? `NOT CONNECTED · กดปุ่ม Connect เพื่อล็อกอินผ่าน Popup OAuth`
          : `OAUTH SECRETS NOT SET · ตั้งค่า Client ID/Secret ใน AI Studio Secrets ก่อนเชื่อมต่อ`;
    } catch {
      status.textContent = "ไม่สามารถตรวจสอบสถานะ OAuth ได้ในขณะนี้";
    }
  }

  async function runGeminiDevTool(toolId, button) {
    const prompt = $("#geminiDevPrompt", toolDialog)?.value.trim() || "";
    const status = $("#geminiDevStatus", toolDialog);
    const output = $("#geminiDevOutput", toolDialog);
    if (!prompt || !status || !output) return;
    button.disabled = true;
    status.textContent = "กำลังประมวลผลผ่าน Gemini Server Proxy…";
    output.value = "";
    try {
      const resp = await window.fetch("/api/gemini/dev-tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool: toolId, prompt })
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${resp.status}`);
      output.value = data.output || "";
      status.textContent = `COMPLETE · ${data.model}`;
    } catch (err) {
      status.textContent = `FAILED · ${err?.message || err}`;
      output.value = String(err?.message || err);
    } finally {
      button.disabled = false;
    }
  }

  let pythonArtifacts = [];

  function pythonOutputText(result) {
    const parts = [];
    if (result.stdout) parts.push(`stdout:\n${String(result.stdout).trimEnd()}`);
    if (result.stderr) parts.push(`stderr:\n${String(result.stderr).trimEnd()}`);
    if (result.result !== null && result.result !== undefined) parts.push(`result:\n${String(result.result)}`);
    if (Array.isArray(result.changedFiles) && result.changedFiles.length) {
      parts.push(`virtual files changed:\n${result.changedFiles.map((file) => `${file.operation}: ${file.name}`).join("\n")}`);
    }
    if (result.writeBlocked) parts.push("Files stayed in the disposable browser workspace; no download was approved. Enable the checkbox and rerun to request downloads.");
    if (result.omittedFiles) parts.push("Some virtual files were omitted by file-count, size, path, or text-only limits.");
    return parts.join("\n\n").slice(0, 40_000) || "(no output)";
  }

  async function runPythonWasmSandbox(button) {
    const source = $("#pythonSource", toolDialog)?.value || "";
    const status = $("#pythonStatus", toolDialog);
    const output = $("#pythonOutput", toolDialog);
    const downloadButton = $("[data-python-download]", toolDialog);
    if (!status || !output) return;
    if (!window.MotorBoyPython?.isAvailable?.()) {
      status.textContent = "UNAVAILABLE · Web Worker ไม่รองรับในสภาพแวดล้อมนี้";
      output.value = "Pyodide requires a same-origin Web Worker. No server or host runtime fallback is used.";
      return;
    }
    pythonArtifacts = [];
    if (downloadButton) {
      downloadButton.hidden = true;
      downloadButton.disabled = true;
    }
    button.disabled = true;
    status.textContent = "LOADING · pinned same-origin Pyodide assets; user code remains offline…";
    output.value = "";
    try {
      const files = Array.from($("#pythonFiles", toolDialog)?.files || []);
      const allowDownloads = $("#pythonAllowDownloads", toolDialog)?.checked === true;
      const result = await window.MotorBoyPython.run(source, {
        files,
        allowDownloads,
        onProgress: (progress) => {
          status.textContent = progress.status === "loading"
            ? "LOADING · pinned same-origin Pyodide assets…"
            : "RUNNING · Python code has no network or host filesystem access";
        }
      });
      if (!result?.ok) {
        output.value = [result?.error || "Python execution failed", result?.stderr].filter(Boolean).join("\n\n").slice(0, 24_000);
        status.textContent = String(result?.error || "").includes("timeout")
          ? "TIMEOUT · worker terminated; its virtual workspace was discarded"
          : "FAILED · check the source, selected text files, or same-origin runtime assets";
        return;
      }
      output.value = pythonOutputText(result);
      pythonArtifacts = Array.isArray(result.changedFiles)
        ? result.changedFiles.filter((file) => typeof file.content === "string").slice(0, 10)
        : [];
      if (downloadButton && pythonArtifacts.length) {
        downloadButton.hidden = false;
        downloadButton.disabled = false;
      }
      status.textContent = `COMPLETE · ${result.runtime || "Pyodide"} · disposable browser workspace${result.writeBlocked ? " · no file download approval" : ""}`;
    } catch (error) {
      output.value = String(error?.message || error).slice(0, 24_000);
      status.textContent = "UNAVAILABLE · same-origin Pyodide worker failed";
    } finally {
      button.disabled = false;
    }
  }

  function downloadPythonArtifacts() {
    const status = $("#pythonStatus", toolDialog);
    if (!pythonArtifacts.length) {
      if (status) status.textContent = "No generated text files are available to download";
      return;
    }
    for (const file of pythonArtifacts) {
      const safeName = String(file.name || "output.txt")
        .split("/")
        .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80))
        .join("_")
        .replace(/^\.+/, "") || "output.txt";
      const anchor = document.createElement("a");
      const url = URL.createObjectURL(new Blob([String(file.content)], { type: "text/plain;charset=utf-8" }));
      anchor.href = url;
      anchor.download = `motorboy-output-${safeName}`;
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
    if (status) status.textContent = `Download requested for ${pythonArtifacts.length} file(s) · originals and project files were not modified`;
  }

  function setToolResult(selector, message, type = "") {
    const result = $(selector, toolDialog);
    if (!result) return;
    result.className = `tool-result${type ? ` ${type}` : ""}`;
    result.textContent = message;
  }

  function openToolsFromConsole() {
    closeTerminal();
    scrollToSection("tools");
    showToast("Sandbox Tools พร้อมใช้งานแบบออฟไลน์");
  }

  let hardwareSerialSession = null;
  let hardwareSessionGeneration = 0;
  let hardwareSerialToken = 0;

  async function runUsbInspection(button) {
    const generation = hardwareSessionGeneration;
    const status = $("#usbStatus");
    const output = $("#usbOutput");
    button.disabled = true;
    if (status) status.textContent = "OPENING USB DEVICE CHOOSER · select a device to continue";
    const result = await window.MotorBoyHardware.requestUsb(window.navigator);
    if (generation !== hardwareSessionGeneration) return;
    if (output) output.value = JSON.stringify(result, null, 2);
    if (status) {
      status.textContent = result.ok
        ? "DESCRIPTOR READ · no interface claimed and no data written"
        : result.error === "no_device_selected"
          ? "NO DEVICE SELECTED · chooser was cancelled"
          : `UNAVAILABLE · ${result.message || result.error}`;
    }
    button.disabled = false;
  }

  async function runBluetoothInspection(button) {
    const generation = hardwareSessionGeneration;
    const status = $("#bluetoothStatus");
    const output = $("#bluetoothOutput");
    const namePrefix = $("#bluetoothNamePrefix")?.value.trim() || "";
    button.disabled = true;
    if (status) status.textContent = "OPENING BLUETOOTH CHOOSER · selecting and reading standard GATT metadata";
    const result = await window.MotorBoyHardware.inspectBluetooth(window.navigator, { namePrefix });
    if (generation !== hardwareSessionGeneration) return;
    if (output) output.value = JSON.stringify(result, null, 2);
    if (status) {
      status.textContent = result.ok
        ? `${result.disconnected ? "DISCONNECTED" : "COMPLETE"} · ${result.services.length} standard service(s) read`
        : result.error === "no_device_selected"
          ? "NO DEVICE SELECTED · chooser was cancelled"
          : `UNAVAILABLE · ${result.message || result.error}`;
    }
    button.disabled = false;
  }

  async function startHardwareSerial(id, button) {
    if (hardwareSerialSession) return;
    const generation = hardwareSessionGeneration;
    const token = ++hardwareSerialToken;
    const baudRate = Number($("#serialBaud")?.value || 9600);
    const status = $("#serialStatus");
    const output = $("#serialOutput");
    if (output) output.value = "";
    if (status) status.textContent = "SELECT SERIAL PORT · the browser will show its device chooser";
    button.disabled = true;
    const result = await window.MotorBoyHardware.openSerial(id, baudRate, (chunk) => {
      if (generation !== hardwareSessionGeneration || token !== hardwareSerialToken) return;
      const current = $("#serialOutput");
      if (!current) return;
      const hex = chunk.hex ? `\n[hex ${chunk.bytes.byteLength} bytes] ${chunk.hex}\n` : "";
      current.value = `${current.value}${chunk.text}${hex}`.slice(-24_000);
      current.scrollTop = current.scrollHeight;
      const currentStatus = $("#serialStatus");
      if (currentStatus) currentStatus.textContent = `READING · ${chunk.totalBytes} bytes · no transmit`;
    }, (event) => {
      if (generation !== hardwareSessionGeneration || token !== hardwareSerialToken) return;
      if (event.type === "error") {
        const currentStatus = $("#serialStatus");
        if (currentStatus) currentStatus.textContent = `READ ERROR · ${event.message}`;
      }
      if (event.type === "closed") {
        hardwareSerialSession = null;
        const currentStatus = $("#serialStatus");
        const start = $("[data-serial-start]");
        const stop = $("[data-serial-stop]");
        if (currentStatus) currentStatus.textContent = `DISCONNECTED · ${event.totalBytes} bytes received · no transmit`;
        if (start) start.disabled = false;
        if (stop) stop.disabled = true;
      }
    }, window.navigator);
    if (generation !== hardwareSessionGeneration || token !== hardwareSerialToken) {
      if (result.ok) await result.session.stop();
      return;
    }
    if (!result.ok) {
      if (status) {
        status.textContent = result.error === "no_device_selected"
          ? "NO PORT SELECTED · chooser was cancelled"
          : `UNAVAILABLE · ${result.message || result.error}`;
      }
      button.disabled = false;
      return;
    }
    hardwareSerialSession = result.session;
    if (status) status.textContent = "CONNECTED · reading only · no transmit";
    const stop = $("[data-serial-stop]");
    if (stop) stop.disabled = false;
  }

  async function stopHardwareSerial(invalidate = false) {
    if (invalidate) {
      hardwareSessionGeneration += 1;
      hardwareSerialToken += 1;
    }
    const session = hardwareSerialSession;
    if (!session) return;
    const status = $("#serialStatus");
    if (status) status.textContent = "STOPPING · closing serial port";
    try {
      await session.stop();
    } finally {
      if (hardwareSerialSession === session) hardwareSerialSession = null;
      const currentStatus = $("#serialStatus");
      const start = $("[data-serial-start]");
      const stop = $("[data-serial-stop]");
      if (currentStatus) currentStatus.textContent = "DISCONNECTED · serial session closed";
      if (start) start.disabled = false;
      if (stop) stop.disabled = true;
    }
  }

  function formatCodeToolResult(result) {
    if (!result || typeof result !== "object") return "No result returned";
    const lines = [];
    if (Object.hasOwn(result, "result")) lines.push(`result: ${JSON.stringify(result.result, null, 2)}`);
    if (Array.isArray(result.logs) && result.logs.length) lines.push(`logs:\n${result.logs.join("\n")}`);
    if (result.error) lines.push(`error: ${result.error}`);
    if (result.message) lines.push(`message: ${result.message}`);
    if (result.limits) lines.push(`limits: ${result.limits.timeoutMs} ms / ${Math.round(result.limits.memoryBytes / 1024 / 1024)} MB`);
    if (result.resultTruncated || result.outputTruncated) lines.push("output truncated by sandbox limit");
    return lines.join("\n\n") || JSON.stringify(result, null, 2);
  }

  async function runSandboxedCodeTool(language, button) {
    if (!["javascript", "typescript"].includes(language)) return;
    const source = $(`#${language}Source`)?.value || "";
    const status = $(`#${language}Status`);
    const output = $(`#${language}Output`);
    if (!status || !output) return;
    if (typeof window.fetch !== "function") {
      status.textContent = "RUNTIME UNAVAILABLE · fetch is not available in this browser";
      output.value = "Cannot reach /api/tools/execute";
      return;
    }
    button.disabled = true;
    status.textContent = "RUNNING · isolated QuickJS WebAssembly runtime";
    output.value = "";
    try {
      const response = await window.fetch("/api/tools/execute", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool: `${language}_execute`, arguments: { source } })
      });
      const responseType = typeof response.headers?.get === "function"
        ? String(response.headers.get("content-type") || "").toLowerCase()
        : "";
      if (response.ok && responseType && !responseType.includes("json")) {
        status.textContent = "RUNTIME UNAVAILABLE · /api/tools/execute is not a JSON endpoint";
        output.value = "This static host returned a web page instead of executing code. Open the deployed Studio API or run the local API server.";
        return;
      }
      const payload = await response.json().catch(() => ({}));
      const result = payload.result || payload;
      output.value = formatCodeToolResult(result);
      status.textContent = response.ok && payload.ok
        ? `COMPLETE · ${language === "typescript" ? "types stripped, not type-checked" : "QuickJS isolate"}`
        : `FAILED · ${result.error || payload.error || `HTTP ${response.status}`}`;
    } catch (error) {
      status.textContent = "RUNTIME UNAVAILABLE · this deployment did not execute the tool";
      output.value = error instanceof Error ? error.message : "Tool request failed";
    } finally {
      button.disabled = false;
    }
  }

  function runKnowledgeRetrieval() {
    const query = $("#knowledgeToolQuery")?.value.trim() || "";
    const status = $("#knowledgeToolStatus");
    const output = $("#knowledgeToolOutput");
    if (!status || !output) return;
    if (!knowledgeReady) {
      status.textContent = "UNAVAILABLE · IndexedDB is not available";
      output.textContent = "Shop AI Database is not ready in this browser";
      return;
    }
    if (!query) {
      status.textContent = "กรอกคำค้นก่อนค้นคืน";
      output.textContent = "No query supplied";
      return;
    }
    const matches = searchKnowledge(query).slice(0, 20).map((record) => ({
      id: record.id,
      type: record.type,
      title: record.title,
      content: record.content,
      sku: record.sku,
      price: record.price,
      stock: record.stock,
      source: record.source,
      tags: record.tags,
      updatedAt: record.updatedAt
    }));
    status.textContent = `FOUND ${matches.length} · LOCAL INDEXEDDB · no model or network`;
    output.textContent = JSON.stringify({ query, storage: "IndexedDB", matches }, null, 2);
  }

  function runDTCLookup() {
    const input = $("#dtcInput", toolDialog);
    const code = String(input.value || "").trim().toUpperCase();
    input.value = code;
    if (!/^[PCBU][0-9A-F]{4}$/.test(code)) {
      setToolResult("#dtcResult", "รูปแบบไม่ถูกต้อง — ใช้ตัวอักษร P, C, B หรือ U ตามด้วยตัวอักษร/ตัวเลข 4 หลัก เช่น P0300", "error");
      return;
    }
    const groups = { P: "Powertrain", C: "Chassis", B: "Body", U: "Network / Communication" };
    const origin = Number(code[1]) % 2 === 0 ? "Generic / SAE" : "Manufacturer-specific";
    const entry = DTC_CODES[code];
    if (!entry) {
      setToolResult("#dtcResult", `${code}\nกลุ่ม: ${groups[code[0]]}\nประเภท: ${origin}\n\nไม่พบใน local dictionary — อ่านคำอธิบายจาก scan tool และ service manual ของรถ`, "warning");
      return;
    }
    setToolResult("#dtcResult", `${code}  ${entry.title}\nระบบ: ${entry.system}\nประเภท: ${origin}\nแนวทางตรวจ: ${entry.note}\n\nThisไม่ใช่การวินิจฉัยขั้นสุดท้าย — ตรวจ Freeze Frame และอาการจริงก่อนเปลี่ยนอะไหล่`, "success");
  }

  function vinCheckDigit(vin) {
    const values = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
    const weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = vin.split("").reduce((total, character, index) => {
      const value = /\d/.test(character) ? Number(character) : values[character];
      return total + value * weights[index];
    }, 0);
    const remainder = sum % 11;
    return remainder === 10 ? "X" : String(remainder);
  }

  function vinCountry(character) {
    if (["1", "4", "5"].includes(character)) return "United States";
    if (character === "2") return "Canada";
    if (character === "3") return "Mexico";
    if (character === "6") return "Australia";
    if (character === "7") return "New Zealand";
    if (character === "8") return "Argentina";
    if (character === "9") return "Brazil";
    if (character === "J") return "Japan";
    if (character === "K") return "South Korea";
    if (character === "L") return "China";
    if (character === "S") return "United Kingdom";
    if (character === "W") return "Germany";
    if (character === "V") return "France / Spain";
    if (character === "Y") return "Sweden / Finland";
    if (character === "Z") return "Italy";
    return "ต้องใช้ฐาน WMI เพื่อระบุประเทศ";
  }

  function modelYearCandidates(code) {
    const yearCodes = "ABCDEFGHJKLMNPRSTVWXY123456789";
    const index = yearCodes.indexOf(code);
    if (index < 0) return "ไม่สามารถถอดจากรหัสนี้";
    const base = index <= 20 ? 1980 + index : 2001 + index - 21;
    return `${base} หรือ ${base + 30} (ขึ้นกับรุ่น/ตลาด)`;
  }

  function runVINInspection() {
    const input = $("#vinInput", toolDialog);
    const vin = String(input.value || "").trim().toUpperCase().replace(/\s+/g, "");
    input.value = vin;
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
      setToolResult("#vinResult", `รูปแบบไม่ถูกต้อง\nความยาวปัจจุบัน: ${vin.length}/17\nVIN ต้องมี 17 ตัวอักษร/ตัวเลข และห้ามมี I, O, Q`, "error");
      return;
    }
    const northAmerica = ["1", "2", "3", "4", "5"].includes(vin[0]);
    const expected = vinCheckDigit(vin);
    const checkStatus = northAmerica ? (vin[8] === expected ? `ผ่าน (ตัวอักษร ${expected})` : `ไม่ผ่าน — ตามสูตรควรเป็น ${expected}`) : "ไม่ตรวจ — ขึ้นกับกฎของตลาด";
    const lines = [
      `VIN: ${vin}`,
      `WMI: ${vin.slice(0, 3)} | ประเทศ/ภูมิภาคเบื้องต้น: ${vinCountry(vin[0])}`,
      `VDS: ${vin.slice(3, 9)} | VIS: ${vin.slice(9)}`,
      `ปีรุ่น (ตัวอักษรตำแหน่ง 10): ${modelYearCandidates(vin[9])}`,
      `Check digit (ตำแหน่ง 9): ${checkStatus}`,
      `Plant code: ${vin[10]} | Serial: ${vin.slice(13)}`,
      "",
      "Structural decode เท่านั้น ไม่ได้ยืนยันประวัติรถจากฐานข้อมูลภายนอก"
    ];
    setToolResult("#vinResult", lines.join("\n"), northAmerica && vin[8] !== expected ? "warning" : "success");
  }

  function runJSONTool(action) {
    const input = $("#jsonInput", toolDialog);
    const output = $("#jsonOutput", toolDialog);
    const status = $("#jsonStatus", toolDialog);
    try {
      const parsed = JSON.parse(input.value);
      output.value = action === "minify" ? JSON.stringify(parsed) : JSON.stringify(parsed, null, 2);
      status.className = "tool-status success";
      status.textContent = action === "validate" ? "JSON ถูกต้อง" : action === "minify" ? "บีบ JSON เรียบร้อย" : "จัดรูปแบบ JSON เรียบร้อย";
    } catch (error) {
      output.value = "";
      status.className = "tool-status error";
      status.textContent = `JSON ไม่ถูกต้อง: ${error.message}`;
    }
  }

  function utf8Bytes(text) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
    const encoded = encodeURIComponent(text);
    const bytes = [];
    for (let index = 0; index < encoded.length; index += 1) {
      if (encoded[index] === "%") { bytes.push(parseInt(encoded.slice(index + 1, index + 3), 16)); index += 2; }
      else bytes.push(encoded.charCodeAt(index));
    }
    return new Uint8Array(bytes);
  }

  function bytesToBase64(bytes) {
    let binary = "";
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(binary);
  }

  function base64ToUTF8(value) {
    const binary = atob(value.replace(/\s+/g, ""));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  function runEncoder(action) {
    const input = $("#encoderInput", toolDialog);
    const output = $("#encoderOutput", toolDialog);
    const status = $("#encoderStatus", toolDialog);
    try {
      if (action === "base64-encode") output.value = bytesToBase64(utf8Bytes(input.value));
      else if (action === "base64-decode") output.value = base64ToUTF8(input.value);
      else if (action === "url-encode") output.value = encodeURIComponent(input.value);
      else output.value = decodeURIComponent(input.value);
      status.className = "tool-status success";
      status.textContent = "แปลงข้อมูลเรียบร้อย";
    } catch (error) {
      output.value = "";
      status.className = "tool-status error";
      status.textContent = `แปลงข้อมูลไม่สำเร็จ: ${error.message}`;
    }
  }

  function sha256Fallback(bytes) {
    const constants = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const bitLength = bytes.length * 8;
    const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
    const data = new Uint8Array(paddedLength);
    data.set(bytes);
    data[bytes.length] = 0x80;
    const high = Math.floor(bitLength / 0x100000000);
    const low = bitLength >>> 0;
    for (let index = 0; index < 4; index += 1) {
      data[paddedLength - 1 - index] = (low >>> (index * 8)) & 0xff;
      data[paddedLength - 5 - index] = (high >>> (index * 8)) & 0xff;
    }
    const rotate = (value, bits) => (value >>> bits) | (value << (32 - bits));
    const words = new Uint32Array(64);
    for (let offset = 0; offset < paddedLength; offset += 64) {
      for (let index = 0; index < 16; index += 1) {
        const position = offset + index * 4;
        words[index] = ((data[position] << 24) | (data[position + 1] << 16) | (data[position + 2] << 8) | data[position + 3]) >>> 0;
      }
      for (let index = 16; index < 64; index += 1) {
        const a = words[index - 15];
        const b = words[index - 2];
        const sigma0 = rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3);
        const sigma1 = rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10);
        words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
      }
      let a = hash[0], b = hash[1], c = hash[2], d = hash[3];
      let e = hash[4], f = hash[5], g = hash[6], h = hash[7];
      for (let index = 0; index < 64; index += 1) {
        const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
        const choose = (e & f) ^ (~e & g);
        const temp1 = (h + sum1 + choose + constants[index] + words[index]) >>> 0;
        const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
        const majority = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (sum0 + majority) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }
      hash[0] = (hash[0] + a) >>> 0;
      hash[1] = (hash[1] + b) >>> 0;
      hash[2] = (hash[2] + c) >>> 0;
      hash[3] = (hash[3] + d) >>> 0;
      hash[4] = (hash[4] + e) >>> 0;
      hash[5] = (hash[5] + f) >>> 0;
      hash[6] = (hash[6] + g) >>> 0;
      hash[7] = (hash[7] + h) >>> 0;
    }
    return hash.map((value) => value.toString(16).padStart(8, "0")).join("");
  }

  async function sha256(bytes) {
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    }
    return sha256Fallback(bytes);
  }

  async function runHashText() {
    const output = $("#hashOutput", toolDialog);
    const status = $("#hashStatus", toolDialog);
    if (!output || !status) return;
    status.className = "tool-status";
    status.textContent = "กำลังคำนวณ SHA-256…";
    try {
      output.value = await sha256(utf8Bytes($("#hashInput", toolDialog).value));
      status.className = "tool-status success";
      status.textContent = "คำนวณ checksum ของข้อความเรียบร้อย";
    } catch (error) {
      status.className = "tool-status error";
      status.textContent = `คำนวณไม่สำเร็จ: ${error.message}`;
    }
  }

  async function runHashFile(file) {
    if (!file) return;
    const output = $("#hashOutput", toolDialog);
    const status = $("#hashStatus", toolDialog);
    if (file.size > 25 * 1024 * 1024) {
      status.className = "tool-status error";
      status.textContent = "ไฟล์ใหญ่เกิน 25 MB สำหรับ browser sandbox";
      return;
    }
    status.className = "tool-status";
    status.textContent = `กำลังอ่าน ${file.name}…`;
    try {
      output.value = await sha256(new Uint8Array(await file.arrayBuffer()));
      status.className = "tool-status success";
      status.textContent = `${file.name} · ${file.size.toLocaleString()} bytes`;
    } catch (error) {
      status.className = "tool-status error";
      status.textContent = `อ่านไฟล์ไม่สำเร็จ: ${error.message}`;
    }
  }

  function catalogHealthData() {
    const names = new Map();
    state.repositories.forEach((repo) => {
      const key = String(repo.name || "").toLowerCase();
      names.set(key, (names.get(key) || 0) + 1);
    });
    const duplicates = Array.from(names.values()).filter((count) => count > 1).length;
    const invalid = state.repositories.filter((repo) => (
      !repo || !repo.id || !repo.name || !Object.hasOwn(CATEGORIES, repo.category) || !repo.subcategory || !repo.core
    )).length;
    let storage = "seed only";
    let storageBytes = 0;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw !== null) { storage = "localStorage"; storageBytes = new Blob([raw]).size; }
    } catch { storage = "unavailable"; }
    return { duplicates, invalid, storage, storageBytes, offline: state.repositories.filter((repo) => repo.offline).length };
  }

  async function runCatalogHealth() {
    const health = catalogHealthData();
    const container = $("#catalogHealth", toolDialog);
    if (!container) return;
    container.innerHTML = `
      <div><small>REPOSITORIES</small><strong>${state.repositories.length}</strong></div>
      <div><small>DUPLICATES</small><strong class="${health.duplicates ? "warn" : "good"}">${health.duplicates}</strong></div>
      <div><small>INVALID RECORDS</small><strong class="${health.invalid ? "warn" : "good"}">${health.invalid}</strong></div>
      <div><small>OFFLINE READY</small><strong>${health.offline}</strong></div>
      <div><small>CATALOG SOURCE</small><strong>${escapeHTML(health.storage)}</strong></div>
      <div><small>LOCAL USAGE</small><strong id="storageEstimate">${health.storageBytes.toLocaleString()} B</strong></div>`;
    const result = $("#catalogResult", toolDialog);
    result.className = `tool-result ${health.duplicates || health.invalid ? "warning" : "success"}`;
    result.textContent = [
      `Workshop: ${state.repositories.filter((repo) => repo.category === "workshop").length} | Developer: ${state.repositories.filter((repo) => repo.category === "developer").length} | Shop AI: ${state.repositories.filter((repo) => repo.category === "ai").length}`,
      `ข้อมูลไม่ครบ: ${health.invalid} | ชื่อซ้ำ: ${health.duplicates} | Core: ${state.core}`,
      health.storage === "localStorage" ? "พบข้อมูลที่บันทึกในเบราว์เซอร์นี้" : "ยังไม่มี catalog ที่ผู้ใช้บันทึกไว้ กำลังใช้ข้อมูลตัวอย่าง"
    ].join("\n");
    if (navigator.storage?.estimate) {
      try {
        const estimate = await navigator.storage.estimate();
        const target = $("#storageEstimate", toolDialog);
        if (target && estimate.usage !== undefined) target.textContent = `${Number(estimate.usage).toLocaleString()} B used`;
      } catch { /* storage estimate is optional */ }
    }
  }

  async function copyText(value) {
    if (!value) { showToast("ยังไม่มีข้อมูลให้คัดลอก", true); return; }
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else {
        const helper = document.createElement("textarea");
        helper.value = value;
        helper.className = "sr-only copy-helper";
        helper.setAttribute("aria-hidden", "true");
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        helper.remove();
      }
      showToast("คัดลอกข้อมูลแล้ว");
    } catch {
      showToast("เบราว์เซอร์ไม่อนุญาตให้คัดลอก", true);
    }
  }

  function openTerminal(initialCommand = "") {
    if (!terminalDrawer.classList.contains("open")) {
      terminalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (terminalReturnFocus?.closest("#sidebar")) terminalReturnFocus = $("#mobileMenu");
      terminalReturnNavigation = window.MotorBoyMotherConsole?.getCurrentRoute?.() || activeNavigation;
    }
    closeSidebar();
    setActiveNavigation("console");
    terminalDrawer.classList.add("open");
    terminalDrawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("terminal-open");
    syncMainInert();
    if (!terminalBooted) {
      terminalBooted = true;
      [
        ["MotorBoy Shop Server Console [safe UI preview]", "success"],
        ["Local catalog mounted at ~/shop-server", "muted"],
        ["No host shell is attached. Type 'help' for available commands.", "warning"],
        ["", "muted"]
      ].forEach(([text, type]) => printTerminal(text, type));
    }
    setTimeout(() => {
      if (terminalDrawer.classList.contains("open")) terminalInput.focus();
    }, 180);
    if (initialCommand) runCommand(initialCommand);
  }

  function closeTerminal() {
    if (!terminalDrawer.classList.contains("open")) return;
    terminalDrawer.classList.remove("open");
    terminalDrawer.setAttribute("aria-hidden", "true");
    document.body.classList.remove("terminal-open");
    syncMainInert();
    setActiveNavigation(terminalReturnNavigation);
    window.MotorBoyMotherConsole?.syncNavigation?.();
    const returnFocus = terminalReturnFocus;
    terminalReturnFocus = null;
    if (returnFocus?.isConnected && typeof returnFocus.focus === "function") {
      try { returnFocus.focus({ preventScroll: true }); } catch { returnFocus.focus(); }
    }
  }

  function printTerminal(text = "", type = "") {
    const line = document.createElement("div");
    line.className = `terminal-line${type ? ` ${type}` : ""}`;
    line.textContent = text;
    terminalOutput.appendChild(line);
    while (terminalOutput.children.length > 250) terminalOutput.firstElementChild.remove();
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }

  function runCommand(rawCommand) {
    const raw = String(rawCommand || "").trim();
    if (!raw) return;
    printTerminal(`operator@mb-node:~$ ${raw}`, "command");
    const [command, ...args] = raw.split(/\s+/);
    const cmd = command.toLowerCase();

    if (cmd === "help") {
      [
        "MotorBoy Command Center (Free-Tier First · No Host Shell):",
        "  [FREE LOCAL · 0 QUOTA]",
        "  quota                  สรุปการใช้โควต้าฟรีวันนี้ (AI / Cache / Sync)",
        "  kline [open|bench|status] เปิดสแกน K-Line หรือรัน Bench Test (@smongrot/sdk)",
        "  mascot <คำสั่งสั้น>    แปลสูตรมาสคอต V.3 ULTRA และอัปเดตแคนวาสสตูดิโอ",
        "  hf [status|local|sync] เชื่อมต่อโมเดลตัวละคร Hugging Face (ช่างบอย)",
        "  dtc <รหัส>             ค้นรหัสเสีย DTC ออฟไลน์ เช่น dtc P0300",
        "  vin <17 หลัก>          ตรวจสอบเลขตัวถัง VIN ออฟไลน์",
        "  ai search <คำค้น>      ค้นความรู้ใน Shop AI Database (IndexedDB)",
        "  ai status | ai add     สถานะ / เพิ่มความรู้ร้าน",
        "  js <โค้ด>              รัน JavaScript จริงใน QuickJS WASM Sandbox (allowlist only)",
        "  python <โค้ด>          รัน Python ใน Pyodide Worker; ไม่มี shell/ไฟล์โฮสต์",
        "  sync | lock            ซิงก์ข้อมูล PIN 6 หลัก หรือ ล็อกเซสชัน PIN",
        "  backup | export        สำรองข้อมูลสตูดิโอทั้งหมด (JSON) / catalog",
        "  repos | ls | categories | core [antix|tails|shop] | tools | tool <id>",
        "  [ON-DEMAND CLOUD / PUBLIC API]",
        "  ask [--fresh] <คำถาม>  ถาม RCMB (ตรวจแคชในเครื่องก่อน ประหยัดโควต้า AI)",
        "  study <https://...>    ศึกษาเฉพาะ HTTPS URL ใน allowlist ที่เจ้าของเปิดไว้ · ไม่ crawl",
        "  crypto                 ดึงราคาตลาดและค่าธรรมเนียม BTC แบบ Read-Only",
        "  news [all|moto|ev|ai]  ดึงหัวข้อข่าว RSS สาธารณะล่าสุด",
        "  neofetch | date | clear"
      ].forEach((line) => printTerminal(line, line.endsWith(":") || line.trim().startsWith("[") ? "success" : ""));
    } else if (cmd === "mascot") {
      const phrase = args.join(" ").trim();
      const api = window.MotorBoyMascotV3;
      if (!api) {
        printTerminal("Creative Studio Mascot V.3 ยังไม่พร้อมใช้งาน", "error");
      } else if (!phrase) {
        const cur = api.getState();
        printTerminal(`MotorBoy Generator V.3 ULTRA · Active: Master ${cur.master}`, "success");
        printTerminal(`  Outfit: ${api.OUTFITS[cur.outfitId]?.label || cur.outfitId}`);
        printTerminal(`  Pose:   ${cur.pose} · Prop: ${cur.prop} · Scene: ${cur.scene}`);
        printTerminal("ใช้: mascot ชุดไทยโบราณ ท่างัดยาง ถือเหล็กงัดยาง ฉากอู่ซ่อม", "muted");
      } else {
        const res = api.parseShorthand(phrase);
        const check = api.validate();
        printTerminal(`Translated V.3 ULTRA -> MASTER ${res.parsed.master}`, "success");
        printTerminal(`  OUTFIT = ${api.OUTFITS[res.parsed.outfitId]?.short || res.parsed.outfitId}`);
        printTerminal(`  POSE   = ${res.parsed.pose} · PROP = ${res.parsed.prop}`);
        printTerminal(`  SCENE  = ${res.parsed.scene} · TEXT = ${res.parsed.textOverlay}`);
        printTerminal(`  CHECK  = ${check.passedCount}/7 (${check.ok ? "IDENTITY & BRAND DNA LOCKED" : check.failed.join(",")})`, "muted");
      }
    } else if (cmd === "hf") {
      const sub = (args[0] || "status").toLowerCase();
      const hf = window.MotorBoyHuggingFace;
      if (!hf) {
        printTerminal("Hugging Face Connector ยังไม่พร้อมใช้งาน", "error");
      } else if (sub === "local") {
        hf.loadLocal()
          .then((bundle) => {
            if (bundle) {
              printTerminal(`Loaded local HF bundle: ${bundle.repoId} (${String(bundle.sha || "main").slice(0, 8)})`, "success");
              printTerminal(`  Triggers: ${(bundle.characterPack?.triggerWords || []).join(", ") || "—"}`);
              printTerminal(`  Files: ${(bundle.files || []).length} · Weights: ${(bundle.weightFiles || []).length}`, "muted");
            } else {
              printTerminal("ไม่พบชุดข้อมูล Hugging Face ที่นำเข้าไว้ในเครื่อง", "error");
            }
          })
          .catch(() => printTerminal("โหลดชุดข้อมูล Hugging Face ไม่สำเร็จ", "error"));
      } else if (sub === "sync") {
        const repoArg = args.slice(1).join(" ").trim() || "sirisakboy/motorboy-studio-character";
        printTerminal(`Syncing ${repoArg} from Hugging Face Hub…`, "muted");
        hf.sync(repoArg)
          .then((bundle) => {
            if (bundle) {
              printTerminal(`Synced: ${bundle.repoId} (${String(bundle.sha || "main").slice(0, 8)})`, "success");
              printTerminal(`  Files: ${(bundle.files || []).length} · Weights: ${(bundle.weightFiles || []).length}`, "muted");
            } else {
              printTerminal("ซิงก์ไม่สำเร็จ (ตรวจสอบชื่อ repo หรือ HF_TOKEN ใน Secrets บนเซิร์ฟเวอร์)", "error");
            }
          })
          .catch(() => printTerminal("ซิงก์ไม่สำเร็จ (ตรวจสอบเครือข่ายหรือ HF_TOKEN)", "error"));
      } else {
        hf.refreshStatus()
          .then((st) => {
            if (st) {
              printTerminal(`Hugging Face Connector · Default: ${st.defaultRepo}`, "success");
              printTerminal(`  Server HF_TOKEN: ${st.tokenConfigured ? "CONFIGURED" : "NOT SET (public repos only)"}`);
              printTerminal(`  Local Import:    ${st.localImported ? `READY (${String(st.localBundle?.sha || "").slice(0, 8)}, ${st.localBundle?.fileCount || 0} files)` : "MISSING"}`, "muted");
              printTerminal("ใช้: hf local | hf sync [owner/repo]", "muted");
            } else {
              printTerminal("ตรวจสอบสถานะ /api/huggingface/status ไม่สำเร็จ", "error");
            }
          })
          .catch(() => printTerminal("ตรวจสอบสถานะ /api/huggingface/status ไม่สำเร็จ", "error"));
      }
    } else if (cmd === "quota") {
      const q = window.MotorBoyQuota?.getSummary?.() || { date: new Date().toISOString().slice(0, 10), aiCalls: 0, aiCacheHits: 0, cloudSyncs: 0, cacheEntries: 0 };
      printTerminal(`Free-Tier Quota Monitor (${q.date})`, "success");
      printTerminal(`  AI Calls วันนี้:     ${q.aiCalls} ครั้ง (ประหยัดด้วย Local Cache แล้ว ${q.aiCacheHits} ครั้ง)`);
      printTerminal(`  Cloud Sync วันนี้:   ${q.cloudSyncs} ครั้ง (Firestore Spark ฟรี 50k Read / 20k Write ต่อวัน)`);
      printTerminal(`  Local Answer Cache:  ${q.cacheEntries} รายการ · Shop KB: ${state.knowledge.length} รายการ (0 quota)`);
      printTerminal(`  Owner PIN Sync:      ${window.MotorBoyOwnerSync?.isUnlocked?.() ? "UNLOCKED" : "LOCKED (Local-only)"}`, "muted");
    } else if (cmd === "kline") {
      const sub = String(args[0] || "open").toLowerCase();
      if (sub === "open") {
        printTerminal("Opening K-Line Interface (@smongrot/sdk Read-Only)…", "success");
        openTool("k-line");
      } else if (sub === "status") {
        const ws = window.MotorBoyKLine?.isWebSerialAvailable?.() ? "READY (Chrome/Edge)" : "UNAVAILABLE ON THIS BROWSER";
        printTerminal("@smongrot/sdk v0.1.3 · Read-Only Honda K-Line Diagnostics", "success");
        printTerminal(`  WebSerial (สายจริง): ${ws}`);
        printTerminal("  Bench Self-Test:     READY (ใช้ได้ทุกเครื่องด้วยคำสั่ง 'kline bench')");
        printTerminal("  Safety Boundary:     Read-only 100% — ไม่เขียน ลบ หรือแฟลช ECU", "muted");
      } else if (sub === "bench") {
        printTerminal("Running @smongrot/sdk Bench Self-Test (FakeEcuTransport)…", "muted");
        window.fetch("/api/kline/bench-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) })
          .then((r) => r.json())
          .then((data) => {
            if (!data.ok) {
              printTerminal(`K-Line bench test error: ${data.message || data.error}`, "error");
              return;
            }
            const f = data.live?.fields || {};
            printTerminal(`K-Line Bench OK · SDK ${data.sdk} · ${data.framesWritten} frames (0 bad checksum)`, "success");
            printTerminal(`  ECM-ID: ${data.identity?.ecmId || "—"} · Source: ${data.identity?.source || "—"}`);
            printTerminal(`  Live:   RPM=${formatKLineField(f.rpm)} · Temp=${formatKLineField(f.ect ?? f.ect_c, "°C", 1)} · Batt=${formatKLineField(f.batt ?? f.battery_v ?? f.batt_v, "V", 1)} · Engine=${data.live?.engine || "unknown"}`);
            printTerminal(`  DTC:    ${data.dtc?.outcome || "unknown"} (${data.dtc?.codes?.length || 0} codes · beta)`, "muted");
          })
          .catch((err) => printTerminal(`K-Line bench request failed: ${err?.message || err}`, "error"));
      } else {
        printTerminal("ใช้: kline | kline bench | kline status", "warning");
      }
    } else if (cmd === "dtc") {
      const code = String(args[0] || "").trim().toUpperCase();
      if (!code) {
        printTerminal("ใช้: dtc <รหัส> เช่น dtc P0300", "warning");
      } else {
        const localHit = DTC_CODES[code];
        const smongrotHit = window.MotorBoyKLine?.describeDtc?.(code);
        if (localHit) {
          printTerminal(`[LOCAL DTC] ${code} — ${localHit.system}`, "success");
          printTerminal(`  ${localHit.title}`);
          if (localHit.note) printTerminal(`  ตรวจเบื้องต้น: ${localHit.note}`, "muted");
        } else if (smongrotHit) {
          printTerminal(`[HONDA @smongrot/sdk DTC] ${code}${smongrotHit.critical ? " (CRITICAL)" : ""}`, "success");
          printTerminal(`  ${smongrotHit.meaning}`);
        } else {
          printTerminal(`ไม่พบ ${code} ในพจนานุกรมออฟไลน์ — ใช้ 'tool dtc' หรือ 'ask โค้ด ${code} คืออะไร'`, "warning");
        }
      }
    } else if (cmd === "vin") {
      const vin = String(args[0] || "").trim().toUpperCase();
      if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
        printTerminal("VIN ต้องมี 17 ตัวอักษร (A-Z, 0-9 และห้ามมี I, O, Q)", "error");
      } else {
        printTerminal(`[LOCAL VIN] ${vin}`, "success");
        printTerminal(`  WMI (ผู้ผลิต): ${vin.slice(0, 3)} · VDS: ${vin.slice(3, 9)} · VIS: ${vin.slice(9)} · Year code: ${vin[9]}`);
      }
    } else if (cmd === "js") {
      const source = raw.slice(command.length).trim();
      if (!source) {
        printTerminal("ใช้: js <โค้ด> เช่น js 145 * 12", "warning");
      } else {
        printTerminal("Running in the allowlisted QuickJS WASM isolate (no host shell)…", "muted");
        window.fetch("/api/tools/execute", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tool: "javascript_execute", arguments: { source } })
        })
          .then((response) => response.json())
          .then((payload) => {
            const result = payload?.result || payload;
            if (!payload?.ok || !result?.ok) {
              printTerminal(`JS Error: ${result?.error || payload?.error || "execution failed"}`, "error");
              return;
            }
            (Array.isArray(result.logs) ? result.logs : []).forEach((line) => printTerminal(`  log: ${line}`, "muted"));
            printTerminal(`=> ${JSON.stringify(result.result)}`, "success");
          })
          .catch((err) => printTerminal(`QuickJS request failed: ${err?.message || err}`, "error"));
      }
    } else if (cmd === "python") {
      const source = raw.slice(command.length).trim();
      if (!source) {
        printTerminal("ใช้: python <โค้ดหนึ่งบรรทัด> · ไฟล์และ host shell ไม่ได้เชื่อมกับ Terminal", "warning");
      } else if (!window.MotorBoyPython?.isAvailable?.()) {
        printTerminal("Python unavailable · same-origin Web Worker is not supported in this browser", "error");
      } else {
        printTerminal("Running in local Pyodide WebAssembly Worker · no network, host shell, or host files…", "muted");
        window.MotorBoyPython.run(source)
          .then((result) => {
            if (!result?.ok) {
              printTerminal(`Python Error: ${result?.error || "execution failed"}`, "error");
              return;
            }
            if (result.stdout) String(result.stdout).trimEnd().split("\n").forEach((line) => printTerminal(`  ${line}`));
            if (result.stderr) String(result.stderr).trimEnd().split("\n").forEach((line) => printTerminal(`  stderr: ${line}`, "warning"));
            if (result.result !== null && result.result !== undefined) printTerminal(`=> ${String(result.result)}`, "success");
            if (result.changedFiles?.length) {
              printTerminal(`  ${result.changedFiles.length} virtual file(s) were discarded; use the Developer Lab download approval for exports`, "muted");
            }
            if (!result.stdout && !result.stderr && result.result == null) printTerminal("(no output)", "muted");
          })
          .catch((err) => printTerminal(`Python worker failed: ${err?.message || err}`, "error"));
      }
    } else if (cmd === "ask") {
      const fresh = args[0] === "--fresh";
      const question = (fresh ? args.slice(1) : args).join(" ").trim();
      if (!question) {
        printTerminal("ใช้: ask <คำถาม> (หรือ ask --fresh <คำถาม> เพื่อข้ามแคช)", "warning");
      } else {
        const cached = !fresh ? window.MotorBoyQuota?.getCachedAnswer?.(question) : null;
        if (cached) {
          window.MotorBoyQuota?.recordCacheHit?.();
          printTerminal("[LOCAL CACHE · 0 AI QUOTA]", "success");
          printTerminal(cached);
        } else {
          const kbHits = knowledgeReady ? searchKnowledge(question).slice(0, 2) : [];
          if (kbHits.length) {
            printTerminal(`[SHOP KB MATCH] พบ ${kbHits.length} รายการในเครื่อง: ${kbHits.map((k) => k.title).join(" / ")}`, "muted");
          }
          printTerminal("กำลังถาม RCMB AI…", "muted");
          window.fetch("/api/mascot/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: question,
              context: {
                section: "console-terminal",
                knowledgeHints: kbHits.map((k) => `${k.title}: ${k.content.slice(0, 160)}`)
              }
            })
          })
            .then((r) => r.json())
            .then((data) => {
              const reply = data?.reply || data?.message || data?.error || "ไม่มีคำตอบจากเซิร์ฟเวอร์";
              if (data?.ok) {
                window.MotorBoyQuota?.recordAiCall?.();
                window.MotorBoyQuota?.setCachedAnswer?.(question, reply);
                printTerminal(`[RCMB · ${data.provider || "AI"}]`, "success");
                printTerminal(reply);
              } else {
                printTerminal(`AI error: ${reply}`, "error");
              }
            })
            .catch((err) => printTerminal(`ถาม AI ไม่สำเร็จ: ${err?.message || err}`, "error"));
        }
      }
    } else if (cmd === "study") {
      const targetUrl = String(args[0] || "").trim();
      const study = window.MotorBoyStudy;
      if (!/^https:\/\//i.test(targetUrl)) {
        printTerminal("ใช้: study https://example.com/article", "warning");
      } else if (!study?.hasEnabledAllowlist?.()) {
        printTerminal("Study is deny-by-default · the owner must enable an exact HTTPS origin and path in the allowlist first", "warning");
      } else if (!study?.canStudyUrl?.(targetUrl)) {
        printTerminal("URL is not inside an enabled Study allowlist scope · no request was sent", "warning");
      } else {
        printTerminal(`Studying one explicitly allowlisted page only (no search or link following): ${targetUrl}`, "muted");
        window.fetch("/api/study/run", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: targetUrl })
        })
          .then((r) => r.json())
          .then((data) => {
            if (!data.ok) {
              printTerminal(`Study failed: ${data.message || data.error || "unknown error"}`, "error");
              return;
            }
            window.MotorBoyQuota?.recordAiCall?.();
            printTerminal(`[STUDY OK] ${data.knowledge?.title || targetUrl}`, "success");
            printTerminal(data.knowledge?.summary || "สรุปสำเร็จแล้ว ดูรายละเอียดเพิ่มเติมในหน้า Study Library");
          })
          .catch((err) => printTerminal(`Study request failed: ${err?.message || err}`, "error"));
      }
    } else if (cmd === "crypto") {
      printTerminal("กำลังดึงข้อมูลตลาดสาธารณะ (Read-Only CoinGecko + mempool)…", "muted");
      window.fetch("/api/crypto/overview", { cache: "no-store" })
        .then((r) => r.json())
        .then((data) => {
          if (!data.ok) {
            printTerminal(`Crypto API unavailable: ${data.error || "error"}`, "error");
            return;
          }
          const p = data.prices || {};
          const net = data.bitcoinNetwork || {};
          printTerminal("Crypto Public Overview (Read-Only · 0 AI Quota):", "success");
          if (p.bitcoin) printTerminal(`  BTC: ฿${Math.round(p.bitcoin.thb || 0).toLocaleString("th-TH")} ($${p.bitcoin.usd || 0})`);
          if (p.ethereum) printTerminal(`  ETH: ฿${Math.round(p.ethereum.thb || 0).toLocaleString("th-TH")} ($${p.ethereum.usd || 0})`);
          if (p.solana) printTerminal(`  SOL: ฿${Math.round(p.solana.thb || 0).toLocaleString("th-TH")} ($${p.solana.usd || 0})`);
          if (net.blockHeight) printTerminal(`  BTC Block #${net.blockHeight} · Fee ${net.fastestFeeSatVb || "—"} sat/vB`, "muted");
        })
        .catch((err) => printTerminal(`Crypto fetch failed: ${err?.message || err}`, "error"));
    } else if (cmd === "news") {
      const topic = String(args[0] || "all").toLowerCase();
      printTerminal(`กำลังดึงฟีดข่าว RSS สาธารณะ (${topic})…`, "muted");
      window.fetch(`/api/news/feeds?topic=${encodeURIComponent(topic)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((data) => {
          const items = Array.isArray(data.items) ? data.items.slice(0, 5) : [];
          if (!items.length) {
            printTerminal("ไม่พบรายการข่าวในขณะนี้", "warning");
            return;
          }
          printTerminal(`Latest Headlines (${items.length} items · 0 AI Quota):`, "success");
          items.forEach((it, idx) => printTerminal(`  ${idx + 1}. [${it.sourceName}] ${it.title}`));
        })
        .catch((err) => printTerminal(`News fetch failed: ${err?.message || err}`, "error"));
    } else if (cmd === "sync") {
      if (!window.MotorBoyOwnerSync?.isUnlocked?.()) {
        printTerminal("ยังไม่ได้ปลดล็อก PIN 6 หลัก — ใส่ PIN ที่การ์ดด้านซ้ายก่อนซิงก์", "warning");
      } else {
        printTerminal("กำลังซิงก์ข้อมูลด้วย PIN 6 หลัก (pull + push)…", "muted");
        window.MotorBoyOwnerSync.pullNow()
          .then(() => window.MotorBoyOwnerSync.pushNow())
          .then((res) => printTerminal(res ? `Sync สำเร็จ (Rev #${res.revision})` : "Sync เสร็จสิ้น", "success"))
          .catch((err) => printTerminal(`Sync failed: ${err?.message || err}`, "error"));
      }
    } else if (cmd === "lock") {
      if (window.MotorBoyOwnerSync?.lock) {
        window.MotorBoyOwnerSync.lock().then(() => printTerminal("ล็อกเซสชัน PIN แล้ว — กลับสู่โหมด Local-only", "success"));
      } else {
        printTerminal("อยู่ในโหมด Local-only อยู่แล้ว", "muted");
      }
    } else if (cmd === "backup") {
      if (window.MotorBoyBackup?.exportFullBackup) {
        window.MotorBoyBackup.exportFullBackup();
        printTerminal("ส่งออกไฟล์สำรองข้อมูลทั้งสตูดิโอ (Full JSON Backup) เรียบร้อย", "success");
      } else {
        downloadJSON({ exportedAt: new Date().toISOString(), core: state.core, repositories: state.repositories, knowledge: state.knowledge }, "motorboy-studio-backup.json");
        printTerminal("Exported motorboy-studio-backup.json", "success");
      }
    } else if (cmd === "status" || cmd === "server") {
      printTerminal(`node: MB-NODE-01 | core: ${state.core}`, "success");
      printTerminal(`network: ${navigator.onLine ? "online" : "offline"} | mode: local-first`);
      printTerminal(`Git provider: ${repositoryVault.gitLoaded ? `${repositoryVault.gitRepositories.length} live repositories` : "not loaded"} | Dropbox: ${repositoryVault.dropboxConnected ? `${repositoryVault.dropboxEntries.length} real files` : "not verified"}`);
      printTerminal(`local sample catalog: ${state.repositories.length} metadata entries (not Git repositories) | shop-ai: ${state.knowledge.length} records`);
      printTerminal("web-console: ready | host-shell: not attached", "warning");
    } else if (cmd === "repos" || cmd === "ls") {
      if (!repositoryVault.gitLoaded) {
        printTerminal("No live Git provider repositories loaded. Connect GitHub/GitLab in 02 / REPOSITORY VAULT and press Refresh.", "warning");
      } else {
        repositoryVault.gitRepositories.forEach((repo) => printTerminal(`${repo.private ? "PRIVATE" : "PUBLIC"} ${repo.fullName} · ${repositoryVault.provider}`));
        printTerminal(`${repositoryVault.gitRepositories.length} live metadata entries · source files remain at Git provider`, "muted");
      }
    } else if (cmd === "categories") {
      Object.entries(CATEGORIES).forEach(([key, category], index) => {
        const count = state.repositories.filter((repo) => repo.category === key).length;
        printTerminal(`0${index + 1}  ${category.name.padEnd(24)} ${category.thai} [${count}]`);
      });
    } else if (cmd === "ai") {
      const action = String(args[0] || "status").toLowerCase();
      if (action === "search") {
        const query = args.slice(1).join(" ");
        if (!query) printTerminal("ใช้: ai search <คำค้น>", "warning");
        else if (!knowledgeReady) printTerminal("Shop AI Database ไม่พร้อมใช้งาน", "error");
        else {
          const results = searchKnowledge(query).slice(0, 5);
          printTerminal(`AI knowledge search: "${query}" — ${results.length} results`, "success");
          if (!results.length) printTerminal("ไม่พบข้อมูล — เพิ่มด้วย ai add หรือหน้า Shop AI Database", "warning");
          results.forEach((record, index) => {
            printTerminal(`${index + 1}. [${record.type}] ${record.title}`);
            printTerminal(`   ${record.content.slice(0, 150)}${record.content.length > 150 ? "…" : ""}`, "muted");
          });
        }
      } else if (action === "add") {
        openKnowledgeDialog();
        printTerminal("เปิดฟอร์มเพิ่มความรู้ใน Shop AI Database", "success");
      } else {
        printTerminal("Shop AI Database / workspace 03", "success");
        printTerminal(`storage: IndexedDB | records: ${state.knowledge.length} | status: ${knowledgeReady ? "ready" : "unavailable"}`);
        printTerminal(`repositories: ${state.repositories.filter((repo) => repo.category === "ai").length} | product records: ${state.knowledge.filter((record) => record.type === "product").length}`);
        printTerminal("retrieval: local keyword search (0 AI quota)", "muted");
      }
    } else if (cmd === "core") {
      const aliases = { antix: "antiX-core", tails: "TailsOS-core", shop: "Shop-AI-Core" };
      const requested = aliases[String(args[0] || "").toLowerCase()];
      if (!requested) printTerminal(`active core: ${state.core} | use: core antix, core tails, core shop`);
      else { setActiveCore(requested, false); printTerminal(`active core changed to ${requested}`, "success"); }
    } else if (cmd === "open" || cmd === "sandbox") {
      const repo = findRepository(args.join(" "));
      if (!repo) printTerminal("ไม่พบ repository — ใช้คำสั่ง repos เพื่อดูรายการ", "error");
      else if (cmd === "open") openRepositoryDetail(repo.id);
      else {
        printTerminal(`Loading safe profile: ${repo.name}`, "success");
        printTerminal(`core: ${repo.core} | category: ${CATEGORIES[repo.category]?.name}`, "muted");
        printTerminal("Sandbox UI profile ready. No host command was executed.", "warning");
        printTerminal("Run 'tools' to use browser-side tools with this profile.", "muted");
      }
    } else if (cmd === "tools") {
      printTerminal("Browser Sandbox Tools / callable core:", "success");
      Object.entries(TOOLS).forEach(([id, tool]) => printTerminal(`  ${id.padEnd(12)} ${tool.name} — ${tool.eyebrow}`));
      [
        ["k-line", "K-Line Interface", "@SMONGROT/SDK READ-ONLY"],
        ["knowledge", "Knowledge Retriever", "SHOP AI / INDEXEDDB"],
        ["javascript", "JavaScript", "QUICKJS WASM ISOLATE"],
        ["typescript", "TypeScript", "SUCRASE + QUICKJS WASM"]
      ].forEach(([id, name, runtime]) => {
        const available = canRunRegistryTool(id) ? "READY" : "UNAVAILABLE";
        printTerminal(`  ${id.padEnd(12)} ${name} — ${runtime} [${available}]`);
      });
      printTerminal("Open: tool <id> | UI: Sandbox Tools / Tool Registry", "muted");
    } else if (cmd === "tool") {
      const id = String(args[0] || "").toLowerCase();
      const tool = TOOLS[id] || REGISTRY_TOOLS[id];
      if (!tool || (!TOOLS[id] && !CORE_REGISTRY_TOOLS.has(id))) {
        printTerminal("ไม่พบเครื่องมือ — ใช้ tools เพื่อดูรายการ", "error");
      } else if (!TOOLS[id] && !canRunRegistryTool(id)) {
        printTerminal(`${tool.name} ยังไม่พร้อมใน runtime นี้`, "error");
      } else {
        printTerminal(`Opening ${tool.name} in browser sandbox`, "success");
        openTool(id);
      }
    } else if (cmd === "export") {
      downloadJSON({ exportedAt: new Date().toISOString(), core: state.core, repositories: state.repositories }, "motorboy-catalog.json");
      printTerminal("Exported motorboy-catalog.json", "success");
    } else if (cmd === "date") {
      printTerminal(new Date().toString());
    } else if (cmd === "whoami") {
      printTerminal("operator @ MB-NODE-01 (local administrator / safe UI)");
    } else if (cmd === "neofetch") {
      [
        "        ▄▄▄▄        operator@mb-node",
        "      ▄██████▄      -----------------",
        "      ██ ▀██ ██     OS: MotorBoy Studio UI",
        `      ██    ██      Core: ${state.core}`,
        "      ▀██████▀      Shell: command-center 2.0 (safe)",
        "        ▀▀▀▀        K-Line: @smongrot/sdk v0.1.3 (read-only)",
        `                    Repos: ${state.repositories.length} · KB: ${state.knowledge.length}`
      ].forEach((line, index) => printTerminal(line, index < 6 ? "success" : ""));
    } else if (cmd === "clear") {
      terminalOutput.replaceChildren();
    } else {
      printTerminal(`command not found: ${command} — พิมพ์ help`, "error");
    }
    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }


  // Read-only deployment runtime probe. It never accepts commands or returns environment values.
  async function checkDeploymentRuntime() {
    const button = $("[data-runtime-inventory-check]");
    const status = $("#deploymentRuntimeStatus");
    const summary = $("#deploymentRuntimeSummary");
    const note = $("#deploymentRuntimeNote");
    button.disabled = true;
    button.textContent = "กำลังตรวจสอบ...";
    status.textContent = "CHECKING";
    status.className = "registry-status planned";
    try {
      const response = await fetch("/api/runtime-inventory", {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "same-origin"
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (data.schemaVersion !== 1 || !data.runtime || !data.capabilities) throw new Error("Invalid inventory response");
      $("#runtimeProvider").textContent = data.provider;
      $("#runtimeName").textContent = `${data.runtime.name} ${data.runtime.majorVersion}`;
      $("#runtimePlatform").textContent = data.runtime.platform;
      $("#runtimeArchitecture").textContent = data.runtime.architecture;
      status.textContent = "RUNTIME AVAILABLE";
      status.className = "registry-status available";
      const isolated = Array.isArray(data.capabilities.isolatedCodeExecution)
        ? data.capabilities.isolatedCodeExecution.join(" + ")
        : "not reported";
      summary.textContent = `ตรวจพบ Node.js Serverless Function และ QuickJS isolate (${isolated}) ไม่ใช่ Shell หรือเครื่อง Server แบบถาวร`;
      note.textContent = `Shell: ไม่เปิดให้แอป · Code isolate: ${isolated} · Binary inventory: ยังไม่ตรวจ · USB/Serial: ไม่รองรับผ่าน Cloud Function`;
    } catch (error) {
      status.textContent = "UNAVAILABLE";
      status.className = "registry-status planned";
      summary.textContent = "ยังตรวจ Runtime ไม่สำเร็จ ตรวจว่า Deployment รองรับ API Function และลองอีกครั้ง";
      note.textContent = error instanceof Error ? error.message : "Runtime probe failed";
    } finally {
      button.disabled = false;
      button.textContent = "ตรวจสอบ Runtime";
    }
  }

  // Tool Registry interactions (search, category filters, and detail selection).
  $("[data-runtime-inventory-check]").addEventListener("click", checkDeploymentRuntime);
  $("#registryRunTool").addEventListener("click", (event) => {
    const id = event.currentTarget.dataset.registryRun;
    if (canRunRegistryTool(id)) openTool(id);
  });
  const registrySearch = $("#registrySearch");
  registrySearch.addEventListener("input", () => {
    registryQuery = registrySearch.value;
    updateRegistry();
  });
  $(".registry-filters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-registry-filter]");
    if (!button) return;
    registryFilter = button.dataset.registryFilter;
    updateRegistry();
  });
  $(".registry-tool-list").addEventListener("click", (event) => {
    selectRegistryTool(event.target.closest("[data-registry-tool]"));
  });
  $(".registry-tool-list").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest("[data-registry-tool]");
    if (!card) return;
    event.preventDefault();
    selectRegistryTool(card);
  });

  // Workbench Quick Launch uses progressive enhancement: without JavaScript the
  // anchors still reach the registry; with JavaScript they select and open the
  // real tool dialog in one step.
  $$("[data-registry-target]").forEach((link) => link.addEventListener("click", (event) => {
    const id = link.dataset.registryTarget;
    const card = $$(".registry-tool[data-registry-tool]").find((item) => item.dataset.registryTool === id);
    if (!card) return;
    registryFilter = "all";
    registryQuery = "";
    registrySearch.value = "";
    selectedRegistryTool = id;
    updateRegistry();
    if (link.hasAttribute("data-registry-launch") && canRunRegistryTool(id)) {
      event.preventDefault();
      scrollToSection("tool-registry");
      openTool(id);
    }
  }));

  // Navigation and filters
  $$("[data-scroll-target]").forEach((button) => button.addEventListener("click", () => scrollToSection(button.dataset.scrollTarget)));
  $$("[data-open-terminal]").forEach((button) => button.addEventListener("click", () => openTerminal()));
  $$("[data-tool]").forEach((button) => button.addEventListener("click", () => openTool(button.dataset.tool)));
  $$("[data-new-knowledge]").forEach((button) => button.addEventListener("click", () => openKnowledgeDialog()));
  $("[data-export-knowledge]").addEventListener("click", exportKnowledge);
  $("[data-import-knowledge]").addEventListener("click", () => $("#knowledgeImportFile").click());
  $("#knowledgeImportFile").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) importKnowledgeFile(file);
  });
  $("#knowledgeSearch").addEventListener("input", (event) => {
    state.knowledgeQuery = event.target.value;
    renderKnowledge();
  });
  $("#knowledgeType").addEventListener("change", (event) => {
    state.knowledgeType = event.target.value;
    renderKnowledge();
  });
  $$("[data-category-card]").forEach((button) => button.addEventListener("click", () => scrollToSection("repositories")));
  $$("[data-category-nav]").forEach((button) => button.addEventListener("click", () => scrollToSection("repositories")));

  $("#resetFilters").addEventListener("click", () => {
    repoSearch.value = "";
    renderRepositories();
  });
  repoSearch.addEventListener("input", renderRepositories);
  repoSort.addEventListener("change", renderRepositories);
  $("#repoProviderSelect").addEventListener("change", (event) => {
    repositoryVault.provider = event.target.value === "gitlab" ? "gitlab" : "github";
    repositoryVault.gitRepositories = [];
    repositoryVault.gitLoaded = false;
    repositoryVault.gitError = "เชื่อมต่อบัญชีและกด Refresh เพื่อดึงรายการ repository จริง";
    $("#connectGitProvider").textContent = `Connect ${repositoryVault.provider === "gitlab" ? "GitLab" : "GitHub"}`;
    setVaultState($("#gitRepositoryState"), "NOT CONNECTED", "unknown");
    $("#gitRepositoryStatus").textContent = repositoryVault.gitError;
    renderRepositories();
    void restoreGitProviderSession();
  });
  $("#connectGitProvider").addEventListener("click", () => {
    const provider = $("#repoProviderSelect").value === "gitlab" ? "gitlab" : "github";
    if (window.MotorBoyGitOAuth?.connect) window.MotorBoyGitOAuth.connect(provider);
    else showToast("Git OAuth module is not ready", true);
  });
  $("#refreshGitRepositories").addEventListener("click", loadGitRepositories);

  $("#dropboxOwnerSignIn").addEventListener("click", async () => {
    try {
      await getDropboxOwnerToken({ promptSignIn: true });
      await refreshDropboxVault();
    } catch (error) {
      showDropboxState("OWNER SIGN-IN REQUIRED", "error", String(error?.message || "Owner sign-in did not complete"));
    }
  });
  $("#dropboxRefresh").addEventListener("click", () => refreshDropboxVault());
  $("#dropboxListRefresh").addEventListener("click", async () => {
    try {
      const token = await getDropboxOwnerToken();
      await refreshDropboxList(token);
      showDropboxState("CONNECTED · APP FOLDER", "connected", "Files refreshed directly from Dropbox · automatic Git sync is not configured.");
    } catch (error) {
      repositoryVault.dropboxReady = false;
      showDropboxState("NOT VERIFIED", "error", String(error?.message || "Dropbox list request failed"));
    }
  });
  $("#dropboxArchiveInput").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    $("#dropboxUploadStatus").textContent = file
      ? `Selected only · ${file.name} (${formatVaultBytes(file.size)}) · confirm at upload time`
      : "ยังไม่มีไฟล์ถูกอัปโหลด · ต้องยืนยันก่อนส่ง archive";
    updateDropboxControls();
  });
  $("#dropboxUploadButton").addEventListener("click", uploadSelectedDropboxArchive);
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "OAUTH_AUTH_SUCCESS" && ["github", "gitlab"].includes(event.data.provider)) {
      if ($("#repoProviderSelect").value === event.data.provider) loadGitRepositories();
    }
  });

  function focusSearch() {
    scrollToSection("repositories");
    setTimeout(() => repoSearch.focus(), 350);
  }
  $("#searchTrigger").addEventListener("click", focusSearch);

  // Shop AI knowledge interactions
  const knowledgeGrid = $("#knowledgeGrid");
  knowledgeGrid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-knowledge-id]");
    if (card) openKnowledgeDialog(card.dataset.knowledgeId);
  });
  knowledgeGrid.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest("[data-knowledge-id]");
    if (card) { event.preventDefault(); openKnowledgeDialog(card.dataset.knowledgeId); }
  });
  $("#knowledgeForm").addEventListener("submit", saveKnowledgeRecord);
  $("#deleteKnowledge").addEventListener("click", deleteKnowledgeRecord);

  // Browser-sandbox tools
  $("#terminalTools").addEventListener("click", openToolsFromConsole);
  toolDialog.addEventListener("submit", (event) => {
    if (event.target.id === "dtcForm") {
      event.preventDefault();
      runDTCLookup();
    } else if (event.target.id === "vinForm") {
      event.preventDefault();
      runVINInspection();
    } else if (event.target.id === "knowledgeSearchForm") {
      event.preventDefault();
      runKnowledgeRetrieval();
    }
  });
  toolDialog.addEventListener("change", (event) => {
    if (event.target.id === "hashFile") runHashFile(event.target.files?.[0]);
    else if (event.target.id === "klineProfileCandidate") renderKLineCandidateDetails();
    else if (event.target.id === "pythonAllowDownloads" && !event.target.checked) {
      pythonArtifacts = [];
      const download = $("[data-python-download]", toolDialog);
      if (download) download.hidden = true;
      const status = $("#pythonStatus", toolDialog);
      if (status) status.textContent = "Download approval cleared · rerun before exporting virtual files";
    }
  });

  document.addEventListener("click", (event) => {
    const usbButton = event.target.closest("[data-hardware-usb]");
    if (usbButton) runUsbInspection(usbButton);

    const bluetoothButton = event.target.closest("[data-hardware-bluetooth]");
    if (bluetoothButton) runBluetoothInspection(bluetoothButton);

    const serialStart = event.target.closest("[data-serial-start]");
    if (serialStart) startHardwareSerial(serialStart.dataset.serialStart, serialStart);

    if (event.target.closest("[data-serial-stop]")) stopHardwareSerial();

    const codeRun = event.target.closest("[data-code-run]");
    if (codeRun) runSandboxedCodeTool(codeRun.dataset.codeRun, codeRun);

    const geminiDevRun = event.target.closest("[data-gemini-dev-run]");
    if (geminiDevRun) runGeminiDevTool(geminiDevRun.dataset.geminiDevRun, geminiDevRun);

    const pythonRun = event.target.closest("[data-python-run]");
    if (pythonRun) runPythonWasmSandbox(pythonRun);

    const pythonDownload = event.target.closest("[data-python-download]");
    if (pythonDownload) downloadPythonArtifacts();

    const klineBtn = event.target.closest("[data-kline-action]");
    if (klineBtn) runKLineAction(klineBtn.dataset.klineAction, klineBtn);

    const termQuick = event.target.closest("[data-terminal-quick]");
    if (termQuick) runCommand(termQuick.dataset.terminalQuick);

    const gitConnect = event.target.closest("[data-git-dialog-connect]");
    if (gitConnect) window.MotorBoyGitOAuth?.connect?.(gitConnect.dataset.gitDialogConnect);

    const gitRepos = event.target.closest("[data-git-dialog-repos]");
    if (gitRepos) {
      const provider = gitRepos.dataset.gitDialogRepos;
      const out = $("#gitDialogOutput", toolDialog);
      if (out) out.value = `กำลังดึงรายการ repository จาก ${provider}…`;
      window.fetch(`/api/git/repos?provider=${encodeURIComponent(provider)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (out) out.value = JSON.stringify(d, null, 2);
          if (d.repos?.[0]?.fullName && $("#gitDialogRepoInput", toolDialog)) {
            $("#gitDialogRepoInput", toolDialog).value = d.repos[0].fullName;
          }
        })
        .catch((err) => { if (out) out.value = String(err?.message || err); });
    }

    const gitInspect = event.target.closest("[data-git-dialog-inspect]");
    if (gitInspect) {
      const provider = gitInspect.dataset.gitDialogInspect;
      const repo = $("#gitDialogRepoInput", toolDialog)?.value.trim() || "";
      const out = $("#gitDialogOutput", toolDialog);
      if (!repo) { if (out) out.value = "กรุณาระบุชื่อ repository เช่น owner/repo"; return; }
      if (out) out.value = `กำลัง inspect ${repo}…`;
      window.fetch(`/api/git/inspect?provider=${encodeURIComponent(provider)}&repo=${encodeURIComponent(repo)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => { if (out) out.value = JSON.stringify(d, null, 2); })
        .catch((err) => { if (out) out.value = String(err?.message || err); });
    }

    const jsonAction = event.target.closest("[data-json-action]");
    if (jsonAction) runJSONTool(jsonAction.dataset.jsonAction);

    const encoderAction = event.target.closest("[data-encoder-action]");
    if (encoderAction) runEncoder(encoderAction.dataset.encoderAction);

    const copyButton = event.target.closest("[data-copy-target]");
    if (copyButton) copyText(document.getElementById(copyButton.dataset.copyTarget)?.value);

    if (event.target.closest("[data-hash-text]")) runHashText();

    if (event.target.closest("[data-vin-example]")) {
      $("#vinInput", toolDialog).value = "1HGCM82633A004352";
      runVINInspection();
    }

    const catalogAction = event.target.closest("[data-catalog-action]");
    if (catalogAction?.dataset.catalogAction === "run") runCatalogHealth();
    if (catalogAction?.dataset.catalogAction === "export") {
      downloadJSON({ exportedAt: new Date().toISOString(), core: state.core, repositories: state.repositories }, "motorboy-catalog.json");
      showToast("Export catalog เป็น JSON แล้ว");
    }
  });

  document.addEventListener("click", (event) => {
    const closeButton = event.target.closest("[data-close-dialog]");
    if (closeButton) closeDialog(closeButton.dataset.closeDialog);

    const exportButton = event.target.closest("[data-export-repo]");
    if (exportButton) {
      const repo = state.repositories.find((item) => item.id === exportButton.dataset.exportRepo);
      if (repo) downloadJSON(repo, `${splitRepoName(repo.name).name}-metadata.json`);
    }

    const sandboxButton = event.target.closest("[data-sandbox-repo]");
    if (sandboxButton) {
      const repo = state.repositories.find((item) => item.id === sandboxButton.dataset.sandboxRepo);
      closeDialog("detailDialog");
      if (repo) openTerminal(`sandbox ${repo.name}`);
    }
  });

  [detailDialog, toolDialog, knowledgeDialog].forEach((dialog) => dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog(dialog.id);
  }));
  toolDialog.addEventListener("close", () => stopHardwareSerial(true));

  // Provider Adapter Foundation — simulated health check only.
  $("#providerAdapterSelect").addEventListener("change", (event) => {
    providerAdapterId = event.target.value;
    providerTested = false;
    $("#providerHealthResult").textContent = "เปลี่ยน Adapter แล้ว · ยังไม่ได้ทดสอบ";
    delete $("#providerHealthResult").dataset.result;
    renderProviderAdapter();
  });
  $("[data-provider-health-check]").addEventListener("click", (event) => {
    runProviderHealthCheck(event.currentTarget);
  });

  // Core, terminal, mobile and system status
  $("#coreSelector").addEventListener("click", () => {
    setActiveCore(CORES[(CORES.indexOf(state.core) + 1) % CORES.length]);
  });
  $("#terminalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const command = terminalInput.value;
    terminalInput.value = "";
    runCommand(command);
  });
  $("#terminalClose").addEventListener("click", closeTerminal);
  $("#terminalMinimize").addEventListener("click", closeTerminal);
  $("#mobileMenu").addEventListener("click", (event) => openSidebar(event.currentTarget));
  $("#mobileTabMenu")?.addEventListener("click", (event) => openSidebar(event.currentTarget));
  $("#sidebarClose").addEventListener("click", () => closeSidebar(true));
  $("#sidebarBackdrop").addEventListener("click", () => closeSidebar(true));

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const isTyping = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      focusSearch();
    } else if (event.key === "/" && !isTyping) {
      event.preventDefault();
      focusSearch();
    } else if (event.key === "Escape") {
      if (document.querySelector("dialog[open]")) return;
      if (terminalDrawer.classList.contains("open")) {
        closeTerminal();
        return;
      }
      closeSidebar(true);
    } else if (event.key === "Tab") {
      if (document.querySelector("dialog[open]")) return;
      if (terminalDrawer.classList.contains("open")) trapTab(terminalDrawer, event);
      else if ($("#sidebar").classList.contains("open")) trapTab($("#sidebar"), event);
    }
  });

  const mobileViewport = window.matchMedia("(max-width: 960px)");
  const closeDrawerForDesktop = (event) => {
    if (!event.matches) closeSidebar(false);
  };
  if (typeof mobileViewport.addEventListener === "function") {
    mobileViewport.addEventListener("change", closeDrawerForDesktop);
  } else if (typeof mobileViewport.addListener === "function") {
    mobileViewport.addListener(closeDrawerForDesktop);
  }

  window.addEventListener("online", updateNetwork);
  window.addEventListener("offline", updateNetwork);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLocalClock();
    else startLocalClock();
  });

  setActiveCore(state.core, false);
  setActiveNavigation("overview");
  updateNetwork();
  startLocalClock();
  $("#year").textContent = new Date().getFullYear();
  renderProviderAdapter();
  updateRegistry();
  render();
  initWorkbenchTraining();
  initKnowledge();
  renderDropboxEntries();
  updateDropboxControls();
  probeDropboxConfiguration();
  void restoreGitProviderSession();

  if (typeof IntersectionObserver === "function" && document.body.dataset.navigationMode !== "single-view") {
    const sectionIds = [...new Set($$(".nav-item[data-scroll-target]").map((item) => item.dataset.scrollTarget))];
    const sections = sectionIds.map((id) => document.getElementById(id)).filter(Boolean);
    if (sections.length) {
      const ratios = new Map();
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => ratios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0));
        const current = [...ratios.entries()].sort((a, b) => b[1] - a[1])[0];
        if (current && current[1] > 0) setActiveNavigation(current[0]);
      }, { rootMargin: "-18% 0px -65% 0px", threshold: [0, 0.1, 0.25, 0.5] });
      sections.forEach((section) => observer.observe(section));
    }
  }

  window.MotorBoyStudioHooks = {
    scrollToSection,
    closeSidebar: () => closeSidebar(true),
    rememberNavigation: (id) => {
      if (id && id !== "console") activeNavigation = id;
    },
    showToast,
    openTool,
    getKnowledge: () => state.knowledge.slice(),
    mergeKnowledge: async (remoteRecords) => {
      if (!Array.isArray(remoteRecords) || !remoteRecords.length || !knowledgeReady) return 0;
      const byId = new Map(state.knowledge.map((rec) => [rec.id, rec]));
      const toPersist = [];
      for (const remote of remoteRecords) {
        if (!remote?.id || !remote?.title || !remote?.content) continue;
        const local = byId.get(remote.id);
        if (!local || (Number(remote.updatedAt) || 0) > (Number(local.updatedAt) || 0)) {
          byId.set(remote.id, remote);
          toPersist.push(remote);
        }
      }
      if (!toPersist.length) return 0;
      await putKnowledgeRecords(toPersist);
      state.knowledge = [...byId.values()].sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
      renderKnowledge();
      return toPersist.length;
    },
    applyWorkbenchProgress: (remoteSteps) => {
      if (typeof workbenchApplyRemote === "function") workbenchApplyRemote(remoteSteps);
    }
  };

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Service worker registration failed", error));
    });
  }
})();
