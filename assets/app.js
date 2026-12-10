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
      description: "ตรวจสุขภาพข้อมูล repository และสถานะที่จัดเก็บในเบราว์เซอร์"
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
    "ai-code": { code: "TB-007", name: "AI Code Assistant", category: "developer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "NOT ENABLED", permissions: "NONE", provider: "Not configured", fallback: "Not configured", description: "ผู้ช่วยวิเคราะห์และอธิบายโค้ด — ยังไม่เชื่อมต่อโมเดล AI", input: { prompt: { type: "string", required: true } }, output: { response: "string", status: "planned" } },
    "api-designer": { code: "TB-008", name: "API Designer", category: "developer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "NOT ENABLED", permissions: "NONE", provider: "Not configured", fallback: "Not configured", description: "ออกแบบ API contract และ endpoint specification — ยังไม่เปิดใช้งาน", input: { specification: { type: "object", required: true } }, output: { openapi: "object", status: "planned" } },
    "security-audit": { code: "TB-009", name: "Security Audit Planner", category: "security", module: "SECURITY LAB", runtime: "NOT CONFIGURED", execution: "PLANNING ONLY", permissions: "NONE", provider: "Not configured", fallback: "Not configured", description: "วางแผนตรวจสอบความปลอดภัยเชิงป้องกัน — ไม่มีการสแกนหรือทดสอบระบบจริง", input: { targetDescription: { type: "string", required: true } }, output: { checklist: "array", status: "planned" } },
    schema: { code: "TB-010", name: "Schema Explorer", category: "data", module: "DATABASE STUDIO", runtime: "NOT CONFIGURED", execution: "NOT ENABLED", permissions: "NONE", provider: "Not configured", fallback: "Not configured", description: "สำรวจโครงสร้าง schema และ metadata — ยังไม่มีการเชื่อมต่อฐานข้อมูล", input: { source: { type: "string", required: true } }, output: { entities: "array", status: "planned" } },
    agent: { code: "TB-011", name: "Agent Orchestrator", category: "ai", module: "AI AGENT HUB", runtime: "NOT CONFIGURED", execution: "PLANNING ONLY", permissions: "NONE", provider: "Not configured", fallback: "Not configured", description: "วางแผนลำดับงานและการประสาน Agent — ยังไม่สั่งทำงานอัตโนมัติ", input: { workflow: { type: "object", required: true } }, output: { plan: "array", status: "planned" } },
    knowledge: { code: "TB-012", name: "Knowledge Retriever", category: "ai", module: "AI AGENT HUB", runtime: "BROWSER INDEXEDDB", execution: "LOCAL KEYWORD RETRIEVAL", permissions: "READ LOCAL SHOP AI DATABASE", provider: "Shop AI Database local keyword index", fallback: "Not assigned", description: "ค้นคืนสินค้า บริการ นโยบาย และ Customer Memory จาก IndexedDB ในเครื่อง — ไม่ใช่ vector search และไม่ส่งข้อมูลออก", input: { query: { type: "string", required: true } }, output: { matches: "array", storage: "IndexedDB" } },
    "git": { code: "TB-013", name: "Git", category: "version-control", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL COMMAND · CONFIRM REMOTE WRITES", permissions: "Repository read/write access; confirm push, merge, delete", provider: "Not configured (Git runtime adapter)", fallback: "Not configured", description: "Inspect status, diff, branches and commits; remote mutations require explicit confirmation — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "gh": { code: "TB-014", name: "GitHub CLI (gh)", category: "version-control", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL COMMAND · CONFIRM REMOTE WRITES", permissions: "GitHub repository scope; confirm PR, merge and release actions", provider: "Not configured (GitHub CLI adapter)", fallback: "Not configured", description: "Plan and inspect GitHub issues, pull requests and workflows; consequential remote changes require confirmation — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "gitlab": { code: "TB-015", name: "GitLab", category: "version-control", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "REMOTE API · CONFIRM EACH WRITE", permissions: "Project-scoped access; no credential storage; confirm remote writes", provider: "Not configured (GitLab adapter)", fallback: "Not configured", description: "Connect GitLab projects and inspect repository metadata after an approved adapter is configured — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "python": { code: "TB-016", name: "Python", category: "programming", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL RUNTIME · SANDBOX REQUIRED", permissions: "Workspace file access only; network disabled by default", provider: "Not configured (Python runtime adapter)", fallback: "Not configured", description: "Run approved Python scripts in an isolated workspace after runtime installation — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "java": { code: "TB-017", name: "Java", category: "programming", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL RUNTIME · SANDBOX REQUIRED", permissions: "Workspace file access only; no unrestricted process or network access", provider: "Not configured (Java runtime adapter)", fallback: "Not configured", description: "Compile and run Java projects in a restricted JDK environment — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "javascript": { code: "TB-018", name: "JavaScript", category: "programming", module: "DEVELOPER LAB", runtime: "QUICKJS WASM ISOLATE", execution: "ALLOWLISTED · 500 MS / 16 MB", permissions: "No host, network, filesystem, timer, or process access", provider: "QuickJS WebAssembly serverless runtime", fallback: "Not configured", description: "รัน JavaScript แบบจำกัดเวลาและหน่วยความจำใน QuickJS isolate ที่แยกจากโฮสต์และเบราว์เซอร์", input: { source: { type: "string", required: true, maxBytes: 20000 } }, output: { result: "JSON value", logs: "string[]", error: "string|null" } },
    "typescript": { code: "TB-019", name: "TypeScript", category: "programming", module: "DEVELOPER LAB", runtime: "SUCRASE + QUICKJS WASM", execution: "TRANSPILE + EXECUTE · NO TYPE CHECK", permissions: "No host, network, filesystem, module resolution, or process access", provider: "Sucrase transpiler + QuickJS WebAssembly", fallback: "Not configured", description: "ตัด type ออกจาก TypeScript แล้วรันใน QuickJS isolate — ไม่ได้ type-check และไม่รองรับ import/module resolution", input: { source: { type: "string", required: true, maxBytes: 20000 } }, output: { result: "JSON value", logs: "string[]", error: "string|null" } },
    "serial-port": { code: "TB-020", name: "Serial Port", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · BROWSER API", execution: "READ-ONLY · USER SELECTS PORT", permissions: "Explicit port selection; no transmit, ECU write, or firmware commands", provider: "Web Serial API (Chromium / secure context)", fallback: "Unavailable when Web Serial or an adapter is absent", description: "เปิดพอร์ตอนุกรมที่ผู้ใช้เลือกและอ่านข้อมูลแบบ real-time โดยไม่ส่งข้อมูลออกไปยังอุปกรณ์", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "ttl": { code: "TB-021", name: "TTL Interface", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · BROWSER API", execution: "READ-ONLY UART MONITOR", permissions: "Explicit adapter selection; verify voltage/pinout; no transmit", provider: "Web Serial API (USB-TTL adapter)", fallback: "Unavailable when Web Serial or an adapter is absent", description: "อ่านข้อมูล UART จากอะแดปเตอร์ USB-TTL ที่ผู้ใช้เลือก ต้องตรวจแรงดันและ pinout ก่อนต่อวงจรจริง", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "k-line": { code: "TB-022", name: "K-Line Interface", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "NOT CONFIGURED", execution: "HARDWARE · SIMULATION ONLY", permissions: "Read-only diagnostic scope; no ECU programming or flashing", provider: "Not configured (K-Line adapter)", fallback: "Not configured", description: "Catalog K-Line communication interface for future safe diagnostic integration — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "ftdi": { code: "TB-023", name: "FTDI Adapter", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · FTDI FILTER", execution: "READ-ONLY · USER SELECTS PORT", permissions: "FTDI vendor filter (0x0403); no transmit or firmware operations", provider: "Web Serial API + FTDI USB-serial adapter", fallback: "Unavailable when Web Serial or an FTDI adapter is absent", description: "เลือกพอร์ต FTDI (USB vendor 0x0403) และอ่านข้อมูลอนุกรมโดยไม่เขียนแฟลชหรือส่งคำสั่ง", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "ch340": { code: "TB-024", name: "CH340 Adapter", category: "serial-hardware", module: "MOTORCYCLE WORKSHOP", runtime: "WEB SERIAL · CH340 FILTER", execution: "READ-ONLY · USER SELECTS PORT", permissions: "WCH vendor filter (0x1A86); no transmit or firmware operations", provider: "Web Serial API + CH340/CH341 USB-serial adapter", fallback: "Unavailable when Web Serial or a CH340 adapter is absent", description: "เลือกพอร์ต CH340/CH341 (USB vendor 0x1A86) และอ่านข้อมูลอนุกรมโดยไม่ส่งคำสั่งหรือแฟลชอุปกรณ์", input: { baudRate: { enum: [9600, 19200, 38400, 57600, 115200] }, access: { enum: ["read"] } }, output: { bytes: "number", text: "string", hex: "string" } },
    "wifi": { code: "TB-025", name: "Wi-Fi", category: "network-transfer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "NETWORK · NOT CONNECTED", permissions: "User-approved network scope; no credential collection", provider: "Not configured (Wi-Fi adapter)", fallback: "Not configured", description: "Display planned Wi-Fi interface and connectivity metadata without changing network settings — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "bluetooth": { code: "TB-026", name: "Bluetooth", category: "network-transfer", module: "DEVELOPER LAB", runtime: "WEB BLUETOOTH · BROWSER API", execution: "READ-ONLY GATT · USER SELECTS DEVICE", permissions: "Explicit device chooser; standard metadata reads only; disconnects after inspection", provider: "Web Bluetooth API (Chromium / secure context)", fallback: "Unavailable when Web Bluetooth or a compatible BLE device is absent", description: "เลือกอุปกรณ์ BLE และอ่านชื่อ รุ่น ผู้ผลิต แบตเตอรี่จาก GATT characteristics มาตรฐาน แล้วตัดการเชื่อมต่อ", input: { namePrefix: { type: "string", required: false, maxLength: 60 } }, output: { device: "object", services: "array", disconnected: "boolean" } },
    "ftp": { code: "TB-027", name: "FTP / SFTP", category: "network-transfer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "NETWORK · NOT CONNECTED", permissions: "Explicit host and path scope; no password storage; confirm uploads/deletes", provider: "Not configured (File transfer adapter)", fallback: "Not configured", description: "Plan scoped file transfers; uploads and deletes require explicit confirmation — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "ssh": { code: "TB-028", name: "SSH", category: "network-transfer", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "REMOTE · NOT CONNECTED", permissions: "Host allowlist and user confirmation; no arbitrary remote command execution", provider: "Not configured (SSH adapter)", fallback: "Not configured", description: "Plan secure remote connectivity and status inspection without enabling remote shell execution — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "adb": { code: "TB-029", name: "Android Debug Bridge (ADB)", category: "device-management", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "DEVICE · NOT CONNECTED", permissions: "Explicit device selection; confirm install, uninstall and data-changing actions", provider: "Not configured (ADB adapter)", fallback: "Not configured", description: "Inspect Android device metadata and prepare safe development workflows after setup — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "vm": { code: "TB-030", name: "Virtual Machine (VM)", category: "device-management", module: "DEVELOPER LAB", runtime: "NOT CONFIGURED", execution: "LOCAL VIRTUALIZATION · NOT CONNECTED", permissions: "Explicit VM selection; confirm start, stop, snapshot and disk changes", provider: "Not configured (Virtualization adapter)", fallback: "Not configured", description: "Catalog virtual machine lifecycle and resource metadata; no VM is started by this registry — ยังไม่มี adapter/runtime ที่เชื่อมต่อจริง", input: { request: { type: "object", required: true }, scope: { type: "string", description: "Explicit user-approved scope" } }, output: { status: "planned", metadata: "object", executionEnabled: false } },
    "usb": { code: "TB-031", name: "USB Device Inspector", category: "device-management", module: "DEVELOPER LAB", runtime: "WEBUSB · BROWSER API", execution: "DESCRIPTOR READ · USER SELECTS DEVICE", permissions: "Explicit device chooser; descriptor metadata only; no control transfers or writes", provider: "WebUSB API (Chromium / secure context)", fallback: "Unavailable when WebUSB is absent or the device is protected", description: "เลือกอุปกรณ์ USB และอ่าน descriptor เช่น vendor, product, serial และ configuration โดยไม่ claim interface หรือส่ง control transfer", input: {}, output: { vendorId: "string", productId: "string", product: "string", configurations: "array" } }
  };

  // Thai operator guides for runnable tools. The Registry keeps the complete
  // metadata catalog; these guides explain the tools that can actually run.
  const TOOL_HELP = Object.freeze({
    dtc: {
      steps: [
        "พิมพ์รหัสดัง 5 หลัก เช่น P0300 (ใช้ตัวพิมพ์เล็กหรือใหญ่ได้)",
        "กด Lookup เพื่อค้นจากพจนานุกรมภายในเครื่อง",
        "อ่านกลุ่มระบบและแนวทางตรวจสอบ แล้วเทียบกับรถคันจริง"
      ],
      example: "tool dtc",
      caution: "พจนานุกรมนี้เป็นข้อมูลเริ่มต้น ไม่ใช่ฐานข้อมูล OEM และไม่ได้เชื่อมต่อรถ"
    },
    vin: {
      steps: [
        "กรอก VIN 17 ตัวอักษร ซึ่งไม่มี I, O หรือ Q",
        "กด Inspect เพื่อตรวจรูปแบบ WMI, ปีรุ่น และ check digit",
        "ใช้ผลเป็นข้อมูลโครงสร้างเท่านั้น ไม่ใช่ประวัติรถ"
      ],
      example: "tool vin",
      caution: "ไม่ยืนยันเจ้าของ ทะเบียน ประวัติอุบัติเหตุ หรือข้อมูลจากหน่วยงานภายนอก และไม่ส่ง VIN ออกจากเครื่อง"
    },
    json: {
      steps: [
        "วาง JSON ในช่อง input",
        "เลือก Format เพื่อจัดบรรทัด, Minify เพื่อบีบ หรือ Validate เพื่อตรวจ syntax",
        "คัดลอกผลลัพธ์จากช่อง output"
      ],
      example: "tool json",
      caution: "ไม่ใช้ eval และไม่อัปโหลด JSON ไปยังเซิร์ฟเวอร์"
    },
    base64: {
      steps: [
        "กรอกข้อความที่ต้องการแปลง",
        "เลือก Base64 encode/decode หรือ URL encode/decode",
        "คัดลอกผลลัพธ์จากช่อง output"
      ],
      example: "tool base64",
      caution: "Encoding ไม่ใช่การเข้ารหัสลับ อย่าใช้ป้องกันรหัสผ่าน โทเคน หรือข้อมูลลับ"
    },
    hash: {
      steps: [
        "กรอกข้อความแล้วกดคำนวณ หรือเลือกไฟล์ไม่เกิน 25 MB",
        "รอค่า SHA-256 ในช่องผลลัพธ์",
        "นำไปเทียบกับค่าจากต้นทางเพื่อตรวจความเหมือนกันของข้อมูล"
      ],
      example: "tool hash",
      caution: "SHA-256 ใช้ตรวจความถูกต้องของข้อมูล ไม่ได้รับรองตัวตนผู้ส่ง"
    },
    catalog: {
      steps: [
        "กด Run health check เพื่อตรวจ repository และข้อมูลในเบราว์เซอร์",
        "อ่านจำนวนรายการที่ซ้ำหรือข้อมูลไม่ครบ",
        "กด Export catalog หากต้องการสำเนา JSON"
      ],
      example: "tool catalog",
      caution: "การตรวจไม่แก้ไขข้อมูล และไฟล์ export มีเฉพาะ metadata ที่เก็บในเครื่อง"
    },
    knowledge: {
      steps: [
        "พิมพ์คำค้น เช่น แบตเตอรี่ หรือ เลขที่บริการ",
        "กด Retrieve เพื่อค้นแบบ keyword ใน Shop AI Database",
        "เพิ่มหรือแก้ข้อมูลได้ที่หน้า Shop AI Database"
      ],
      example: "tool knowledge",
      caution: "ค้นใน IndexedDB ของเบราว์เซอร์นี้เท่านั้น ไม่ใช่ vector search และไม่ส่งข้อมูลออก"
    },
    javascript: {
      steps: [
        "เขียน JavaScript ในช่อง source โดยไม่เกิน 20,000 bytes",
        "กด Run in QuickJS เพื่อรันบน serverless isolate",
        "ดู expression สุดท้าย, console log และ error ในช่องผลลัพธ์"
      ],
      example: "tool javascript",
      caution: "ต้องมี /api/tools/execute; จำกัด 500 ms / 16 MB; ไม่มี host, network, filesystem, process หรือ timer"
    },
    typescript: {
      steps: [
        "เขียน TypeScript ในช่อง source โดยไม่เกิน 20,000 bytes",
        "กด Transpile & run เพื่อให้ Sucrase ตัด type แล้วรันใน QuickJS",
        "ดู expression สุดท้ายและ console log ในช่องผลลัพธ์"
      ],
      example: "tool typescript",
      caution: "ไม่ type-check และไม่ resolve import; ต้องมี API และใช้ข้อจำกัดเดียวกับ JavaScript"
    },
    usb: {
      steps: [
        "เปิดด้วย Chromium ที่รองรับ WebUSB ผ่าน HTTPS หรือ localhost",
        "กด Select USB device และเลือกอุปกรณ์ใน browser chooser",
        "อ่าน descriptor ที่แสดงโดยไม่ claim interface"
      ],
      example: "tool usb --help",
      caution: "อ่าน descriptor เท่านั้น ไม่ control transfer, เขียนข้อมูล หรือแฟลชอุปกรณ์"
    },
    "serial-port": {
      steps: [
        "เลือก baud rate ให้ตรงกับอุปกรณ์",
        "กด Select port & read และเลือกพอร์ตใน browser chooser",
        "อ่านข้อมูลที่เข้ามา แล้วกด Stop เมื่อเสร็จ"
      ],
      example: "tool serial-port --help",
      caution: "ต้องมีไดรเวอร์ OS และ Web Serial; อ่านอย่างเดียว ไม่ transmit หรือเขียน ECU"
    },
    ttl: {
      steps: [
        "ตรวจแรงดันและ pinout ของ USB-TTL ก่อนต่อวงจร",
        "เลือก baud rate แล้วกด Select port & read",
        "เลือกอะแดปเตอร์และอ่านข้อมูล UART"
      ],
      example: "tool ttl --help",
      caution: "แรงดันหรือ pinout ที่ผิดอาจทำให้อุปกรณ์เสียหาย; เครื่องมือไม่ transmit"
    },
    ftdi: {
      steps: [
        "เลือก baud rate แล้วกด Select port & read",
        "เลือกพอร์ต FTDI vendor ID 0x0403 ใน browser chooser",
        "อ่านข้อมูลอนุกรมและกด Stop เมื่อเสร็จ"
      ],
      example: "tool ftdi --help",
      caution: "ตัวกรอง vendor ไม่ได้รับรองว่าเป็นอุปกรณ์ที่ถูกต้อง ไม่เขียน firmware หรือแฟลช"
    },
    ch340: {
      steps: [
        "ติดตั้งไดรเวอร์ CH340/CH341 ในระบบปฏิบัติการ",
        "เลือก baud rate แล้วกด Select port & read",
        "เลือกพอร์ต WCH vendor ID 0x1A86 และอ่านข้อมูล"
      ],
      example: "tool ch340 --help",
      caution: "ต้องมีไดรเวอร์และตรวจสอบอุปกรณ์จริง ไม่เขียน firmware หรือแฟลช"
    },
    bluetooth: {
      steps: [
        "ใส่ name prefix หากต้องการกรองชื่อ หรือเว้นว่างเพื่อเปิด chooser ทั้งหมด",
        "กด Select BLE device และเลือกอุปกรณ์",
        "อ่าน GATT metadata มาตรฐานแล้วระบบจะตัดการเชื่อมต่อ"
      ],
      example: "tool bluetooth --help",
      caution: "ต้องมี Web Bluetooth และอุปกรณ์ต้องอนุญาตการอ่าน ไม่มีการเขียน characteristic"
    }
  });

  const CORE_REGISTRY_TOOLS = new Set([
    "dtc", "vin", "json", "base64", "hash", "catalog",
    "knowledge", "javascript", "typescript"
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
    if (id === "knowledge") {
      // Until IndexedDB initialization settles, expose the browser capability;
      // the tool still refuses to run until the database actually opened.
      return knowledgeResolved ? knowledgeReady : "indexedDB" in window;
    }
    return RUNNABLE_REGISTRY_TOOLS.has(id);
  }

  const now = Date.now();
  const seedRepositories = [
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
    return seedRepositories;
  }

  function saveRepositories() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.repositories));
    } catch (error) {
      showToast("เบราว์เซอร์ไม่อนุญาตให้บันทึกข้อมูล", true);
    }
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
  const repoDialog = $("#repoDialog");
  const detailDialog = $("#detailDialog");
  const toolDialog = $("#toolDialog");
  const knowledgeDialog = $("#knowledgeDialog");
  const terminalDrawer = $("#terminalDrawer");
  const terminalOutput = $("#terminalOutput");
  const terminalInput = $("#terminalInput");
  const mainShell = $("#main-content");
  let toastTimer;
  let terminalBooted = false;
  let terminalReturnFocus = null;
  let terminalReturnNavigation = "overview";
  let activeNavigation = "overview";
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

  function filteredRepositories() {
    const query = state.query.trim().toLowerCase();
    const filtered = state.repositories.filter((repo) => {
      const categoryMatch = state.filter === "all" || repo.category === state.filter || (state.filter === "offline" && repo.offline);
      const haystack = [repo.name, repo.description, repo.subcategory, repo.language, CATEGORIES[repo.category]?.name].join(" ").toLowerCase();
      return categoryMatch && (!query || haystack.includes(query));
    });

    return filtered.sort((a, b) => {
      if (state.sort === "name") return a.name.localeCompare(b.name);
      if (state.sort === "category") return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
      return Number(b.updatedAt) - Number(a.updatedAt);
    });
  }

  function renderStats() {
    $("#statRepos").textContent = String(state.repositories.length).padStart(2, "0");
    $("#statOffline").textContent = String(state.repositories.filter((repo) => repo.offline).length).padStart(2, "0");
    $("#navRepoCount").textContent = state.repositories.length;
    $("#repoHeadingCount").textContent = state.repositories.length;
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
    const category = CATEGORIES[repo.category] || CATEGORIES.developer;
    const name = splitRepoName(repo.name);
    return `
      <article class="repo-card" data-repo-id="${escapeHTML(repo.id)}" tabindex="0" role="button" aria-label="เปิด ${escapeHTML(repo.name)}">
        <div class="repo-card-top">
          <span class="repo-type-icon ${escapeHTML(repo.category)}">${icon(category.icon)}</span>
          <span class="repo-title"><span>${escapeHTML(name.owner)}/</span><strong>${escapeHTML(name.name)}</strong></span>
          <span class="visibility">${repo.private ? icon("lock") : ""}${repo.private ? "PRIVATE" : "PUBLIC"}</span>
        </div>
        <p class="repo-description">${escapeHTML(repo.description)}</p>
        <div class="repo-tags">
          <span>${escapeHTML(repo.subcategory)}</span>
          <span>${escapeHTML(repo.language)}</span>
          ${repo.offline ? `<span class="offline-tag">OFFLINE READY</span>` : ""}
        </div>
        <div class="repo-meta">
          <span>${icon("branch")} ${escapeHTML(repo.branch)}</span>
          <span>${icon("folder")} ${escapeHTML(repo.size)}</span>
          <span class="updated">${escapeHTML(timeAgo(repo.updatedAt))}</span>
        </div>
      </article>`;
  }

  function renderRepositories() {
    const repositories = filteredRepositories();
    repoGrid.innerHTML = repositories.map(repositoryCard).join("");
    repoGrid.hidden = repositories.length === 0;
    emptyState.hidden = repositories.length !== 0;

    $$("[data-filter]").forEach((button) => {
      button.classList.toggle("active", button.dataset.filter === state.filter);
    });
    renderStats();
  }

  function render() {
    renderStats();
    renderRepositories();
  }

  function setFilter(filter) {
    state.filter = filter;
    renderRepositories();
  }

  function setActiveNavigation(id) {
    if (id && id !== "console") activeNavigation = id;
    $$(".nav-item").forEach((item) => {
      const active = item.dataset.scrollTarget === id || (id === "console" && item.hasAttribute("data-open-terminal"));
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
    });
  }

  function scrollToSection(id) {
    const sidebar = $("#sidebar");
    const sidebarWasOpen = sidebar.classList.contains("open");
    const mobileNavigation = sidebarWasOpen && window.matchMedia("(max-width: 960px)").matches;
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

  function openSidebar() {
    const sidebar = $("#sidebar");
    sidebar.classList.add("open");
    $("#sidebarBackdrop").classList.add("show");
    $("#mobileMenu").setAttribute("aria-expanded", "true");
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
    syncMainInert();
    if (restoreFocus && window.matchMedia("(max-width: 960px)").matches) $("#mobileMenu").focus();
  }

  function updateSubcategories() {
    const category = $("#repoCategory").value;
    $("#repoSubcategory").innerHTML = CATEGORIES[category].subcategories
      .map((subcategory) => `<option value="${escapeHTML(subcategory)}">${escapeHTML(subcategory)}</option>`)
      .join("");
  }

  function openRepositoryDialog() {
    closeTerminal();
    updateSubcategories();
    if (typeof repoDialog.showModal === "function") repoDialog.showModal();
    else repoDialog.setAttribute("open", "");
    setTimeout(() => $("#repoName").focus(), 50);
  }

  function closeDialog(id) {
    const dialog = document.getElementById(id);
    if (!dialog) return;
    if (id === "toolDialog") stopHardwareSerial(true);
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
          <div><small>STORAGE</small><strong>Browser catalog</strong></div>
        </div>
        <div class="dialog-note">${icon("shield")}<span>นี่คือ metadata ตัวอย่างใน local catalog ไม่ได้เชื่อม repository, AI index หรือ sandbox จริง</span></div>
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

  // Provider Adapter Foundation — local mock contract only; no network or credentials.
  const PROVIDER_ADAPTERS = Object.freeze({
    "mock-local": Object.freeze({
      id: "mock-local",
      name: "Local Mock Provider",
      mode: "SIMULATED",
      capabilities: Object.freeze(["CHAT", "STREAMING SIMULATION", "TOOL CALL SIMULATION"]),
      async healthCheck() {
        return { ok: true, status: "MOCK READY", detail: "Local adapter contract responded; no external request was made." };
      }
    })
  });
  let providerAdapterId = "mock-local";
  let providerTested = false;

  function renderProviderAdapter() {
    const adapter = PROVIDER_ADAPTERS[providerAdapterId];
    if (!adapter) return;
    $("#providerAdapterTitle").textContent = adapter.name;
    $("#providerAdapterState").textContent = providerTested ? "MOCK HEALTHY" : "MOCK READY";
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
    result.textContent = "กำลังตรวจ Mock Adapter ภายในเครื่อง";
    try {
      const health = await adapter.healthCheck();
      providerTested = health.ok;
      $("#providerAdapterState").textContent = health.ok ? "MOCK HEALTHY" : health.status;
      result.textContent = health.ok
        ? "ผ่าน · Mock Adapter ตอบกลับ · ไม่มีการเชื่อมต่อเครือข่าย"
        : "ไม่ผ่าน · Mock Adapter ไม่พร้อม";
      result.dataset.result = health.ok ? "success" : "error";
    } catch (error) {
      providerTested = false;
      $("#providerAdapterState").textContent = "MOCK ERROR";
      result.textContent = "ทดสอบไม่สำเร็จ · " + String(error.message || error);
      result.dataset.result = "error";
    } finally {
      button.disabled = false;
      button.textContent = "ทดสอบ Mock Adapter";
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
        : id === "knowledge" ? "Retrieve knowledge"
          : hardwareApi ? "Select device / connect" : "เปิดเครื่องมือ"
      : hardwareApi ? "BROWSER API UNAVAILABLE" : "RUNTIME UNAVAILABLE";
    $("#registryRunStatus").textContent = runnable
      ? id === "javascript" || id === "typescript"
        ? "Calls the allowlisted serverless isolate; no arbitrary host command is exposed"
        : hardwareApi
          ? "Requires a user gesture and explicit device chooser; access is read-only"
          : "Callable through the verified browser/local runtime"
      : hardwareApi
        ? `Fail-closed: ${hardwareApi} is not available in this browser or context`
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
      if (HARDWARE_TOOL_API[id]) {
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
        <div class="tool-result" id="catalogResult">กำลังตรวจ catalog…</div>`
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
      catalog: "การตรวจนี้ไม่แก้ไขข้อมูล การ Export เป็นไฟล์ JSON ที่คุณเลือกบันทึกเอง"
    };
    $("#toolContent").innerHTML = `<div class="tool-wrap">${toolHeader(id)}${templates[id]}<div class="dialog-note">${icon("shield")}<span>${escapeHTML(notes[id])}</span></div></div>`;
    if (typeof toolDialog.showModal === "function") toolDialog.showModal();
    else toolDialog.setAttribute("open", "");
    if (id === "hash") runHashText();
    if (id === "catalog") runCatalogHealth();
    setTimeout(() => $(".tool-wrap input:not([type=file]), .tool-wrap textarea:not([readonly])", toolDialog)?.focus(), 60);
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
      terminalReturnNavigation = activeNavigation;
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

  function toolEntry(id) {
    return TOOLS[id] || REGISTRY_TOOLS[id] || null;
  }

  function toolAvailability(id) {
    if (!toolEntry(id)) return "UNKNOWN";
    if (TOOLS[id] || canRunRegistryTool(id)) return "AVAILABLE";
    if (HARDWARE_TOOL_API[id]) return "UNAVAILABLE";
    return REGISTRY_TOOLS[id].runtime === "NOT CONFIGURED" ? "PLANNED" : "UNAVAILABLE";
  }

  function describeToolInput(input) {
    const entries = Object.entries(input || {});
    if (!entries.length) return "ไม่มีพารามิเตอร์";
    return entries.map(([name, rawSchema]) => {
      const schema = rawSchema && typeof rawSchema === "object" ? rawSchema : {};
      const type = schema.type || (Array.isArray(schema.enum) ? "enum" : "value");
      const options = Array.isArray(schema.enum) ? ` (${schema.enum.join(" | ")})` : "";
      return `${name}${schema.required ? " *" : ""}: ${type}${options}`;
    }).join(", ");
  }

  function printToolGuide(id) {
    const tool = toolEntry(id);
    if (!tool) {
      printTerminal(`ไม่พบเครื่องมือ: ${id || "(ไม่ระบุ id)"} — ใช้ tools help เพื่อดูรายการ`, "error");
      return;
    }
    const guide = TOOL_HELP[id];
    const registry = REGISTRY_TOOLS[id];
    const availability = toolAvailability(id);
    printTerminal(`── ${tool.name} (${id}) ──`, "success");
    printTerminal(registry?.description || tool.description);
    printTerminal(`สถานะ: ${availability} | Runtime: ${tool.runtime || "BROWSER"} | Execution: ${tool.execution || "LOCAL ONLY"}`);
    printTerminal(`สิทธิ์: ${tool.permissions || "NONE"}`);
    printTerminal(`วิธีเปิด: tool ${id}${availability === "AVAILABLE" ? "" : " (ยังไม่พร้อมใน runtime นี้)"}`);
    printTerminal(`อินพุต: ${describeToolInput(registry?.input)}`);
    if (guide) {
      printTerminal("วิธีใช้:", "success");
      guide.steps.forEach((step, index) => printTerminal(`  ${index + 1}. ${step}`));
      printTerminal(`ตัวอย่าง: ${guide.example}`, "muted");
      printTerminal(`ข้อจำกัด: ${guide.caution}`, "warning");
    } else {
      printTerminal("วิธีใช้: ดูรายละเอียดและ schema ใน Tool Registry; รายการนี้เป็น metadata จนกว่าจะมี runtime จริง", "muted");
      printTerminal(`ข้อจำกัด: ${tool.fallback || "Fail-closed — ยังไม่เปิดให้รัน"}`, "warning");
    }
    printTerminal("กลับไปดูเครื่องมือทั้งหมด: tools help", "muted");
  }

  function printToolsHelp() {
    printTerminal("Tools Help / คู่มือเครื่องมือภาษาไทย", "success");
    printTerminal("ใช้ tools เพื่อดูเครื่องมือหลัก, tools help เพื่อดู Registry ทั้งหมด");
    printTerminal("ใช้ tool <id> เพื่อเปิด, tool <id> --help เพื่อดูวิธีใช้/สิทธิ์/ข้อจำกัด");
    printTerminal("ใช้ tool help <id> หรือ help tools ได้เช่นกัน");
    printTerminal("สถานะ: AVAILABLE = เรียกใช้ได้, UNAVAILABLE = เบราว์เซอร์/อุปกรณ์ไม่พร้อม, PLANNED = ยังไม่มี runtime", "muted");
    Object.entries(REGISTRY_TOOLS).forEach(([id, tool]) => {
      printTerminal(`  ${id.padEnd(16)} ${tool.name} [${toolAvailability(id)}]`);
    });
    printTerminal("ตัวอย่าง: tool json --help · tool javascript --help · tool usb --help", "success");
  }

  function printCommandHelp() {
    [
      "Available safe commands / คำสั่งที่ปลอดภัย:",
      "  help [tools|<id>]         คู่มือคำสั่ง หรือคู่มือเครื่องมือ",
      "  status                    แสดงสถานะโหนดและเครือข่าย",
      "  repos | ls                แสดง repository ทั้งหมด",
      "  categories                แสดง 3 หมวดหมู่หลัก",
      "  ai status                 สถานะ Shop AI Database",
      "  ai search <คำค้น>         ค้นความรู้ในเครื่อง",
      "  ai add                    เพิ่มความรู้ใหม่",
      "  core [antix|tails|shop]    เปลี่ยน Core profile",
      "  open <repository>         เปิดรายละเอียด repository",
      "  sandbox <repository>      เปิด safe sandbox profile",
      "  tools                     แสดงเครื่องมือที่รันได้จริง",
      "  tools help                คู่มือเครื่องมือทั้งหมดใน Registry",
      "  tool <id>                 เปิดเครื่องมือ เช่น tool json",
      "  tool <id> --help          วิธีใช้ สิทธิ์ และข้อจำกัดของเครื่องมือ",
      "  export                    ส่งออก catalog เป็น JSON",
      "  neofetch | date           ข้อมูลระบบและเวลา",
      "  clear                     ล้างหน้าจอ",
      "หมายเหตุ: นี่คือ safe UI preview ไม่ใช่ host shell; ทุกคำสั่งรันในเบราว์เซอร์"
    ].forEach((line) => printTerminal(line, line.endsWith(":") ? "success" : ""));
  }

  function runCommand(rawCommand) {
    const raw = String(rawCommand || "").trim();
    if (!raw) return;
    printTerminal(`operator@mb-node:~$ ${raw}`, "command");
    const [command, ...args] = raw.split(/\s+/);
    const cmd = command.toLowerCase();

    if (cmd === "help") {
      const topic = String(args[0] || "").toLowerCase();
      if (topic === "tools") {
        printToolsHelp();
      } else if (topic === "tool") {
        const id = String(args[1] || "").toLowerCase();
        if (id) printToolGuide(id);
        else printToolsHelp();
      } else if (topic && toolEntry(topic)) {
        printToolGuide(topic);
      } else if (topic) {
        printTerminal(`ไม่พบหัวข้อ help: ${topic} — ใช้ help หรือ help tools`, "warning");
      } else {
        printCommandHelp();
      }
    } else if (cmd === "status" || cmd === "server") {
      printTerminal(`node: MB-NODE-01 | core: ${state.core}`, "success");
      printTerminal(`network: ${navigator.onLine ? "online" : "offline"} | mode: local-first`);
      printTerminal(`catalog: ${state.repositories.length} repositories | shop-ai: workspace 03`);
      printTerminal("web-console: ready | host-shell: not attached", "warning");
    } else if (cmd === "repos" || cmd === "ls") {
      state.repositories.forEach((repo) => printTerminal(`${repo.offline ? "●" : "○"} ${repo.name.padEnd(38)} ${CATEGORIES[repo.category]?.name || repo.category}`));
      printTerminal("● = offline ready · ○ = online metadata", "muted");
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
        printTerminal("retrieval: local keyword search | vector-index: not connected", "warning");
        printTerminal("ai-runtime: not connected | no data leaves this browser", "warning");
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
      const action = String(args[0] || "").toLowerCase();
      if (action === "help" || action === "--help" || action === "-h") {
        printToolsHelp();
      } else if (action && toolEntry(action)) {
        printToolGuide(action);
      } else if (action) {
        printTerminal(`ไม่พบเครื่องมือ: ${action} — ใช้ tools help เพื่อดูรายการ`, "error");
      } else {
        printTerminal("Browser Sandbox Tools / callable core:", "success");
        Object.entries(TOOLS).forEach(([id, tool]) => printTerminal(`  ${id.padEnd(12)} ${tool.name} — ${tool.eyebrow}`));
        [
          ["knowledge", "Knowledge Retriever", "SHOP AI / INDEXEDDB"],
          ["javascript", "JavaScript", "QUICKJS WASM ISOLATE"],
          ["typescript", "TypeScript", "SUCRASE + QUICKJS WASM"]
        ].forEach(([id, name, runtime]) => {
          const available = canRunRegistryTool(id) ? "READY" : "UNAVAILABLE";
          printTerminal(`  ${id.padEnd(12)} ${name} — ${runtime} [${available}]`);
        });
        printTerminal("Open: tool <id> | Help: tools help | UI: Sandbox Tools / Tool Registry", "muted");
      }
    } else if (cmd === "tool") {
      const requested = String(args[0] || "").toLowerCase();
      const helpRequested = args.slice(1).some((arg) => ["help", "--help", "-h"].includes(String(arg).toLowerCase()));
      if (requested === "help" || requested === "--help" || requested === "-h") {
        const id = String(args[1] || "").toLowerCase();
        if (id) printToolGuide(id);
        else printToolsHelp();
      } else if (helpRequested) {
        printToolGuide(requested);
      } else {
        const id = requested;
        const tool = toolEntry(id);
        if (!tool) {
          printTerminal("ไม่พบเครื่องมือ — ใช้ tools help เพื่อดูรายการ", "error");
        } else if (!TOOLS[id] && !canRunRegistryTool(id)) {
          printTerminal(`${tool.name} ยังไม่พร้อมใน runtime นี้ — ดูวิธีใช้: tool ${id} --help`, "error");
        } else {
          printTerminal(`Opening ${tool.name} in browser sandbox`, "success");
          openTool(id);
        }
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
        "      ▀██████▀      Shell: safe-console 1.0",
        "        ▀▀▀▀        Mode: local-first / offline-ready",
        `                    Repos: ${state.repositories.length}`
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
  $$("[data-new-repo]").forEach((button) => button.addEventListener("click", openRepositoryDialog));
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
  $$("[data-category-card]").forEach((button) => button.addEventListener("click", () => {
    setFilter(button.dataset.categoryCard);
    scrollToSection("repositories");
  }));
  $$("[data-category-nav]").forEach((button) => button.addEventListener("click", () => {
    setFilter(button.dataset.categoryNav);
    scrollToSection("repositories");
  }));
  $$("[data-filter]").forEach((button) => button.addEventListener("click", () => setFilter(button.dataset.filter)));

  $("#resetFilters").addEventListener("click", () => {
    state.query = "";
    state.filter = "all";
    repoSearch.value = "";
    renderRepositories();
  });
  repoSearch.addEventListener("input", () => { state.query = repoSearch.value; renderRepositories(); });
  repoSort.addEventListener("change", () => { state.sort = repoSort.value; renderRepositories(); });

  function focusSearch() {
    scrollToSection("repositories");
    setTimeout(() => repoSearch.focus(), 350);
  }
  $("#searchTrigger").addEventListener("click", focusSearch);

  // Repository interactions
  repoGrid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-repo-id]");
    if (card) openRepositoryDetail(card.dataset.repoId);
  });
  repoGrid.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest("[data-repo-id]");
    if (card) { event.preventDefault(); openRepositoryDetail(card.dataset.repoId); }
  });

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
  });

  $("#repoCategory").addEventListener("change", updateSubcategories);
  $("#repoForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const slug = String(data.get("name") || "").trim();
    const fullName = `operator/${slug}`;
    if (state.repositories.some((repo) => repo.name.toLowerCase() === fullName.toLowerCase())) {
      showToast("มี repository ชื่อนี้อยู่แล้ว", true);
      return;
    }
    const category = String(data.get("category"));
    const language = category === "workshop" ? "TypeScript" : category === "ai" ? "Python" : "JavaScript";
    state.repositories.unshift({
      id: `repo-${Date.now().toString(36)}`,
      name: fullName,
      description: String(data.get("description") || "").trim() || "Local repository metadata — ยังไม่ได้เชื่อมต่อ Git",
      category,
      subcategory: String(data.get("subcategory")),
      language,
      branch: String(data.get("branch") || "main"),
      files: 1,
      size: "12 KB",
      updatedAt: Date.now(),
      offline: data.get("offline") === "on",
      private: data.get("private") === "on",
      core: String(data.get("core"))
    });
    saveRepositories();
    state.filter = "all";
    state.query = "";
    repoSearch.value = "";
    render();
    closeDialog("repoDialog");
    form.reset();
    scrollToSection("repositories");
    showToast(`เพิ่ม ${fullName} ใน local catalog แล้ว`);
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

  [repoDialog, detailDialog, toolDialog, knowledgeDialog].forEach((dialog) => dialog.addEventListener("click", (event) => {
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
  $("#mobileMenu").addEventListener("click", openSidebar);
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
  updateSubcategories();
  renderProviderAdapter();
  updateRegistry();
  render();
  initKnowledge();

  if (typeof IntersectionObserver === "function") {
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

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Service worker registration failed", error));
    });
  }
})();