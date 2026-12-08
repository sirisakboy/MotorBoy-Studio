const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { TextEncoder, TextDecoder } = require("node:util");
const { JSDOM } = require("jsdom");
const { IDBFactory } = require("fake-indexeddb");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const APP = fs.readFileSync(path.join(ROOT, "assets/app.js"), "utf8");

function harness(options = {}) {
  const dom = new JSDOM(HTML, {
    url: "https://motorboy.test/",
    runScripts: "outside-only",
    pretendToBeVisual: true
  });
  const { window } = dom;
  const indexedDB = options.indexedDB || new IDBFactory();
  window.indexedDB = indexedDB;
  window.TextEncoder = TextEncoder;
  window.TextDecoder = TextDecoder;
  if (!window.File.prototype.arrayBuffer) {
    window.File.prototype.arrayBuffer = function arrayBuffer() {
      return new Promise((resolve, reject) => {
        const reader = new window.FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  }
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.document.execCommand = () => true;
  window.URL.createObjectURL = () => "blob:motorboy-test";
  window.URL.revokeObjectURL = () => {};
  if (options.repositories) {
    window.localStorage.setItem("motorboy.studio.catalog.v1", JSON.stringify(options.repositories));
  }
  if (options.core) window.localStorage.setItem("motorboy.studio.core.v1", options.core);
  window.eval(APP);
  return {
    dom,
    window,
    indexedDB,
    document: window.document,
    click(selector) { window.document.querySelector(selector).click(); },
    close() { window.close(); }
  };
}

function setValue(window, selector, value) {
  const element = window.document.querySelector(selector);
  element.value = value;
  element.dispatchEvent(new window.Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
}

function submit(window, selector) {
  window.document.querySelector(selector).dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
}

async function waitFor(check, message = "condition") {
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Timed out waiting for ${message}`);
}

test("initial shell renders three workspaces, nine repositories, and six sandbox tools", () => {
  const app = harness();
  try {
    assert.equal(app.document.querySelectorAll(".repo-card").length, 9);
    assert.equal(app.document.querySelectorAll(".category-card").length, 3);
    assert.equal(app.document.querySelectorAll("[data-tool]").length, 6);
    assert.equal(app.document.querySelector("#statRepos").textContent, "09");
    assert.equal(app.document.querySelector("#statOffline").textContent, "07");
    assert.equal(app.document.querySelector("#navToolCount").textContent, "06");
    assert.equal(app.document.querySelector("#activeCore").textContent, "antiX-core");
    assert.match(app.document.querySelector("#systemRuntime").textContent, /6 tools ready/);
    const scripts = Array.from(app.document.scripts).filter((script) => script.src);
    assert.ok(scripts.every((script) => script.src.startsWith("https://motorboy.test/")));
  } finally {
    app.close();
  }
});

test("search, category filters, offline filter, sorting, and reset work together", () => {
  const app = harness();
  try {
    setValue(app.window, "#repoSearch", "ecu");
    assert.equal(app.document.querySelectorAll(".repo-card").length, 1);
    assert.equal(app.document.querySelector(".repo-card").dataset.repoId, "ecu-diagnostic-suite");

    app.click("#resetFilters");
    app.click('[data-filter="ai"]');
    assert.equal(app.document.querySelectorAll(".repo-card").length, 3);
    assert.ok(Array.from(app.document.querySelectorAll(".repo-card")).every((card) => card.querySelector(".repo-type-icon.ai")));

    app.click('[data-filter="offline"]');
    assert.equal(app.document.querySelectorAll(".repo-card").length, 7);

    app.click('[data-filter="all"]');
    app.document.querySelector("#repoSort").value = "name";
    app.document.querySelector("#repoSort").dispatchEvent(new app.window.Event("change", { bubbles: true }));
    const names = Array.from(app.document.querySelectorAll(".repo-title strong"), (node) => node.textContent);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  } finally {
    app.close();
  }
});

test("adding a repository persists metadata and survives a fresh app instance", () => {
  const app = harness();
  try {
    app.click("[data-new-repo]");
    assert.ok(app.document.querySelector("#repoDialog").hasAttribute("open"));
    setValue(app.window, "#repoName", "battery-health-ai");
    setValue(app.window, "#repoDescription", "ตรวจสุขภาพแบตเตอรี่และคาดการณ์อายุการใช้งาน");
    app.document.querySelector("#repoCategory").value = "ai";
    app.document.querySelector("#repoCategory").dispatchEvent(new app.window.Event("change", { bubbles: true }));
    app.document.querySelector("#repoCore").value = "Shop-AI-Core";
    submit(app.window, "#repoForm");
    assert.equal(app.document.querySelectorAll(".repo-card").length, 10);
    assert.equal(app.document.querySelector("#statRepos").textContent, "10");
    assert.match(app.document.querySelector("#repoGrid").textContent, /battery-health-ai/);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.catalog.v1"));
    assert.equal(saved.length, 10);
    assert.equal(saved[0].category, "ai");

    const reloaded = harness({ repositories: saved });
    try {
      assert.equal(reloaded.document.querySelectorAll(".repo-card").length, 10);
      assert.match(reloaded.document.querySelector("#repoGrid").textContent, /battery-health-ai/);
    } finally {
      reloaded.close();
    }

    submit(app.window, "#repoForm");
    setValue(app.window, "#repoName", "battery-health-ai");
    submit(app.window, "#repoForm");
    assert.match(app.document.querySelector("#toast").textContent, /มี repository ชื่อนี้อยู่แล้ว/);
  } finally {
    app.close();
  }
});

test("repository details, core switching, and safe console operations work", () => {
  const app = harness();
  try {
    app.click('[data-repo-id="workshop-os"]');
    assert.ok(app.document.querySelector("#detailDialog").hasAttribute("open"));
    assert.match(app.document.querySelector("#detailContent").textContent, /Workshop Operations/);
    assert.ok(app.document.querySelector("[data-export-repo]"));

    app.click("#coreSelector");
    assert.equal(app.document.querySelector("#activeCore").textContent, "TailsOS-core");
    assert.equal(app.window.localStorage.getItem("motorboy.studio.core.v1"), "TailsOS-core");

    app.click("[data-open-terminal]");
    assert.ok(app.document.querySelector("#terminalDrawer").classList.contains("open"));
    for (const command of ["help", "status", "repos", "categories", "ai status", "tools", "sandbox devbox-toolset"]) {
      setValue(app.window, "#terminalInput", command);
      submit(app.window, "#terminalForm");
    }
    const output = app.document.querySelector("#terminalOutput").textContent;
    assert.match(output, /catalog: 9 repositories/);
    assert.match(output, /Browser Sandbox Tools/);
    assert.match(output, /No host command was executed/);

    app.click("#terminalTools");
    assert.equal(app.document.querySelector("#terminalDrawer").classList.contains("open"), false);
  } finally {
    app.close();
  }
});

test("terminal prints untrusted input as text, not executable HTML", () => {
  const app = harness();
  try {
    app.click("[data-open-terminal]");
    setValue(app.window, "#terminalInput", '<img src=x onerror="window.pwned=true">');
    submit(app.window, "#terminalForm");
    assert.equal(app.document.querySelector("#terminalOutput img"), null);
    assert.equal(app.window.pwned, undefined);
    assert.match(app.document.querySelector("#terminalOutput").textContent, /command not found/);
  } finally {
    app.close();
  }
});

test("DTC Lookup handles known, unknown, and malformed codes", () => {
  const app = harness();
  try {
    app.click('[data-tool="dtc"]');
    setValue(app.window, "#dtcInput", "p0300");
    submit(app.window, "#dtcForm");
    assert.match(app.document.querySelector("#dtcResult").textContent, /Random or multiple cylinder misfire/);
    assert.match(app.document.querySelector("#dtcResult").textContent, /Ignition/);

    setValue(app.window, "#dtcInput", "P9999");
    submit(app.window, "#dtcForm");
    assert.match(app.document.querySelector("#dtcResult").textContent, /ไม่พบใน local dictionary/);

    setValue(app.window, "#dtcInput", "bad");
    submit(app.window, "#dtcForm");
    assert.match(app.document.querySelector("#dtcResult").textContent, /รูปแบบไม่ถูกต้อง/);
  } finally {
    app.close();
  }
});

test("VIN Inspector validates length, check digit, WMI, and model-year candidates", () => {
  const app = harness();
  try {
    app.click('[data-tool="vin"]');
    submit(app.window, "#vinForm");
    const result = app.document.querySelector("#vinResult").textContent;
    assert.match(result, /WMI: 1HG/);
    assert.match(result, /United States/);
    assert.match(result, /Check digit .*ผ่าน/);
    assert.match(result, /2003 หรือ 2033/);

    setValue(app.window, "#vinInput", "1HGCM82633A004353");
    submit(app.window, "#vinForm");
    assert.match(app.document.querySelector("#vinResult").textContent, /ไม่ผ่าน/);

    setValue(app.window, "#vinInput", "SHORT-VIN");
    submit(app.window, "#vinForm");
    assert.match(app.document.querySelector("#vinResult").textContent, /9\/17/);
  } finally {
    app.close();
  }
});

test("JSON Workbench formats, minifies, validates, and reports syntax errors", () => {
  const app = harness();
  try {
    app.click('[data-tool="json"]');
    app.click('[data-json-action="format"]');
    assert.match(app.document.querySelector("#jsonOutput").value, /\n  "shop": "MotorBoy Studio"/);
    assert.match(app.document.querySelector("#jsonStatus").textContent, /เรียบร้อย/);

    app.click('[data-json-action="minify"]');
    assert.doesNotMatch(app.document.querySelector("#jsonOutput").value, /\n/);
    assert.equal(JSON.parse(app.document.querySelector("#jsonOutput").value).job, 1042);

    setValue(app.window, "#jsonInput", "{bad json");
    app.click('[data-json-action="validate"]');
    assert.match(app.document.querySelector("#jsonStatus").textContent, /ไม่ถูกต้อง/);
    assert.equal(app.document.querySelector("#jsonOutput").value, "");
  } finally {
    app.close();
  }
});

test("Text Encoder round-trips UTF-8 and reports invalid input", () => {
  const app = harness();
  try {
    app.click('[data-tool="base64"]');
    app.click('[data-encoder-action="base64-encode"]');
    const encoded = app.document.querySelector("#encoderOutput").value;
    assert.ok(encoded.length > 0);
    setValue(app.window, "#encoderInput", encoded);
    app.click('[data-encoder-action="base64-decode"]');
    assert.equal(app.document.querySelector("#encoderOutput").value, "MotorBoy Studio — งานซ่อม 1042");

    setValue(app.window, "#encoderInput", "%%bad%%");
    app.click('[data-encoder-action="url-decode"]');
    assert.match(app.document.querySelector("#encoderStatus").textContent, /ไม่สำเร็จ/);
  } finally {
    app.close();
  }
});

test("SHA-256 tool matches Node crypto for ASCII and Thai text", async () => {
  const app = harness();
  try {
    app.click('[data-tool="hash"]');
    for (const text of ["abc", "MotorBoy Studio", "งานซ่อม 1042 — แบตเตอรี่"]) {
      setValue(app.window, "#hashInput", text);
      app.click("[data-hash-text]");
      await waitFor(() => app.document.querySelector("#hashStatus").textContent.includes("เรียบร้อย"), "hash completion");
      const expected = crypto.createHash("sha256").update(text, "utf8").digest("hex");
      assert.equal(app.document.querySelector("#hashOutput").value, expected);
    }

    const file = new app.window.File(["MotorBoy Studio"], "motorboy.txt", { type: "text/plain" });
    const fileInput = app.document.querySelector("#hashFile");
    Object.defineProperty(fileInput, "files", { configurable: true, value: [file] });
    fileInput.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    await waitFor(() => app.document.querySelector("#hashStatus").textContent.includes("bytes"), "file hash completion");
    assert.equal(app.document.querySelector("#hashOutput").value, crypto.createHash("sha256").update("MotorBoy Studio").digest("hex"));
  } finally {
    app.close();
  }
});

test("Catalog Health reports counts, source, and local persistence", async () => {
  const app = harness();
  try {
    app.click('[data-tool="catalog"]');
    await waitFor(() => app.document.querySelectorAll("#catalogHealth > div").length === 6, "catalog health");
    assert.match(app.document.querySelector("#catalogHealth").textContent, /REPOSITORIES/);
    assert.match(app.document.querySelector("#catalogHealth").textContent, /seed only/);
    assert.match(app.document.querySelector("#catalogResult").textContent, /Workshop: 3/);
    assert.match(app.document.querySelector("#catalogResult").textContent, /Shop AI: 3/);
    assert.ok(app.document.querySelector('[data-catalog-action="export"]'));
  } finally {
    app.close();
  }
});

test("Shop AI Database initializes in IndexedDB and renders local knowledge", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelectorAll(".knowledge-card").length === 4, "knowledge seed records");
    assert.equal(app.document.querySelector("#knowledgeTotal").textContent, "04");
    assert.equal(app.document.querySelector("#statKnowledge").textContent, "04");
    assert.equal(app.document.querySelector("#navKnowledgeCount").textContent, "4");
    assert.equal(app.document.querySelector("#knowledgeProducts").textContent, "01");
    assert.equal(app.document.querySelector("#knowledgeServices").textContent, "01");
    assert.match(app.document.querySelector("#knowledgeStorageStatus").textContent, /INDEXEDDB/);
    assert.match(app.document.querySelector("#knowledgeGrid").textContent, /แบตเตอรี่ 12V 60Ah/);
  } finally {
    app.close();
  }
});

test("adding, editing, and deleting knowledge persists in IndexedDB", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelectorAll(".knowledge-card").length === 4, "knowledge seed records");
    app.click("[data-new-knowledge]");
    assert.ok(app.document.querySelector("#knowledgeDialog").hasAttribute("open"));
    setValue(app.window, "#knowledgeTitle", "หัวเก๋ง Civic FD");
    app.document.querySelector("#knowledgeRecordType").value = "service";
    setValue(app.window, "#knowledgeSku", "SVC-CIVIC-FD");
    setValue(app.window, "#knowledgePrice", "450");
    setValue(app.window, "#knowledgeTags", "Honda, Civic, ซ่อม");
    setValue(app.window, "#knowledgeContent", "ตรวจเช็กระบบช่วงล่างและจดรหัส DTC ก่อนเสนอใบเสนอราคา");
    setValue(app.window, "#knowledgeSource", "ใบงานอู่");
    submit(app.window, "#knowledgeForm");
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "05", "new knowledge record");
    assert.match(app.document.querySelector("#knowledgeGrid").textContent, /หัวเก๋ง Civic FD/);

    const reloaded = harness({ indexedDB: app.indexedDB });
    try {
      await waitFor(() => reloaded.document.querySelector("#knowledgeTotal").textContent === "05", "persisted knowledge record");
      assert.match(reloaded.document.querySelector("#knowledgeGrid").textContent, /หัวเก๋ง Civic FD/);
    } finally {
      reloaded.close();
    }

    const card = Array.from(app.document.querySelectorAll(".knowledge-card")).find((item) => item.textContent.includes("หัวเก๋ง Civic FD"));
    card.click();
    app.window.confirm = () => true;
    app.click("#deleteKnowledge");
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "deleted knowledge record");
    assert.doesNotMatch(app.document.querySelector("#knowledgeGrid").textContent, /หัวเก๋ง Civic FD/);
  } finally {
    app.close();
  }
});

test("Shop AI search, type filters, terminal retrieval, and import work together", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelectorAll(".knowledge-card").length === 4, "knowledge seed records");
    setValue(app.window, "#knowledgeSearch", "แบตเตอรี่");
    assert.equal(app.document.querySelectorAll(".knowledge-card").length, 3);
    app.document.querySelector("#knowledgeType").value = "product";
    app.document.querySelector("#knowledgeType").dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(app.document.querySelectorAll(".knowledge-card").length, 1);
    assert.match(app.document.querySelector("#knowledgeGrid").textContent, /60Ah/);

    app.click("[data-open-terminal]");
    setValue(app.window, "#terminalInput", "ai search แบตเตอรี่");
    submit(app.window, "#terminalForm");
    assert.match(app.document.querySelector("#terminalOutput").textContent, /AI knowledge search/);
    assert.match(app.document.querySelector("#terminalOutput").textContent, /แบตเตอรี่ 12V 60Ah/);
    setValue(app.window, "#terminalInput", "ai status");
    submit(app.window, "#terminalForm");
    assert.match(app.document.querySelector("#terminalOutput").textContent, /records: 4/);

    app.window.confirm = () => true;
    setValue(app.window, "#knowledgeSearch", "");
    app.document.querySelector("#knowledgeType").value = "all";
    app.document.querySelector("#knowledgeType").dispatchEvent(new app.window.Event("change", { bubbles: true }));
    const records = [
      { id: "import-1", title: "น้ำมันเครื่อง 5W-30", type: "product", price: 1290, stock: 12, tags: ["น้ำมัน"], content: "น้ำมันเครื่องสำหรับรถเบนซิน ตรวจสเปกตามคู่มือก่อนใช้" },
      { id: "import-2", title: "นโยบายรับรถล่าช้า", type: "policy", content: "แจ้งลูกค้าทันทีเมื่อชิ้นส่วนมาช้ากว่ากำหนด พร้อมทางเลือกเลื่อนนัด" }
    ];
    const file = new app.window.File([JSON.stringify({ schema: "motorboy.shop-ai.v1", records })], "knowledge.json", { type: "application/json" });
    const input = app.document.querySelector("#knowledgeImportFile");
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "06", "knowledge import");
    assert.match(app.document.querySelector("#knowledgeGrid").textContent, /น้ำมันเครื่อง 5W-30/);
  } finally {
    app.close();
  }
});

test("service worker installs, activates, serves cache, and falls back offline", async () => {
  const code = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const handlers = {};
  const cached = new Map([["https://motorboy.test/", { cached: "root" }]]);
  const deleted = [];
  const context = {
    URL,
    console,
    Response: { error: () => ({ error: true }) },
    caches: {
      open: async () => ({
        addAll: async () => {},
        put: async () => {}
      }),
      match: async (request) => cached.get(typeof request === "string" ? request : request.url),
      keys: async () => ["motorboy-studio-v1", "motorboy-studio-v2"],
      delete: async (key) => { deleted.push(key); return true; }
    },
    fetch: async () => ({ status: 200, type: "basic", clone() { return this; } })
  };
  context.self = context;
  context.location = { origin: "https://motorboy.test" };
  context.addEventListener = (name, handler) => { handlers[name] = handler; };
  context.skipWaiting = async () => {};
  context.clients = { claim: async () => {} };
  vm.runInNewContext(code, context);
  assert.ok(handlers.install && handlers.activate && handlers.fetch);

  let installPromise;
  handlers.install({ waitUntil(promise) { installPromise = promise; } });
  await installPromise;

  let activatePromise;
  handlers.activate({ waitUntil(promise) { activatePromise = promise; } });
  await activatePromise;
  assert.deepEqual(deleted, ["motorboy-studio-v1", "motorboy-studio-v2"]);

  let responsePromise;
  handlers.fetch({
    request: { method: "GET", url: "https://motorboy.test/", mode: "navigate" },
    respondWith(promise) { responsePromise = promise; }
  });
  assert.deepEqual(await responsePromise, { cached: "root" });
});

test("Vercel config retains CSP and service-worker cache controls", () => {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const headers = Object.fromEntries(config.headers[0].headers.map((header) => [header.key, header.value]));
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.match(headers["Content-Security-Policy"], /default-src 'self'/);
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.equal(config.headers[1].source, "/sw.js");
  assert.match(config.headers[1].headers[0].value, /no-store/);
});