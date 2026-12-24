const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { TextEncoder, TextDecoder } = require("node:util");
const { ReadableStream } = require("node:stream/web");
const { JSDOM } = require("jsdom");
const { IDBFactory } = require("fake-indexeddb");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const APP = fs.readFileSync(path.join(ROOT, "assets/app.js"), "utf8");
const MOTHER_CONSOLE = fs.readFileSync(path.join(ROOT, "assets/mother-console.js"), "utf8");
const PYTHON_RUNNER = fs.readFileSync(path.join(ROOT, "assets/python-runner.js"), "utf8");
const KLINE_CLIENT = fs.readFileSync(path.join(ROOT, "assets/kline-client.js"), "utf8");
const HARDWARE = fs.readFileSync(path.join(ROOT, "assets/hardware-tools.js"), "utf8");
const MASCOT_OFFLINE = fs.readFileSync(path.join(ROOT, "assets/mascot-offline.js"), "utf8");
const RCMB_BRAND = fs.readFileSync(path.join(ROOT, "assets/rcmb-brand.js"), "utf8");
const MASCOT = fs.readFileSync(path.join(ROOT, "assets/mascot.js"), "utf8");
const MODEL_LAB = fs.readFileSync(path.join(ROOT, "assets/model-lab.js"), "utf8");
const FINANCE_LAB = fs.readFileSync(path.join(ROOT, "assets/finance-lab.js"), "utf8");
const VISION_LAB = fs.readFileSync(path.join(ROOT, "assets/vision-lab.js"), "utf8");
const GAME_LAB = fs.readFileSync(path.join(ROOT, "assets/game-lab.js"), "utf8");
const TRANSLATION_LAB = fs.readFileSync(path.join(ROOT, "assets/translation-lab.js"), "utf8");
const ATLAS = fs.readFileSync(path.join(ROOT, "assets/atlas.js"), "utf8");
const STUDY = fs.readFileSync(path.join(ROOT, "assets/study.js"), "utf8");
const ATLAS_MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "atlas/project-index.json"), "utf8"));
const CSS = fs.readFileSync(path.join(ROOT, "assets/styles.css"), "utf8");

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
  if (!window.Blob.prototype.arrayBuffer) {
    window.Blob.prototype.arrayBuffer = function arrayBuffer() {
      return new Promise((resolve, reject) => {
        const reader = new window.FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  }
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
  if (!window.File.prototype.text) {
    window.File.prototype.text = function text() {
      return new Promise((resolve, reject) => {
        const reader = new window.FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.matchMedia = (media) => ({ matches: media.includes("max-width: 960px"), media, addListener() {}, removeListener() {} });
  window.document.execCommand = () => true;
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.URL.createObjectURL = () => "blob:motorboy-test";
  window.URL.revokeObjectURL = () => {};
  const pythonWorkers = [];
  if (options.worker !== false) {
    window.Worker = class TestPythonWorker {
      constructor(url) {
        this.url = String(url);
        this.terminated = false;
        this.messages = [];
        pythonWorkers.push(this);
      }
      postMessage(message) {
        this.messages.push(message);
        const progress = { id: message.id, type: "progress", status: "loading" };
        Promise.resolve(options.pythonRun ? options.pythonRun(message) : {
          id: message.id,
          type: "result",
          ok: true,
          stdout: "python output",
          stderr: "",
          result: "42",
          changedFiles: [],
          downloadsAllowed: false,
          writeBlocked: false,
          runtime: "Pyodide 0.26.4"
        }).then((result) => {
          if (this.terminated) return;
          this.onmessage?.({ data: progress });
          this.onmessage?.({ data: { ...result, id: message.id, type: "result" } });
        });
      }
      terminate() { this.terminated = true; }
    };
  }
  if (options.fetch) window.fetch = options.fetch;
  if (options.browserApis) {
    for (const [name, value] of Object.entries(options.browserApis)) {
      Object.defineProperty(window.navigator, name, { configurable: true, value });
    }
  }
  if (options.repositories) {
    window.localStorage.setItem("motorboy.studio.catalog.v1", JSON.stringify(options.repositories));
  }
  if (options.visionFrames) {
    window.localStorage.setItem("motorboy.studio.visionLab.frames.v1", JSON.stringify({ frames: options.visionFrames }));
  }
  if (options.gameModel) {
    window.localStorage.setItem("motorboy.studio.gameLab.model.v1", JSON.stringify(options.gameModel));
  }
  if (options.workbenchProgress) {
    window.localStorage.setItem("motorboy.studio.workbench.trainingProgress.v1", JSON.stringify(options.workbenchProgress));
  }
  if (options.core) window.localStorage.setItem("motorboy.studio.core.v1", options.core);
  const clock = { started: 0, cleared: 0, delay: null };
  if (options.clockSpy) {
    window.setInterval = (_callback, delay) => { clock.started += 1; clock.delay = delay; return 77; };
    window.clearInterval = (id) => { if (id === 77) clock.cleared += 1; };
  }
  try {
    window.eval(HARDWARE);
    window.eval(MASCOT_OFFLINE);
    window.eval(PYTHON_RUNNER);
    window.eval(APP);
    window.eval(MODEL_LAB);
    window.eval(FINANCE_LAB);
    window.eval(VISION_LAB);
    window.eval(GAME_LAB);
    window.eval(TRANSLATION_LAB);
    if (options.atlas) window.eval(ATLAS);
    if (options.study) window.eval(STUDY);
    window.eval(RCMB_BRAND);
    window.eval(MASCOT);
  } catch (error) {
    window.close();
    throw error;
  }
  return {
    dom,
    window,
    indexedDB,
    document: window.document,
    clock,
    pythonWorkers,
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
  // Browser-UI tests drive async fetch stubs and timer-driven renders; a short
  // 1.5s deadline flakes on warm/loaded machines. Poll up to 5s instead.
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Timed out waiting for ${message}`);
}



test("Mobile sidebar is removed from tab order when closed and restores focus on Escape", () => {
  const app = harness();
  try {
    const menu = app.document.querySelector("#mobileMenu");
    const sidebar = app.document.querySelector("#sidebar");
    assert.equal(menu.getAttribute("aria-controls"), "sidebar");
    assert.equal(menu.getAttribute("aria-expanded"), "false");
    assert.ok(CSS.includes(".sidebar.open { transform: translateX(0); visibility: visible;"));
    assert.ok(CSS.includes(".sidebar { transform: translateX(-100%); visibility: hidden;"));
    menu.click();
    assert.equal(menu.getAttribute("aria-expanded"), "true");
    assert.equal(app.document.activeElement.id, "sidebarClose");
    assert.ok(sidebar.classList.contains("open"));
    assert.equal(sidebar.getAttribute("role"), "dialog");
    assert.equal(sidebar.getAttribute("aria-modal"), "true");
    assert.equal(app.document.querySelector("#main-content").hasAttribute("inert"), true);

    const focusable = [...sidebar.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    const last = focusable[focusable.length - 1];
    last.focus();
    app.document.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    assert.equal(app.document.activeElement.id, "sidebarClose");
    app.document.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }));
    assert.equal(app.document.activeElement, last);

    app.document.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(menu.getAttribute("aria-expanded"), "false");
    assert.equal(app.document.activeElement.id, "mobileMenu");
    assert.equal(sidebar.classList.contains("open"), false);
    assert.equal(sidebar.hasAttribute("role"), false);
    assert.equal(sidebar.hasAttribute("aria-modal"), false);
    assert.equal(app.document.querySelector("#main-content").hasAttribute("inert"), false);
  } finally {
    app.close();
  }
});

test("Local clock pauses while the document is hidden and resumes when visible", () => {
  const app = harness({ clockSpy: true });
  try {
    assert.equal(app.clock.started, 1);
    assert.equal(app.clock.delay, 1000);
    Object.defineProperty(app.document, "hidden", { configurable: true, value: true });
    app.document.dispatchEvent(new app.window.Event("visibilitychange"));
    assert.equal(app.clock.cleared, 1);
    Object.defineProperty(app.document, "hidden", { configurable: true, value: false });
    app.document.dispatchEvent(new app.window.Event("visibilitychange"));
    assert.equal(app.clock.started, 2);
  } finally {
    app.close();
  }
});

test("Phase 4 CSS uses dynamic viewport sizing and motion-safe interaction styles", () => {
  assert.match(CSS, /min-height: 100vh; min-height: 100dvh;/);
  assert.ok(CSS.includes("height: min(430px, 72vh); height: min(430px, 72dvh); max-height: 72dvh;"));
  assert.ok(CSS.includes("max-height: calc(100vh - 40px); max-height: calc(100dvh - 40px);"));
  assert.match(CSS, /height: 78vh; height: 78dvh; max-height: 78dvh;/);
  assert.ok(CSS.includes("@media (prefers-reduced-motion: reduce)"));
  assert.match(CSS, /animation-duration: \.01ms !important/);
  assert.match(CSS, /transition: color \.18s ease, background-color \.18s ease, border-color \.18s ease;/);
});

test("AI Workbench publishes an operational runbook with accurate module states", () => {
  const app = harness();
  try {
    const modules = [...app.document.querySelectorAll("#workbench .workbench-card")];
    assert.equal(modules.length, 12);
    assert.equal(app.document.querySelectorAll("#workbench .workbench-card-bottom b").length, 12);
    const live = modules.filter((card) => card.dataset.workbenchState === "live");
    const planned = modules.filter((card) => card.dataset.workbenchState === "planned");
    assert.equal(live.length, 12);
    assert.equal(planned.length, 0);
    assert.ok(live.every((card) => card.querySelector(".workbench-card-bottom b").textContent === "AVAILABLE"));
    assert.ok(live.every((card) => card.querySelector(".workbench-card-action")?.getAttribute("href").startsWith("#")));
    assert.equal(app.document.querySelectorAll('#workbench [data-workbench-state="planned"] [data-registry-launch]').length, 0);
    assert.equal(app.document.querySelectorAll("#workbench .workbench-launch-card").length, 6);
    assert.equal(app.document.querySelectorAll("#workbench .workbench-mission").length, 6);
    assert.ok(app.document.querySelector('#workbench a[href="#translation-lab"]'));
    assert.equal(app.document.querySelectorAll("#tools [data-tool]").length, 6);
    assert.ok(app.document.querySelector('[data-scroll-target="workbench"]'));
  } finally {
    app.close();
  }
});

test("AI Workbench content is substantial and readable without executing JavaScript", () => {
  const dom = new JSDOM(HTML, { url: "https://motorboy.test/" });
  try {
    const workbench = dom.window.document.querySelector("#workbench");
    const readable = workbench.textContent.replace(/\s+/g, " ").trim();
    assert.ok(readable.length > 7_000, `expected substantive static content, got ${readable.length} characters`);
    assert.match(readable, /ขั้นตอนปฏิบัติ/);
    assert.match(readable, /เกณฑ์ตรวจรับ/);
    assert.match(readable, /ไม่ใช่ LLM fine-tuning/);
    assert.match(readable, /Translation \+ Two-Way Clarity Trainer/);
    assert.match(readable, /retrieval match/);
    assert.match(readable, /arbitrary Git clone/);
    assert.doesNotMatch(readable, /การ์ดด้านล่างเป็นแผนผังโมดูล ยังไม่ใช่เครื่องมือที่เชื่อมต่อหรือพร้อมใช้งานจริง/);
    const staticCopy = workbench.cloneNode(true);
    staticCopy.querySelectorAll("details").forEach((mission) => mission.remove());
    const visibleWithoutAccordions = staticCopy.textContent.replace(/\s+/g, " ").trim();
    assert.ok(visibleWithoutAccordions.length > 5_000, `expected a substantial visible fallback, got ${visibleWithoutAccordions.length} characters`);
    assert.match(visibleWithoutAccordions, /ทำงานเป็นรอบ/);
    const missions = [...workbench.querySelectorAll("details.workbench-mission")];
    assert.equal(missions.length, 6);
    assert.ok(missions.every((mission) => mission.textContent.trim().length > 500));
    assert.ok(missions.every((mission) => mission.querySelector("a[href^='#']")));
    assert.match(workbench.querySelector("noscript").textContent, /ไม่ใช้ JavaScript/);
  } finally {
    dom.window.close();
  }
});

test("AI Workbench training checklist persists self-reported progress and exports a report", () => {
  const app = harness();
  try {
    const steps = [...app.document.querySelectorAll("#workbench .workbench-step-checkbox")];
    assert.equal(steps.length, 24);
    assert.ok(steps.every((step) => step.getAttribute("aria-label").startsWith("ทำขั้นตอนนี้แล้ว:")));
    assert.equal(app.document.querySelector("#workbenchProgressMeter").hidden, false);
    assert.equal(app.document.querySelector("#workbenchProgressBar").max, 24);
    assert.match(app.document.querySelector("#workbenchProgressLabel").textContent, /0 \/ 24 ขั้นตอน/);

    steps[0].click();
    assert.equal(app.document.querySelector("#workbenchProgressBar").value, 1);
    assert.match(app.document.querySelector("#workbenchProgressLabel").textContent, /1 \/ 24 ขั้นตอน/);
    assert.equal(app.document.querySelector('[data-training-mission="intent"]').dataset.trainingStatus, "in-progress");
    assert.match(app.document.querySelector('[data-workbench-mission-progress]').textContent, /1\/4 ขั้นตอน/);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.workbench.trainingProgress.v1"));
    assert.deepEqual(saved, { version: 1, completedSteps: ["intent:1"] });

    app.click("#workbenchContinue");
    assert.equal(app.document.activeElement, steps[1]);

    const downloads = [];
    const originalAnchorClick = app.window.HTMLAnchorElement.prototype.click;
    app.window.HTMLAnchorElement.prototype.click = function captureDownload() { downloads.push(this.download); };
    app.click("#workbenchExportProgress");
    app.window.HTMLAnchorElement.prototype.click = originalAnchorClick;
    assert.deepEqual(downloads, ["motorboy-workbench-training-progress.json"]);
  } finally {
    app.close();
  }

  const restored = harness({ workbenchProgress: { version: 1, completedSteps: ["intent:1", "intent:2", "intent:3", "intent:4"] } });
  try {
    assert.equal(restored.document.querySelectorAll("#workbench .workbench-step-checkbox:checked").length, 4);
    assert.equal(restored.document.querySelector('[data-training-mission="intent"]').dataset.trainingStatus, "complete");
    assert.match(restored.document.querySelector("#workbenchProgressLabel").textContent, /1 \/ 6 ภารกิจเสร็จ/);
    restored.click("#workbenchResetProgress");
    assert.equal(restored.document.querySelectorAll("#workbench .workbench-step-checkbox:checked").length, 0);
    assert.equal(restored.window.localStorage.getItem("motorboy.studio.workbench.trainingProgress.v1"), null);
  } finally {
    restored.close();
  }
});

test("AI Workbench Quick Launch resets registry filters and opens the real tool", () => {
  const app = harness();
  try {
    app.click('[data-registry-filter="developer"]');
    setValue(app.window, "#registrySearch", "no-such-tool");
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, 0);

    app.click('.workbench-launch-card[data-registry-target="hash"]');

    assert.equal(app.document.querySelector("#registrySearch").value, "");
    assert.equal(app.document.querySelector('[data-registry-filter="all"]').getAttribute("aria-pressed"), "true");
    assert.equal(app.document.querySelector("#registryDetailTitle").textContent, "SHA-256 Checksum");
    assert.equal(app.document.querySelector('[data-registry-tool="hash"]').getAttribute("aria-pressed"), "true");
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), true);
    assert.match(app.document.querySelector("#toolDialog").textContent, /SHA-256 Checksum/);
  } finally {
    app.close();
  }
});

test("module detail template separates providers, tools, I/O, and execution history", () => {
  const app = harness();
  try {
    const detail = app.document.querySelector("#module-detail");
    assert.ok(detail);
    assert.equal(detail.querySelectorAll(".provider-row").length, 3);
    assert.ok(Array.from(detail.querySelectorAll(".provider-state")).every((node) => node.textContent === "NOT CONFIGURED"));
    assert.equal(detail.querySelectorAll(".module-tool-card").length, 3);
    assert.ok(Array.from(detail.querySelectorAll(".module-tool-card > b")).every((node) => node.textContent === "PLANNED"));
    assert.equal(detail.querySelectorAll(".module-placeholder").length, 2);
    assert.match(detail.querySelector("#historyTitle").textContent, /Execution History/);
    assert.match(detail.textContent, /NO RUNS YET/);
    assert.ok(app.document.querySelector('[data-scroll-target="module-detail"]'));
  } finally {
    app.close();
  }
});


test("Tool Registry search filters by metadata and restores the complete catalog", () => {
  const app = harness();
  try {
    const search = app.document.querySelector("#registrySearch");
    assert.ok(search && !search.disabled);
    setValue(app.window, "#registrySearch", "checksum");
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, 1);
    assert.equal(app.document.querySelector("#registryDetailTitle").textContent, "SHA-256 Checksum");
    assert.equal(app.document.querySelector("#registryVisibleCount").textContent, "01");

    setValue(app.window, "#registrySearch", "no-such-tool");
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, 0);
    assert.equal(app.document.querySelector("#registryEmpty").hidden, false);
    assert.equal(app.document.querySelector("#registryDetail").hidden, true);

    setValue(app.window, "#registrySearch", "");
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, 31);
    assert.equal(app.document.querySelector("#registryVisibleCount").textContent, "31");
  } finally {
    app.close();
  }
});

test("Tool Registry category filters and keyboard selection update selected tool details", () => {
  const app = harness();
  try {
    app.click('[data-registry-filter="developer"]');
    assert.equal(app.document.querySelectorAll('#tool-registry .registry-tool:not([hidden])').length, 4);
    assert.equal(app.document.querySelector('[data-registry-filter="developer"]').getAttribute("aria-pressed"), "true");
    const target = app.document.querySelector('[data-registry-tool="base64"]');
    target.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.equal(app.document.querySelector("#registryDetailTitle").textContent, "Text Encoder");
    assert.equal(app.document.querySelector("#registryToolId").textContent, "TB-004");
    assert.match(app.document.querySelector("#registryInputSchema").textContent, /base64-encode/);
    assert.equal(app.document.querySelector("#registryPrimaryProvider").textContent, "Web Platform TextEncoder");
  } finally {
    app.close();
  }
});

test("Tool Registry keeps planned tools visibly unconfigured and never enables execution", () => {
  const app = harness();
  try {
    const planned = app.document.querySelector('[data-registry-tool="ssh"]');
    planned.click();
    assert.equal(app.document.querySelector("#registryDetailTitle").textContent, "SSH");
    assert.equal(app.document.querySelector("#registryDetailStatus").textContent, "PLANNED");
    assert.equal(app.document.querySelector("#registryDetailRuntime").textContent, "NOT CONFIGURED");
    assert.equal(app.document.querySelector("#registryPrimaryProvider").textContent.startsWith("Not configured"), true);
    assert.match(app.document.querySelector("#registryDetailExecution").textContent, /NOT CONNECTED|SIMULATION ONLY|LOCAL BRIDGE/);
    assert.equal(app.document.querySelectorAll("#tool-registry [data-execute]").length, 0);
    assert.equal(app.document.querySelectorAll("#tools [data-tool]").length, 6);
  } finally {
    app.close();
  }
});


test("Extended Tool Registry exposes Phase 4 Local Bridge tools as planned metadata", () => {
  const app = harness();
  try {
    const expected = [
      "java", "wifi", "ftp", "ssh", "adb", "vm"
    ];
    for (const id of expected) {
      const card = app.document.querySelector(`[data-registry-tool="${id}"]`);
      assert.ok(card, `missing registry card: ${id}`);
      assert.match(card.textContent, /PLANNED/);
      card.click();
      assert.equal(app.document.querySelector("#registryDetailStatus").textContent, "PLANNED");
      assert.equal(app.document.querySelector("#registryDetailRuntime").textContent, "NOT CONFIGURED");
      assert.equal(app.document.querySelector("#registryPrimaryProvider").textContent.startsWith("Not configured"), true);
      assert.match(app.document.querySelector("#registryDetailExecution").textContent, /NOT CONNECTED|NOT CONFIGURED|SIMULATION ONLY|SANDBOX REQUIRED|CONFIRM|LOCAL BRIDGE/);
      assert.equal(app.document.querySelectorAll("#tool-registry [data-execute]").length, 0);
      assert.doesNotMatch(app.document.querySelector("#registryInputSchema").textContent, /password|secret|token|apiKey/i);
    }
    for (const id of ["usb", "serial-port", "ttl", "ftdi", "ch340", "bluetooth"]) {
      const card = app.document.querySelector(`[data-registry-tool="${id}"]`);
      assert.ok(card, `missing browser-hardware card: ${id}`);
      assert.match(card.textContent, /UNAVAILABLE/);
      card.click();
      assert.equal(app.document.querySelector("#registryDetailStatus").textContent, "UNAVAILABLE");
      assert.notEqual(app.document.querySelector("#registryDetailRuntime").textContent, "NOT CONFIGURED");
      assert.match(app.document.querySelector("#registryDetailExecution").textContent, /READ-ONLY|DESCRIPTOR READ/);
      assert.equal(app.document.querySelector("#registryRunTool").disabled, true);
      assert.equal(app.document.querySelector("#registryRunTool").textContent, "BROWSER API UNAVAILABLE");
      assert.match(app.document.querySelector("#registryRunStatus").textContent, /webusb|webserial|webbluetooth/i);
      assert.doesNotMatch(app.document.querySelector("#registryInputSchema").textContent, /password|secret|token|apiKey/i);
    }
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool").length, 31);
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool.planned").length, 12);
    assert.equal(app.document.querySelector("#registryVisibleCount").textContent, "31");
  } finally {
    app.close();
  }
});

test("Extended Tool Registry category filters isolate the five new groups", () => {
  const app = harness();
  try {
    const counts = {
      "version-control": 3,
      programming: 4,
      "serial-hardware": 5,
      "network-transfer": 4,
      "device-management": 3
    };
    for (const [category, count] of Object.entries(counts)) {
      app.click(`[data-registry-filter="${category}"]`);
      assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, count);
      assert.ok(Array.from(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])")).every(card => card.dataset.registryCategory === category));
    }
    setValue(app.window, "#registrySearch", "K-Line");
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, 0);
    app.click('[data-registry-filter="serial-hardware"]');
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool:not([hidden])").length, 1);
    assert.equal(app.document.querySelector("#registryDetailTitle").textContent, "K-Line Interface");
  } finally {
    app.close();
  }
});

test("Browser hardware tools become available only when their APIs are exposed", async () => {
  let usbRequests = 0;
  const browserApis = {
    usb: {
      async requestDevice(options) {
        usbRequests += 1;
        assert.equal(options.filters.length, 0);
        return {
          vendorId: 0x0403,
          productId: 0x6001,
          manufacturerName: "FTDI",
          productName: "USB Serial",
          serialNumber: "A1",
          deviceClass: 0,
          deviceSubclass: 0,
          deviceProtocol: 0,
          usbVersionMajor: 2,
          usbVersionMinor: 0,
          usbVersionSubminor: 0,
          configurations: [{ configurationValue: 1, configurationName: "Default", interfaces: [{}, {}] }]
        };
      }
    },
    serial: { async requestPort() { throw new Error("not used in this test"); } },
    bluetooth: { async requestDevice() { throw new Error("not used in this test"); } }
  };
  const app = harness({ browserApis });
  try {
    assert.equal(app.document.querySelector("#registryAvailableCount").textContent, "25");
    assert.equal(app.document.querySelector("#registryUnavailableCount").textContent, "06");
    for (const id of ["usb", "serial-port", "ttl", "ftdi", "ch340", "bluetooth"]) {
      const card = app.document.querySelector(`[data-registry-tool="${id}"]`);
      assert.doesNotMatch(card.className, /planned/);
      assert.match(card.textContent, /AVAILABLE/);
    }
    app.document.querySelector('[data-registry-tool="usb"]').click();
    const run = app.document.querySelector("#registryRunTool");
    assert.equal(run.disabled, false);
    assert.equal(run.textContent, "Select device / connect");
    run.click();
    assert.ok(app.document.querySelector("#toolDialog").hasAttribute("open"));
    app.document.querySelector("[data-hardware-usb]").click();
    await waitFor(() => app.document.querySelector("#usbOutput").value.includes("USB Serial"), "USB descriptor result");
    assert.equal(usbRequests, 1);
    const result = JSON.parse(app.document.querySelector("#usbOutput").value);
    assert.equal(result.ok, true);
    assert.equal(result.device.vendorId, "0x0403");
    assert.equal(result.device.productId, "0x6001");
    assert.equal(result.device.configurations[0].interfaces, 2);
    assert.match(app.document.querySelector("#usbStatus").textContent, /DESCRIPTOR READ/);
    assert.equal("open" in browserApis.usb, false);
  } finally {
    app.close();
  }
});

test("Web Serial UI reads data and can reopen after its dialog closes", async () => {
  const sessions = [];
  function createPort() {
    let controller;
    const session = {
      opened: false,
      cancelled: false,
      closed: false,
      port: {
        async open() { session.opened = true; },
        async close() { session.closed = true; },
        getInfo() { return { usbVendorId: 0x0403, usbProductId: 0x6001 }; },
        readable: new ReadableStream({
          start(value) { controller = value; },
          cancel() { session.cancelled = true; }
        })
      }
    };
    session.enqueue = (bytes) => controller.enqueue(Uint8Array.from(bytes));
    sessions.push(session);
    return session.port;
  }
  const app = harness({
    browserApis: {
      serial: { async requestPort() { return createPort(); } }
    }
  });
  try {
    assert.equal(app.document.querySelector("#registryAvailableCount").textContent, "23");
    app.document.querySelector('[data-registry-tool="serial-port"]').click();
    assert.equal(app.document.querySelector("#registryRunTool").disabled, false);
    app.click("#registryRunTool");
    app.click('[data-serial-start="serial-port"]');
    await waitFor(() => sessions.length === 1 && sessions[0].opened, "first serial open");
    await waitFor(() => app.document.querySelector("#serialStatus").textContent.includes("CONNECTED"), "serial connected");
    sessions[0].enqueue([0x4f, 0x4b]);
    await waitFor(() => app.document.querySelector("#serialOutput").value.includes("OK"), "serial data");
    assert.match(app.document.querySelector("#serialOutput").value, /4f 4b/);

    app.click('[data-close-dialog="toolDialog"]');
    await waitFor(() => sessions[0].closed, "serial close on dialog close");
    assert.equal(sessions[0].cancelled, true);

    app.document.querySelector('[data-registry-tool="serial-port"]').click();
    app.click("#registryRunTool");
    app.click('[data-serial-start="serial-port"]');
    await waitFor(() => sessions.length === 2, "second serial open after close");
    await waitFor(() => sessions[1].opened, "second serial port opened");
    assert.equal(sessions[1].opened, true);
    app.click("[data-serial-stop]");
    await waitFor(() => sessions[1].closed, "serial stop");
  } finally {
    app.close();
  }
});

test("Tool Registry exposes callable controls only for verified runtimes", () => {
  const app = harness();
  try {
    for (const id of [
      "dtc", "vin", "json", "base64", "hash", "catalog", "knowledge", "javascript", "typescript",
      "ai-code", "api-designer", "security-audit", "schema", "agent", "python", "git", "gh", "gitlab", "k-line"
    ]) {
      const card = app.document.querySelector(`[data-registry-tool="${id}"]`);
      assert.ok(card, `missing runnable tool: ${id}`);
      assert.doesNotMatch(card.className, /planned/);
      card.click();
      const run = app.document.querySelector("#registryRunTool");
      assert.equal(run.disabled, false);
      assert.equal(run.dataset.registryRun, id);
      assert.notEqual(run.textContent, "RUNTIME UNAVAILABLE");
    }
    for (const id of ["java", "ssh", "vm"]) {
      const card = app.document.querySelector(`[data-registry-tool="${id}"]`);
      card.click();
      const run = app.document.querySelector("#registryRunTool");
      assert.equal(run.disabled, true);
      assert.equal(run.dataset.registryRun, "");
      assert.equal(run.textContent, "RUNTIME UNAVAILABLE");
      assert.match(app.document.querySelector("#registryRunStatus").textContent, /Fail-closed/);
    }
    assert.equal(app.document.querySelectorAll("#tool-registry .registry-tool.planned").length, 12);
    assert.equal(app.document.querySelector("#registryAvailableCount").textContent, "19");
    assert.equal(app.document.querySelector("#registryUnavailableCount").textContent, "12");
  } finally {
    app.close();
  }
});

test("Knowledge Retriever executes real IndexedDB keyword retrieval from the registry", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "knowledge seed records");
    app.document.querySelector('[data-registry-tool="knowledge"]').click();
    app.click("#registryRunTool");
    assert.ok(app.document.querySelector("#toolDialog").hasAttribute("open"));
    setValue(app.window, "#knowledgeToolQuery", "แบตเตอรี่");
    submit(app.window, "#knowledgeSearchForm");
    const output = JSON.parse(app.document.querySelector("#knowledgeToolOutput").textContent);
    assert.equal(output.storage, "IndexedDB");
    assert.ok(output.matches.length >= 1);
    const product = output.matches.find((record) => /แบตเตอรี่ 12V 60Ah/.test(record.title));
    assert.ok(product);
    assert.equal(product.price, 2890);
    assert.equal(product.stock, 8);
    assert.match(product.source, /ข้อมูลตัวอย่าง/);
    assert.match(app.document.querySelector("#knowledgeToolStatus").textContent, /LOCAL INDEXEDDB/);
  } finally {
    app.close();
  }
});

test("JavaScript and TypeScript registry tools call the isolated execution endpoint", async () => {
  const app = harness();
  const requests = [];
  app.window.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        result: { ok: true, result: 42, logs: ["jobs 2"], language: init.body.includes("typescript") ? "typescript" : "javascript" }
      })
    };
  };
  try {
    for (const id of ["javascript", "typescript"]) {
      app.document.querySelector(`[data-registry-tool="${id}"]`).click();
      app.click("#registryRunTool");
      app.click(`[data-code-run="${id}"]`);
      await waitFor(() => app.document.querySelector(`#${id}Status`).textContent.includes("COMPLETE"), `${id} execution`);
      assert.match(app.document.querySelector(`#${id}Output`).value, /result: 42/);
    }
    assert.deepEqual(requests.map((request) => request.url), ["/api/tools/execute", "/api/tools/execute"]);
    assert.deepEqual(requests.map((request) => request.body.tool), ["javascript_execute", "typescript_execute"]);
    assert.ok(requests.every((request) => typeof request.body.arguments.source === "string" && request.body.arguments.source.length > 0));
  } finally {
    app.close();
  }
});

test("Mother Console replaces the oversized hero and keeps static PWA assets cache-ready", () => {
  const app = harness();
  try {
    const overview = app.document.querySelector("#overview");
    assert.ok(overview);
    assert.match(overview.querySelector("h1").textContent, /ภาพรวม/);
    assert.match(overview.querySelector("h1").textContent, /ตัวแม่/);
    assert.equal(overview.querySelector(".hero-art"), null);
    assert.equal(app.document.querySelector("#showcase").hidden, true);
    assert.equal(app.document.querySelectorAll("#quick-start .quick-start-card").length, 6);
    assert.ok(CSS.includes("--sunset: linear-gradient"));
    assert.ok(CSS.includes("NEON OPEN-WORLD OVERHAUL"));
    assert.ok(app.document.querySelector(".content > .neon-showcase"));
    assert.ok(app.document.querySelector(".content > .categories-section#categories .category-grid"));
    assert.equal(app.document.querySelectorAll(".category-card").length, 3);
    const worker = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
    assert.match(worker, /motorboy-studio-v\d+/);
    assert.match(worker, /\.\/assets\/mother-console\.js/);
    assert.match(worker, /\.\/assets\/model-lab\.js/);
    assert.match(worker, /\.\/assets\/finance-lab\.js/);
    assert.match(worker, /\.\/assets\/vision-lab\.js/);
    assert.match(worker, /\.\/assets\/game-lab\.js/);
    assert.match(worker, /\.\/assets\/translation-lab\.js/);
    assert.match(worker, /motorboy-neon-rider\.jpg/);
    assert.match(worker, /motorboy-neon-city\.jpg/);
    assert.match(worker, /barlow-condensed-latin-900-italic\.woff2/);
    assert.match(worker, /mascot-offline\.js/);
    assert.match(worker, /mascot\.js/);
    assert.match(worker, /pose-offline\.webp/);
    assert.match(worker, /rcmb-avatar\.jpg/);
    assert.ok(CSS.includes('font-family: "Barlow Condensed"'));
    for (const asset of [
      "assets/mascot/rcmb_idle.webp",
      "assets/mascot/rcmb_think.webp",
      "assets/mascot/rcmb-avatar.jpg",
      "assets/mascot/ai-poses/pose-gemini.webp",
      "assets/mascot/ai-poses/pose-workers.webp",
      "assets/mascot/ai-poses/pose-public.webp",
      "assets/mascot/ai-poses/pose-offline.webp",
      "assets/mascot/ai-poses/pose-offline-media.webp"
    ]) {
      assert.ok(fs.existsSync(path.join(ROOT, asset)), `${asset} exists`);
    }
  } finally {
    app.close();
  }
});

test("initial shell shows no seed repositories in the live Repository Vault", () => {
  const app = harness();
  try {
    assert.equal(app.document.querySelectorAll(".repo-card").length, 0);
    assert.equal(app.document.querySelectorAll(".category-card").length, 3);
    assert.equal(app.document.querySelectorAll("[data-tool]").length, 6);
    assert.equal(app.document.querySelector("#statRepos").textContent, "—");
    assert.equal(app.document.querySelector("#statOffline").textContent, "—");
    assert.equal(app.document.querySelector("#navToolCount").textContent, "06");
    assert.equal(app.document.querySelector("#activeCore").textContent, "antiX-core");
    assert.match(app.document.querySelector("#systemRuntime").textContent, /19 callable tools/);
    assert.match(app.document.querySelector("#repositories").textContent, /Repositories จาก Git provider/);
    assert.match(app.document.querySelector("#repositories").textContent, /Dropbox archive vault/);
    assert.equal(app.document.querySelector("#repoDialog"), null);
    assert.equal(app.document.querySelector("[data-new-repo]"), null);
    const scripts = Array.from(app.document.scripts).filter((script) => script.src);
    assert.ok(scripts.every((script) => script.src.startsWith("https://motorboy.test/")));
  } finally {
    app.close();
  }
});

test("Repository Vault lists only live Git provider metadata and filters real results", async () => {
  const fetch = async (url) => {
    if (String(url).startsWith("/api/dropbox?action=status")) {
      return { ok: true, status: 200, json: async () => ({ ok: true, configured: false, connected: false }) };
    }
    if (String(url).startsWith("/api/git/repos?")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          provider: "github",
          login: "sirisakboy",
          repos: [
            { id: "1", fullName: "sirisakboy/MotorBoy-Studio", private: true, defaultBranch: "main", language: "JavaScript", updatedAt: "2026-12-02T00:00:00Z", htmlUrl: "https://github.com/sirisakboy/MotorBoy-Studio" },
            { id: "2", fullName: "sirisakboy/test-repo", private: false, defaultBranch: "dev", language: "TypeScript", updatedAt: "2026-12-01T00:00:00Z", htmlUrl: "https://attacker.example/forged" }
          ]
        })
      };
    }
    throw new Error(`Unexpected request ${url}`);
  };
  const app = harness({ fetch });
  try {
    app.click("#refreshGitRepositories");
    await waitFor(() => app.document.querySelectorAll("#repoGrid .repo-card").length === 2, "live Git repository list");
    assert.equal(app.document.querySelector("#repoHeadingCount").textContent, "2");
    assert.equal(app.document.querySelector("#statRepos").textContent, "02");
    assert.match(app.document.querySelector("#gitRepositoryStatus").textContent, /LIVE METADATA/);
    assert.equal(app.document.querySelectorAll("#repoGrid a.vault-repo-link").length, 1);
    assert.equal(app.document.querySelector("#repoGrid a.vault-repo-link").hostname, "github.com");
    assert.doesNotMatch(app.document.querySelector("#repoGrid").textContent, /workshop-os|ecu-diagnostic-suite/);

    setValue(app.window, "#repoSearch", "test-repo");
    assert.equal(app.document.querySelectorAll("#repoGrid .repo-card").length, 1);
    assert.match(app.document.querySelector("#repoGrid").textContent, /test-repo/);
    app.click("#resetFilters");
    assert.equal(app.document.querySelectorAll("#repoGrid .repo-card").length, 2);
  } finally {
    app.close();
  }
});

test("Dropbox Vault requires owner sign-in and displays files returned by its server integration", async () => {
  const calls = [];
  const fetch = async (url, options = {}) => {
    const parsed = new URL(String(url), "https://motorboy.test");
    const action = parsed.searchParams.get("action");
    calls.push({ action, url: parsed.href, options });
    if (action === "status" && !options.headers?.Authorization) {
      return { ok: false, status: 401, json: async () => ({ ok: false, configured: true, error: "owner_auth_required" }) };
    }
    if (action === "status") {
      return { ok: true, status: 200, json: async () => ({ ok: true, configured: true, connected: true, vaultExists: true, account: { displayName: "Sirisak" }, vaultPath: "/Repository Vault" }) };
    }
    if (action === "list") {
      return { ok: true, status: 200, json: async () => ({ ok: true, path: "/Repository Vault/Incoming", entries: [{ kind: "file", id: "real-file", name: "real-backup.zip", path: "/Repository Vault/Incoming/real-backup.zip", size: 2048, modifiedAt: "2026-12-02T00:00:00Z" }] }) };
    }
    throw new Error(`Unexpected Dropbox UI request ${parsed.href}`);
  };
  const app = harness({ fetch });
  let isOwner = false;
  app.window.MotorBoyCloud = {
    async init() {},
    getState: () => ({ user: isOwner ? { isOwner: true } : null }),
    async signInWithGoogle() { isOwner = true; return { isOwner: true }; },
    async getIdToken() { return "firebase-owner-id-token"; }
  };
  try {
    await waitFor(() => app.document.querySelector("#dropboxConnectionState").textContent === "OWNER SIGN-IN REQUIRED", "Dropbox owner login state");
    app.click("#dropboxOwnerSignIn");
    await waitFor(() => app.document.querySelector("#dropboxConnectionState").textContent === "CONNECTED · APP FOLDER", "Dropbox connected state");
    assert.match(app.document.querySelector("#dropboxStatusMessage").textContent, /Dropbox account/);
    assert.match(app.document.querySelector("#dropboxEntryList").textContent, /real-backup\.zip/);
    assert.equal(app.document.querySelector("#statOffline").textContent, "01");
    assert.ok(calls.filter((call) => call.options.headers?.Authorization).every((call) => call.options.headers.Authorization === "Bearer firebase-owner-id-token"));
    assert.equal(app.window.localStorage.getItem("dropbox_access_token"), null);
    assert.equal(app.window.sessionStorage.getItem("dropbox_refresh_token"), null);
  } finally {
    app.close();
  }
});

test("Dropbox archive upload requires explicit confirmation and goes only to Incoming", async () => {
  const calls = [];
  const fetch = async (url, options = {}) => {
    const parsed = new URL(String(url), "https://motorboy.test");
    const action = parsed.searchParams.get("action");
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ action, options, body, path: parsed.searchParams.get("path") });
    if (action === "status" && !options.headers?.Authorization) {
      return { ok: false, status: 401, json: async () => ({ ok: false, configured: true, error: "owner_auth_required" }) };
    }
    if (action === "status") {
      return { ok: true, status: 200, json: async () => ({ ok: true, configured: true, connected: true, vaultExists: true, account: { displayName: "Sirisak" }, vaultPath: "/Repository Vault" }) };
    }
    if (action === "list") {
      return { ok: true, status: 200, json: async () => ({ ok: true, path: "/Repository Vault/Incoming", entries: [{ kind: "file", id: "uploaded", name: "repo.zip", path: "/Repository Vault/Incoming/repo.zip", size: 4, modifiedAt: "2026-12-02T00:00:00Z" }] }) };
    }
    if (action === "upload-start") {
      return { ok: true, status: 200, json: async () => ({ ok: true, sessionId: "session-1", chunkBytes: 2097152, destinationFolder: "/Repository Vault/Incoming" }) };
    }
    if (action === "upload-finish") {
      return { ok: true, status: 200, json: async () => ({ ok: true, path: "/Repository Vault/Incoming/repo.zip", size: 4, storage: "Dropbox", repositorySync: "not-configured" }) };
    }
    throw new Error(`Unexpected Dropbox upload request: ${action}`);
  };
  const app = harness({ fetch });
  let isOwner = false;
  app.window.MotorBoyCloud = {
    async init() {},
    getState: () => ({ user: isOwner ? { isOwner: true } : null }),
    async signInWithGoogle() { isOwner = true; return { isOwner: true }; },
    async getIdToken() { return "firebase-owner-id-token"; }
  };
  try {
    app.window.confirm = () => true;
    await waitFor(() => app.document.querySelector("#dropboxConnectionState").textContent === "OWNER SIGN-IN REQUIRED", "Dropbox owner login state");
    app.click("#dropboxOwnerSignIn");
    await waitFor(() => app.document.querySelector("#dropboxConnectionState").textContent === "CONNECTED · APP FOLDER", "Dropbox ready state");

    const input = app.document.querySelector("#dropboxArchiveInput");
    const archive = new app.window.File([Uint8Array.from([1, 2, 3, 4])], "repo.zip", { type: "application/zip" });
    Object.defineProperty(input, "files", { configurable: true, value: [archive] });
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.equal(app.document.querySelector("#dropboxUploadButton").disabled, false);
    app.click("#dropboxUploadButton");
    await waitFor(() => calls.some((call) => call.action === "upload-finish"), "Dropbox archive commit");
    await waitFor(() => app.document.querySelector("#dropboxEntryList").textContent.includes("repo.zip"), "Dropbox Incoming refresh");

    const start = calls.find((call) => call.action === "upload-start");
    const finish = calls.find((call) => call.action === "upload-finish");
    assert.equal(start.body.confirmed, true);
    assert.equal(start.body.filename, "repo.zip");
    assert.equal(finish.body.filename, "repo.zip");
    assert.equal(finish.body.confirmed, true);
    assert.equal(finish.body.data, "AQIDBA==");
    assert.equal(finish.options.headers.Authorization, "Bearer firebase-owner-id-token");
    assert.match(app.document.querySelector("#dropboxUploadStatus").textContent, /Dropbox/);
    assert.equal(app.window.localStorage.getItem("motorboy.studio.dropbox.token"), null);
  } finally {
    app.close();
  }
});

test("Terminal JavaScript uses the same-origin QuickJS request and response contract", async () => {
  let request = null;
  const fetch = async (url, options = {}) => {
    if (String(url).startsWith("/api/dropbox?action=status")) return { ok: true, status: 200, json: async () => ({ ok: true, configured: false }) };
    if (url === "/api/tools/execute") {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        async json() { return { ok: true, result: { ok: true, result: 42, logs: [], limits: { timeoutMs: 1000, memoryBytes: 65536 } } }; }
      };
    }
    throw new Error(`Unexpected request ${url}`);
  };
  const app = harness({ fetch });
  try {
    app.click("[data-open-terminal]");
    setValue(app.window, "#terminalInput", "js 6 * 7");
    submit(app.window, "#terminalForm");
    await waitFor(() => app.document.querySelector("#terminalOutput").textContent.includes("=> 42"), "QuickJS terminal result");
    assert.equal(request.url, "/api/tools/execute");
    assert.equal(request.options.method, "POST");
    assert.equal(request.options.credentials, "same-origin");
    assert.equal(request.body.tool, "javascript_execute");
    assert.equal(request.body.arguments.source, "6 * 7");
    assert.match(app.document.querySelector("#terminalOutput").textContent, /QuickJS WASM isolate/);
  } finally {
    app.close();
  }
});

test("Developer Lab Python sends only selected text files and keeps download consent separate", async () => {
  const runs = [];
  const app = harness({
    pythonRun: async (message) => {
      runs.push(message);
      return {
        ok: true,
        stdout: "worker output",
        stderr: "",
        result: null,
        changedFiles: message.allowDownloads ? [{ operation: "write", name: "summary.txt", content: "generated output" }] : [],
        downloadsAllowed: message.allowDownloads,
        writeBlocked: !message.allowDownloads,
        runtime: "Pyodide 0.26.4"
      };
    }
  });
  try {
    app.click('[data-registry-tool="python"]');
    app.click("#registryRunTool");
    const file = new app.window.File(["selected text only"], "notes.txt", { type: "text/plain" });
    Object.defineProperty(app.document.querySelector("#pythonFiles"), "files", { configurable: true, value: [file] });
    app.click("[data-python-run]");
    await waitFor(() => runs.length === 1 && app.document.querySelector("#pythonStatus").textContent.includes("COMPLETE"), "Python run without download approval");
    assert.equal(runs[0].source, app.document.querySelector("#pythonSource").value);
    assert.equal(runs[0].files.length, 1);
    assert.equal(runs[0].files[0].name, "notes.txt");
    assert.equal(runs[0].files[0].content, "selected text only");
    assert.equal(runs[0].allowDownloads, false);
    assert.equal(app.document.querySelector("[data-python-download]").hidden, true);

    const consent = app.document.querySelector("#pythonAllowDownloads");
    consent.checked = true;
    consent.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    app.click("[data-python-run]");
    await waitFor(() => runs.length === 2 && !app.document.querySelector("[data-python-download]").hidden, "separately approved Python download");
    assert.equal(runs[1].allowDownloads, true);
    assert.equal(app.document.querySelector("[data-python-download]").hidden, false);
    app.click("[data-python-download]");
    assert.match(app.document.querySelector("#pythonStatus").textContent, /Download requested/);
  } finally {
    app.close();
  }
});

test("Terminal Python receives no host files and cannot download without Developer Lab approval", async () => {
  let runMessage = null;
  const app = harness({ pythonRun: async (message) => {
    runMessage = message;
    return { ok: true, stdout: "terminal python", stderr: "", result: null, changedFiles: [], downloadsAllowed: false, writeBlocked: false, runtime: "Pyodide 0.26.4" };
  } });
  try {
    app.click("[data-open-terminal]");
    setValue(app.window, "#terminalInput", "python print('safe')");
    submit(app.window, "#terminalForm");
    await waitFor(() => app.document.querySelector("#terminalOutput").textContent.includes("terminal python"), "Terminal Python output");
    assert.equal(runMessage.source, "print('safe')");
    assert.equal(runMessage.files.length, 0);
    assert.equal(runMessage.allowDownloads, false);
    assert.match(app.document.querySelector("#terminalOutput").textContent, /no network, host shell, or host files/);
  } finally {
    app.close();
  }
});

test("Terminal Study posts only HTTPS URLs accepted by the active allowlist", async () => {
  const requests = [];
  const fetch = async (url, options = {}) => {
    if (String(url).startsWith("/api/dropbox?action=status")) return { ok: true, status: 200, json: async () => ({ ok: true, configured: false }) };
    if (url === "/api/mascot/health") return { ok: true, status: 200, json: async () => ({ ok: true, ai: {}, source: {} }) };
    if (url === "/api/study/run") {
      requests.push({ url, options, body: JSON.parse(options.body) });
      return { ok: true, status: 200, json: async () => ({ ok: true, knowledge: { title: "Allowlisted note", summary: "Read-only result" } }) };
    }
    throw new Error(`Unexpected Study request ${url}`);
  };
  const app = harness({ fetch });
  app.window.MotorBoyStudy = {
    hasEnabledAllowlist: () => true,
    canStudyUrl: (url) => url === "https://study.example.test/manual/page"
  };
  try {
    app.click("[data-open-terminal]");
    setValue(app.window, "#terminalInput", "study http://study.example.test/manual/page");
    submit(app.window, "#terminalForm");
    assert.equal(requests.length, 0, "HTTP and non-allowlisted URLs must not be sent");

    setValue(app.window, "#terminalInput", "study https://study.example.test/manual/page");
    submit(app.window, "#terminalForm");
    await waitFor(() => requests.length === 1, "allowlisted Study request");
    await waitFor(() => app.document.querySelector("#terminalOutput").textContent.includes("[STUDY OK] Allowlisted note"), "Study response render");
    assert.equal(requests[0].options.method, "POST");
    assert.equal(requests[0].options.credentials, "same-origin");
    assert.equal(requests[0].body.url, "https://study.example.test/manual/page");
  } finally {
    app.close();
  }
});

test("mascot open_tool actions require a user click and reject targets outside the Studio allowlist", async () => {
  const chatActions = [
    { action: "open_tool", title: "Open JavaScript tool", summary: "Open the approved UI only.", data: { tool: "javascript" } },
    { action: "open_tool", title: "Open shell", summary: "Unapproved host target.", data: { tool: "shell" } }
  ];
  let chatIndex = 0;
  let toolExecuteCalls = 0;
  const fetch = async (url) => {
    if (String(url).startsWith("/api/dropbox?action=status")) return { ok: true, status: 200, json: async () => ({ ok: true, configured: false }) };
    if (url === "/api/mascot/health") return { ok: true, status: 200, json: async () => ({ ok: true, ai: {}, source: {} }) };
    if (url === "/api/tools/execute") { toolExecuteCalls += 1; throw new Error("Opening a tool must not execute it"); }
    if (url === "/api/mascot/chat") {
      const action = chatActions[chatIndex++];
      const responseText = ["Suggestion", "", "```garage_action", JSON.stringify(action), "```"].join("\n");
      const bytes = new TextEncoder().encode(`data: ${JSON.stringify({ response: responseText })}${String.fromCharCode(10, 10)}`);
      let sent = false;
      return {
        ok: true,
        status: 200,
        headers: { get: () => "text/event-stream" },
        body: { getReader: () => ({ async read() { if (sent) return { done: true }; sent = true; return { done: false, value: bytes }; } }) }
      };
    }
    throw new Error(`Unexpected mascot request ${url}`);
  };
  const app = harness({ fetch });
  try {
    setValue(app.window, "#mascotInput", "Open a tool");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelectorAll(".mascot-action-card").length === 1, "approved mascot action card");
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), false);
    assert.match(app.document.querySelector(".mascot-action-card").textContent, /ต้องกดปุ่มเอง/);
    assert.equal(toolExecuteCalls, 0);
    app.document.querySelector(".mascot-action-card .button-primary").click();
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), true);
    assert.match(app.document.querySelector(".mascot-action-card").textContent, /เปิดแล้ว · LOCAL UI ONLY/);
    assert.equal(toolExecuteCalls, 0);

    app.document.querySelector("#toolDialog").removeAttribute("open");
    setValue(app.window, "#mascotInput", "Open a shell");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelectorAll(".mascot-action-card").length === 2, "rejected mascot action card");
    const denied = app.document.querySelectorAll(".mascot-action-card")[1];
    assert.match(denied.textContent, /ไม่อยู่ใน Studio allowlist/);
    assert.doesNotMatch(denied.querySelector(".mascot-action-buttons").textContent, /เปิดใน MotorBoy Studio/);
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), false);
    assert.equal(toolExecuteCalls, 0);
  } finally {
    app.close();
  }
});

test("old local sample catalog data is preserved but never rendered or counted as Git repositories", () => {
  const samples = [{ id: "legacy-sample", name: "operator/legacy-sample", category: "developer", description: "Local-only sample" }];
  const app = harness({ repositories: samples });
  try {
    assert.equal(app.document.querySelectorAll("#repoGrid .repo-card").length, 0);
    assert.equal(app.document.querySelector("#statRepos").textContent, "—");
    assert.match(app.document.querySelector("#repoEmptyMessage").textContent, /Connect|เชื่อม/i);
    assert.deepEqual(JSON.parse(app.window.localStorage.getItem("motorboy.studio.catalog.v1")), samples);
  } finally {
    app.close();
  }
});

test("core switching and safe console operations keep sample metadata explicitly separate", () => {
  const app = harness();
  try {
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
    assert.match(output, /local sample catalog: 9 metadata entries \(not Git repositories\)/);
    assert.match(output, /No live Git provider repositories loaded/);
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

test("K-Line client is fail-closed for unsupported ROM, clear, and write operations and builds truthful ECU profiles", () => {
  const dom = new JSDOM("", { url: "https://motorboy.test/", runScripts: "outside-only" });
  try {
    dom.window.eval(KLINE_CLIENT);
    const kline = dom.window.MotorBoyKLine;
    const capabilities = kline.getCapabilities();
    assert.equal(capabilities.romRead.supported, false);
    assert.equal(capabilities.romRead.enabled, false);
    assert.equal(capabilities.dtcClear.enabled, false);
    assert.equal(capabilities.diagnosticJsonServerSave.supported, false);
    assert.equal(capabilities.diagnosticJsonServerSave.enabled, false);
    assert.equal(capabilities.romWrite.enabled, false);
    assert.equal(kline.readRom, undefined);
    assert.equal(kline.clearDtc, undefined);
    assert.equal(kline.write, undefined);
    assert.equal(kline.flash, undefined);

    const known = kline.describeDtcThai("7-1");
    assert.equal(known.meaningTh, "เซนเซอร์อุณหภูมิเครื่องยนต์ — สัญญาณต่ำ");
    assert.equal(known.translationStatus, "mapped-beta");
    assert.equal(kline.describeDtcThai("99-9"), null);
    assert.equal(kline.describeDtcThai("12-2"), null);

    const profile = kline.createDiagnosticProfile({
      mode: "webserial",
      identityReadAt: "2026-12-02T10:11:12.123Z",
      identity: {
        ecmId: "0104780D01",
        model: { model: "Lead 125", maker: "keihin", verified: true, partCode: "38770-PRIVATE-PN" }
      },
      liveFrame: { at: 1796206272123, fields: { rpm: { status: "ok", value: 3566 } } },
      dtc: {
        source: "real-ecu",
        beta: true,
        outcome: "faults",
        readAt: "2026-12-02T10:11:13.000Z",
        codes: [
          { label: "7-1", meaning: "engine temperature sensor, signal too low", critical: false },
          { label: "99-9", meaning: null, critical: false }
        ]
      }
    });
    assert.equal(profile.metadata.ecuId, "0104780D01");
    assert.equal(profile.metadata.readAt, "2026-12-02T10:11:12.123Z");
    assert.equal(profile.metadata.bike.model, "Lead 125");
    assert.equal(profile.metadata.bike.maker, "keihin");
    assert.equal(profile.metadata.protocol.baudRate, 10400);
    assert.equal(profile.metadata.source, "real-ecu-webserial");
    assert.equal(profile.observations.latestDtc.codes[0].meaningTh, "เซนเซอร์อุณหภูมิเครื่องยนต์ — สัญญาณต่ำ");
    assert.equal(profile.observations.latestDtc.codes[1].meaningTh, null);
    assert.equal(profile.rom.readSupported, false);
    assert.equal(profile.rom.fileSizeBytes, null);
    assert.equal(profile.rom.checksum, null);
    assert.equal(profile.rom.offsetMap, null);
    assert.equal(profile.safety.dtcClearEnabled, false);
    assert.equal(JSON.stringify(profile).includes("partCode"), false);
    assert.equal(kline.createDiagnosticProfile({ mode: "bench-self-test", identity: { ecmId: "0104780D01" }, at: "2026-12-02T10:11:12Z" }), null);
    assert.equal(kline.createDiagnosticProfile({ mode: "webserial", identity: { ecmId: "38770-K03-H01" }, at: "2026-12-02T10:11:12Z" }), null);
  } finally {
    dom.window.close();
  }
});

test("K-Line dialog displays only unverified Honda candidates and keeps ROM read, DTC clear, and BIN save disabled", async () => {
  const { SOURCE_REPO, SOURCE_BRANCH, SOURCE_REF, SOURCE_INDEX_URL, getHondaProfileCandidates } = require("../core/kline/honda-profile-candidates.js");
  const candidates = getHondaProfileCandidates();
  const app = harness({
    fetch: async (url) => url === "/api/kline/profile-candidates"
      ? {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            sourceRepo: SOURCE_REPO,
            sourceBranch: SOURCE_BRANCH,
            sourceRef: SOURCE_REF,
            sourceIndexUrl: SOURCE_INDEX_URL,
            profileCompatibilityConfirmed: false,
            romReadRangeInference: false,
            binaryContentReturned: false,
            candidates
          })
        }
      : { ok: false, status: 404, json: async () => ({ ok: false }) }
  });
  try {
    app.window.eval(KLINE_CLIENT);
    app.click('[data-registry-tool="k-line"]');
    app.click("#registryRunTool");
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), true);
    await waitFor(() => app.document.querySelectorAll("#klineProfileCandidate option").length === 5, "metadata-only Honda candidate index");
    const candidateSelect = app.document.querySelector("#klineProfileCandidate");
    candidateSelect.value = "MBS-DRAFT-K0FA103";
    candidateSelect.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    assert.match(app.document.querySelector("#klineCandidateDetails").textContent, /Candidate ROM ID: K0FA103.*ไม่ใช่ ECU ID/);
    assert.match(app.document.querySelector("#klineCandidateDetails").textContent, /ROM read range: ไม่มี/);
    assert.match(app.document.querySelector("#klineCandidateDetails").textContent, /ไม่ใช่ ROM read length/);
    assert.match(app.document.querySelector("#klineCandidateSourceLink").href, /651b64ec71415ffcabf10bb5663a33b2870ab339\/MOTORBOY-STUDIO-PROFILE-INDEX\.csv$/);
    assert.equal(app.document.querySelector('[data-kline-action="read-rom"]').disabled, true);
    assert.equal(app.document.querySelector('[data-kline-action="dtc-clear"]').disabled, true);
    assert.equal(app.document.querySelector("#klineSaveBinBtn").disabled, true);
    assert.equal(app.document.querySelector("#klineExportJsonBtn").disabled, true);
    assert.equal(app.document.querySelector("#klineSaveServerBtn").disabled, true);
    assert.equal(app.document.querySelector('[data-kline-action="rom-write"]'), null);
    assert.equal(app.document.querySelector('[data-kline-action="flash"]'), null);
    assert.match(app.document.querySelector(".kline-safety-panel").textContent, /Bench.*ข้อมูลสังเคราะห์/);
    assert.match(app.document.querySelectorAll(".kline-safety-panel")[0].textContent, /การลบโค้ดหรือรีเซ็ตไม่ปลดล็อก ROM READ/);
    app.document.querySelector('[data-kline-action="read-rom"]').dispatchEvent(new app.window.MouseEvent("click", { bubbles: true }));
    assert.match(app.document.querySelector("#klineOutput").value, /"framesSent": 0/);
    assert.match(app.document.querySelector("#klineOutput").value, /ROM READ ปิดไว้/);
    assert.match(app.document.querySelector("#klineOutput").value, /exact-match profile/);
    app.document.querySelector('[data-kline-action="dtc-clear"]').dispatchEvent(new app.window.MouseEvent("click", { bubbles: true }));
    assert.match(app.document.querySelector("#klineOutput").value, /"framesSent": 0/);
    assert.match(app.document.querySelector("#klineStatus").textContent, /DTC CLEAR ปิดไว้/);

    app.click('[data-kline-action="connect-bench"]');
    await waitFor(() => app.window.MotorBoyKLine.getState().connected, "K-Line Bench connection");
    assert.equal(app.window.MotorBoyKLine.getState().mode, "bench");
    assert.match(app.document.querySelector("#klineIdentifyBtn").textContent, /simulation/i);
    assert.match(app.document.querySelector("#klineDtcBtn").textContent, /simulation/i);
    app.click("#klineIdentifyBtn");
    await waitFor(() => app.document.querySelector("#klineOutput").value.includes('"source": "bench-simulation"'), "labelled Bench identity");
    assert.match(app.document.querySelector("#klineStatus").textContent, /BENCH SIMULATION/);
    assert.equal(app.document.querySelector("#klineExportJsonBtn").disabled, true);
    assert.equal(app.document.querySelector("#klineSaveServerBtn").disabled, true);

    app.click("#klineDtcBtn");
    await waitFor(() => app.document.querySelector("#klineOutput").value.includes('"step": "dtc.read"'), "Bench DTC read");
    assert.match(app.document.querySelector("#klineOutput").value, /bench-simulation/);
    assert.match(app.document.querySelector("#klineStatus").textContent, /BENCH SIMULATION/);
  } finally {
    await app.window.MotorBoyKLine?.disconnect?.();
    app.close();
  }
});

test("K-Line cloud SAVE stays fail-closed and never stores ECU scans in Shop Knowledge", async () => {
  const app = harness();
  try {
    app.window.eval(KLINE_CLIENT);
    let mode = "disconnected";
    let shopKnowledgeWrites = 0;
    const originalClient = app.window.MotorBoyKLine;
    app.window.MotorBoyKLine = Object.freeze({
      ...originalClient,
      getState: () => ({ connected: mode === "webserial", mode, sessionState: mode === "webserial" ? "ready" : "closed", liveRunning: false }),
      isWebSerialAvailable: () => true,
      async connectWebSerial() { mode = "webserial"; return { ok: true, mode }; },
      async identify() {
        return {
          ecmId: "0104780D01",
          source: "id_frame",
          model: { model: "Unverified Test Name", maker: "keihin", verified: false, partCode: "38770-DO-NOT-USE" }
        };
      },
      async disconnect() { mode = "disconnected"; return { ok: true, mode }; }
    });
    app.window.MotorBoyCloud = {
      getState: () => ({ user: { isOwner: true } }),
      async saveShopKnowledgeRecord() { shopKnowledgeWrites += 1; throw new Error("K-Line data must never use Shop Knowledge"); }
    };

    app.click('[data-registry-tool="k-line"]');
    app.click("#registryRunTool");
    assert.equal(app.document.querySelector("#klineSaveServerBtn").disabled, true);
    app.click('[data-kline-action="connect-webserial"]');
    await waitFor(() => app.window.MotorBoyKLine.getState().connected && !app.document.querySelector("#klineIdentifyBtn").disabled, "stubbed WebSerial session");
    app.click("#klineIdentifyBtn");
    await waitFor(() => app.document.querySelector("#klineOutput").value.includes('"source": "real-ecu"'), "stubbed ECU identity");
    assert.equal(app.document.querySelector("#klineExportJsonBtn").disabled, false);
    assert.equal(app.document.querySelector("#klineSaveServerBtn").disabled, true, "owner sign-in must not enable the unprovisioned scan store");
    app.window.dispatchEvent(new app.window.CustomEvent("motorboy:cloud-state"));
    assert.equal(app.document.querySelector("#klineSaveServerBtn").disabled, true, "cloud owner-state updates must not enable ECU scan SAVE");
    assert.match(app.document.querySelector("#klineSaveServerBtn").title, /private ECU Scan Storage/);

    // Exercise the handler even if a script or stale UI manually enables the button.
    const cloudSaveButton = app.document.querySelector("#klineSaveServerBtn");
    cloudSaveButton.disabled = false;
    app.click("#klineSaveServerBtn");
    await waitFor(() => app.document.querySelector("#klineOutput").value.includes('"action": "save-server-profile"'), "blocked cloud save action");
    assert.match(app.document.querySelector("#klineOutput").value, /ห้ามบันทึกข้อมูลรถใน Shop Knowledge/);
    assert.equal(shopKnowledgeWrites, 0);

    const jsonExportButton = app.document.querySelector("#klineExportJsonBtn");
    const downloadedFiles = [];
    const originalAnchorClick = app.window.HTMLAnchorElement.prototype.click;
    app.window.HTMLAnchorElement.prototype.click = function captureDownload() { downloadedFiles.push(this.download); };
    try {
      assert.equal(jsonExportButton.disabled, false);
      app.click("#klineExportJsonBtn");
      await waitFor(() => app.document.querySelector("#klineOutput").value.includes('"storage": "local-download"') || app.document.querySelector("#klineStatus").textContent.startsWith("ไม่สำเร็จ"), "local diagnostic JSON export result");
    } finally {
      app.window.HTMLAnchorElement.prototype.click = originalAnchorClick;
    }
    const exported = JSON.parse(app.document.querySelector("#klineOutput").value);
    assert.equal(exported.storage, "local-download");
    assert.match(exported.fileName, /^ECU-0104780D01-.*\.json$/);
    assert.deepEqual(downloadedFiles, [exported.fileName]);
    assert.equal(shopKnowledgeWrites, 0);
  } finally {
    await app.window.MotorBoyKLine?.disconnect?.();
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

    setValue(app.window, "#encoderInput", "/w==");
    app.click('[data-encoder-action="base64-decode"]');
    assert.match(app.document.querySelector("#encoderStatus").textContent, /ไม่สำเร็จ/);
    assert.equal(app.document.querySelector("#encoderOutput").value, "");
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
      keys: async () => ["motorboy-studio-v1", "motorboy-studio-v2", "motorboy-studio-v3"],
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
  assert.deepEqual(deleted, ["motorboy-studio-v1", "motorboy-studio-v2", "motorboy-studio-v3"]);

  let responsePromise;
  handlers.fetch({
    request: { method: "GET", url: "https://motorboy.test/", mode: "navigate" },
    respondWith(promise) { responsePromise = promise; }
  });
  assert.deepEqual(await responsePromise, { cached: "root" });

  let apiWasIntercepted = false;
  handlers.fetch({
    request: { method: "GET", url: "https://motorboy.test/api/runtime-inventory", mode: "cors" },
    respondWith() { apiWasIntercepted = true; }
  });
  assert.equal(apiWasIntercepted, false, "API responses must bypass the app-shell cache");
});

test("Vercel config retains CSP and service-worker cache controls", () => {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const headers = Object.fromEntries(config.headers[0].headers.map((header) => [header.key, header.value]));
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.match(headers["Content-Security-Policy"], /default-src 'self'/);
  assert.match(headers["Content-Security-Policy"], /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(headers["Content-Security-Policy"], /worker-src 'self'/);
  assert.match(headers["Content-Security-Policy"], /connect-src 'self'/);
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.match(headers["Permissions-Policy"], /usb=\(self\)/);
  assert.match(headers["Permissions-Policy"], /serial=\(self\)/);
  assert.match(headers["Permissions-Policy"], /bluetooth=\(self\)/);
  assert.doesNotMatch(headers["Permissions-Policy"], /(?:usb|serial|bluetooth)=\(\)/);
  assert.equal(config.headers[1].source, "/sw.js");
  assert.match(config.headers[1].headers[0].value, /no-store/);
});

test("Pyodide runtime is pinned same-origin, cached on demand, and ships license texts", () => {
  const worker = fs.readFileSync(path.join(ROOT, "assets/python-worker.js"), "utf8");
  const adapter = fs.readFileSync(path.join(ROOT, "assets/python-runner.js"), "utf8");
  const serviceWorker = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const notices = fs.readFileSync(path.join(ROOT, "assets/pyodide/THIRD-PARTY-NOTICES.md"), "utf8");
  assert.ok(worker.includes('PYODIDE_VERSION = "0.26.4"'));
  assert.ok(worker.includes('new URL("./pyodide/", self.location.href)'));
  assert.ok(worker.includes("Python network access is disabled"));
  assert.ok(adapter.includes("new window.Worker(WORKER_URL.href"));
  const cacheNameMatch = /const CACHE_NAME = "(motorboy-studio-v\d+)"/.exec(serviceWorker);
  assert.ok(cacheNameMatch, "sw.js must define a versioned CACHE_NAME");
  assert.match(cacheNameMatch[1], /^motorboy-studio-v\d+$/);
  assert.ok(serviceWorker.includes("./assets/rcmb-brand.js"));
  assert.ok(serviceWorker.includes("./assets/python-runner.js"));
  assert.ok(serviceWorker.includes("./assets/python-worker.js"));
  assert.ok(serviceWorker.includes("caches.open(CACHE_NAME)"));
  assert.ok(notices.includes("Apache-2.0"));
  assert.ok(notices.includes("MPL-2.0"));
  assert.ok(notices.includes("StackFrame"));
  assert.ok(notices.includes("Emscripten 3.1.58"));
  assert.ok(notices.includes("CPython 3.12.1"));
  for (const license of [
    "LICENSE-APACHE-2.0",
    "LICENSE-MPL-2.0",
    "LICENSE-STACKFRAME-MIT",
    "LICENSE-EMSCRIPTEN",
    "LICENSE-PYTHON-PSF-2.0"
  ]) {
    assert.ok(fs.statSync(path.join(ROOT, "assets/pyodide", license)).size > 1000, `${license} contains the complete text`);
  }
  assert.equal(fs.existsSync(path.join(ROOT, "assets/pyodide/README.md")), false);
  assert.doesNotMatch(worker + adapter, /cdn\\.jsdelivr\\.net|unpkg\\.com|pyodide\\.org/);
});

test("Provider Adapter Foundation exposes a local mock contract without credentials or network access", async () => {
  const app = harness();
  try {
    const panel = app.document.querySelector(".provider-adapter");
    assert.ok(panel);
    assert.equal(panel.querySelector("#providerAdapterTitle").textContent, "Local Mock Provider");
    assert.equal(panel.querySelector("#providerAdapterState").textContent, "MOCK READY");
    assert.match(panel.querySelector("#providerCapabilities").textContent, /CHAT/);
    assert.match(panel.querySelector("#providerCapabilities").textContent, /STREAMING SIMULATION/);
    assert.equal(panel.querySelectorAll("input[type=password], input[name*=key i], input[name*=token i]").length, 0);

    let networkCalls = 0;
    app.window.fetch = () => { networkCalls += 1; return Promise.reject(new Error("Network must not be used")); };
    panel.querySelector("[data-provider-health-check]").click();
    await waitFor(() => panel.querySelector("#providerHealthResult").dataset.result === "success", "mock provider health result");

    assert.equal(panel.querySelector("#providerAdapterState").textContent, "MOCK HEALTHY");
    assert.match(panel.querySelector("#providerHealthResult").textContent, /ไม่มีการเชื่อมต่อเครือข่าย/);
    assert.equal(networkCalls, 0);
    assert.equal(app.window.localStorage.getItem("motorboy.studio.provider.credentials.v1"), null);
  } finally {
    app.close();
  }
});


test("Deployment Runtime panel displays only read-only serverless runtime metadata", async () => {
  const app = harness();
  try {
    app.window.fetch = async (url, options) => {
      assert.equal(url, "/api/runtime-inventory");
      assert.equal(options.method, "GET");
      assert.equal(options.credentials, "same-origin");
      return {
        ok: true,
        async json() {
          return {
            schemaVersion: 1,
            provider: "Vercel",
            runtime: { name: "Node.js Serverless Function", majorVersion: 22, platform: "linux", architecture: "x64" },
            capabilities: { serverlessFunction: true }
          };
        }
      };
    };
    app.document.querySelector("[data-runtime-inventory-check]").click();
    await waitFor(() => app.document.querySelector("#deploymentRuntimeStatus").textContent === "RUNTIME AVAILABLE", "runtime inventory state");
    assert.equal(app.document.querySelector("#runtimeProvider").textContent, "Vercel");
    assert.equal(app.document.querySelector("#runtimeName").textContent, "Node.js Serverless Function 22");
    assert.equal(app.document.querySelector("#runtimePlatform").textContent, "linux");
    assert.equal(app.document.querySelector("#runtimeArchitecture").textContent, "x64");
    assert.match(app.document.querySelector("#deploymentRuntimeSummary").textContent, /ไม่ใช่ Shell/);
  } finally {
    app.close();
  }
});

test("Deployment Runtime panel handles unavailable endpoint without claiming host tools are installed", async () => {
  const app = harness();
  try {
    app.window.fetch = async () => ({ ok: false, status: 404 });
    app.document.querySelector("[data-runtime-inventory-check]").click();
    await waitFor(() => app.document.querySelector("#deploymentRuntimeStatus").textContent === "UNAVAILABLE", "runtime inventory error");
    assert.equal(app.document.querySelector("#runtimeProvider").textContent, "Unknown");
    assert.match(app.document.querySelector("#deploymentRuntimeNote").textContent, /HTTP 404/);
  } finally {
    app.close();
  }
});


test("Deployment runtime API returns bounded read-only serverless metadata", () => {
  const runtimeInventory = require("../api/runtime-inventory");
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = "1";
  const res = {
    headers: {},
    statusCode: null,
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };

  try {
    runtimeInventory({ method: "GET" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["content-type"], "application/json; charset=utf-8");
    assert.equal(res.headers["cache-control"], "no-store, max-age=0");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.body.schemaVersion, 1);
    assert.equal(res.body.provider, "Vercel");
    assert.equal(res.body.runtime.name, "Node.js Serverless Function");
    assert.equal(res.body.runtime.majorVersion, Number(process.versions.node.split(".")[0]));
    assert.equal(res.body.runtime.platform, process.platform);
    assert.equal(res.body.runtime.architecture, process.arch);
    assert.ok(Number.isFinite(Date.parse(res.body.checkedAt)));

    const inventory = Object.fromEntries(res.body.inventory.map((item) => [item.id, item]));
    for (const id of ["git-cli", "python", "java", "adb"]) {
      assert.equal(inventory[id].status, "unknown");
      assert.equal(inventory[id].reason, "host-binary-inventory-not-exposed");
    }
    assert.equal(inventory["serial-usb"].status, "unknown");
    assert.equal(inventory["serial-usb"].reason, "cloud-hardware-access-not-exposed");
    assert.equal(res.body.capabilities.arbitraryCommandExecution, "not-exposed");
    assert.equal(res.body.capabilities.interactiveShell, "not-exposed");
    assert.equal(res.body.capabilities.persistentHostAccess, "not-available");
    assert.equal(res.body.capabilities.hostBinaryInventory, "not-probed");
    assert.equal(res.body.capabilities.usbSerialAccess, "not-available");
    assert.equal(JSON.stringify(res.body).toLowerCase().includes("secret"), false);
    assert.equal(JSON.stringify(res.body).toLowerCase().includes("token"), false);
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
  }
});

test("Deployment runtime API rejects non-GET requests", () => {
  const runtimeInventory = require("../api/runtime-inventory");
  const res = {
    headers: {},
    statusCode: null,
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
  runtimeInventory({ method: "POST" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET");
  assert.deepEqual(res.body, { error: "method_not_allowed" });
});

test("MotorBoy Studio AI exposes the requested mascot information architecture without NEXUS naming", () => {
  const app = harness();
  try {
    const section = app.document.querySelector("#studio-ai");
    assert.ok(section);
    assert.ok(app.document.querySelector('[data-scroll-target="studio-ai"]'));
    assert.match(section.textContent, /MotorBoy Studio AI/);
    assert.equal(app.document.body.textContent.includes("MOTORBOY NEXUS"), false);
    assert.equal(app.document.body.textContent.toLowerCase().includes("motorboy nexus"), false);
    for (const label of [
      "WORKSHOP", "RCMB Workshop Assistant",
      "VEHICLE CENTER", "Diagnostic Knowledge",
      "PARTS & INVENTORY", "Parts Knowledge",
      "MOTORBOY AI", "RCMB Mascot", "AI Workshop Assistant",
      "Knowledge Center", "Technical Library", "MotorBoy Studio",
      "AI Home", "Analysis", "Tools", "ตอบภาษาอีสานเป็นหลัก"
    ]) {
      assert.ok(section.textContent.includes(label), `missing ${label}`);
    }
    assert.equal(section.querySelectorAll("[data-studio-context]").length, 10);
    assert.ok(section.querySelector("#mascotForm"));
    assert.ok(section.querySelector("#mascotMessages"));
    assert.match(section.querySelector("#mascotMessages").textContent, /motorboy-shop/);
    assert.ok(section.querySelector("#mascotPose").src.endsWith("/assets/mascot/rcmb-poses/01_idle.webp"));
    const scripts = Array.from(app.document.scripts).map((script) => script.getAttribute("src"));
    assert.ok(scripts.includes("./assets/mascot-offline.js"));
    assert.ok(scripts.includes("./assets/rcmb-brand.js"));
    assert.ok(scripts.includes("./assets/mascot.js"));
    assert.ok(scripts.indexOf("./assets/rcmb-brand.js") < scripts.indexOf("./assets/mascot.js"));
  } finally {
    app.close();
  }
});

test("RCMB Studio Brand Core loads from server health and gates operation-state poses", async () => {
  const profile = require("../core/mascot/brand").getMascotBrandHealth();
  const fetch = async (url) => {
    if (String(url).startsWith("/api/dropbox?action=status")) {
      return { ok: true, status: 200, json: async () => ({ ok: true, configured: false, connected: false }) };
    }
    if (String(url) === "/api/mascot/health") {
      return { ok: true, status: 200, json: async () => ({ ok: true, brand: profile, ai: {}, source: {} }) };
    }
    return { ok: false, status: 404, json: async () => ({ ok: false, error: "not_found" }) };
  };
  const app = harness({ fetch });
  try {
    await waitFor(() => app.window.MotorBoyMascot.getBrandProfile()?.coreVersion === "1.0.0", "RCMB brand profile");
    const loaded = app.window.MotorBoyMascot.getBrandProfile();
    assert.equal(loaded.appId, "motorboy-studio");
    assert.equal(loaded.coreStatus, "draft");
    assert.equal(loaded.defaultResponseLanguage, "isan");
    assert.match(app.document.querySelector("#mascotBackendStatus").textContent, /RCMB Core 1\.0\.0 · DRAFT/);

    const image = app.document.querySelector("#mascotPose");
    assert.equal(app.window.MotorBoyMascot.setInteractionState("success"), false, "AI output alone is not verified operation success");
    assert.equal(image.dataset.rcmbState, "idle");
    assert.equal(app.window.MotorBoyMascot.setInteractionState("processing"), false, "processing needs a live host operation id");
    assert.equal(app.window.MotorBoyMascot.setInteractionState("processing", { operationId: "test-op-1" }), true);
    assert.equal(image.dataset.rcmbState, "processing");
    assert.ok(image.src.endsWith("/assets/mascot/rcmb-poses/05_working.webp"));
    assert.equal(app.window.MotorBoyMascot.setInteractionState("success", { verified: true }), true);
    assert.equal(image.dataset.rcmbState, "success");
    assert.ok(image.src.endsWith("/assets/mascot/rcmb-poses/09_success.webp"));
  } finally {
    app.close();
  }
});

test("RCMB 12-pose WebP bundle is transparent, compact, and included in offline cache", () => {
  const serviceWorker = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const names = [
    "01_idle", "02_welcome", "03_explain", "04_think", "05_working", "06_scanning",
    "07_connecting", "08_waiting", "09_success", "10_alert", "11_error", "12_tired_happy"
  ];
  for (const name of names) {
    const relative = `assets/mascot/rcmb-poses/${name}.webp`;
    const image = fs.readFileSync(path.join(ROOT, relative));
    assert.equal(image.toString("ascii", 0, 4), "RIFF", `${name} is a WebP container`);
    assert.equal(image.toString("ascii", 8, 12), "WEBP", `${name} is a WebP image`);
    assert.ok(image.length < 250_000, `${name} remains optimized`);
    assert.ok(serviceWorker.includes(`./${relative}`), `${name} is cached for offline presentation`);
  }
});

test("mascot context navigation sets real prompt context and local knowledge links", () => {
  const app = harness();
  try {
    const mascot = app.window.MotorBoyMascot;
    mascot.setContext("parts", { prompt: true, focus: false });
    assert.equal(app.document.querySelector("#mascotContextTitle").textContent, "Parts & Inventory · Parts Knowledge");
    assert.match(app.document.querySelector("#mascotInput").value, /อะไหล่/);
    assert.equal(app.document.querySelector('[data-studio-context="parts"]').getAttribute("aria-pressed"), "true");
    assert.equal(app.document.querySelector('[data-studio-context="home"]').getAttribute("aria-pressed"), "false");

    app.click('[data-studio-context="knowledge"]');
    assert.equal(app.document.querySelector("#shop-ai").id, "shop-ai");
    app.click('[data-studio-context="tools"]');
    assert.equal(app.document.querySelector("#tools").id, "tools");
  } finally {
    app.close();
  }
});

test("mascot action parser keeps suggestions inert and strips malformed action payloads", () => {
  const app = harness();
  try {
    const parsed = app.window.MotorBoyMascot.parseActions([
      "คำตอบก่อน action",
      "```garage_action",
      JSON.stringify({
        action: "create_job",
        title: "เปิดเคส Wave 125i",
        summary: "รอยืนยัน",
        data: { bikeModel: "Wave 125i" }
      }),
      "```",
      "```garage_action",
      JSON.stringify({ action: "drop_database", title: "ห้ามรัน" }),
      "```",
      "```garage_action",
      "{not-json}",
      "```",
      "คำตอบหลัง action",
      "<!--SUGGESTIONS:[\"เช็กแบตต่อ\",\"เปิดงานใหม่\",\"ดูสต็อก\"]-->"
    ].join("\n"));
    assert.equal(parsed.text, "คำตอบก่อน action\n\nคำตอบหลัง action");
    assert.equal(parsed.actions.length, 1);
    assert.equal(parsed.actions[0].action, "create_job");
    assert.equal(parsed.actions.some((action) => action.action === "drop_database"), false);
    assert.match(app.window.MotorBoyMascot.responseMetaLabel({
      source: "offline_isan",
      model: "Local-0.1",
      departmentName: "แผนกช่างคุย",
      grounded: true
    }), /OFFLINE ISAN · Local-0\.1 · แผนกช่างคุย · GROUNDED/);
  } finally {
    app.close();
  }
});

test("mascot sends real Shop AI Database context and renders confirmed action cards", async () => {
  let chatBody = null;
  const app = harness({
    fetch: async (url, init = {}) => {
      if (String(url).includes("health")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            source: { commit: "be3a6c0e215b6242619cc39c641585433c2cdfab" },
            ai: { geminiKeyConfigured: false }
          })
        };
      }
      chatBody = JSON.parse(init.body);
      const events = [
        { response: "ตรวจแบตเตอรี่ก่อน\n```garage_action\n" + JSON.stringify({
          action: "create_job",
          title: "เปิดเคสตรวจแบตเตอรี่",
          summary: "รอยืนยันก่อนบันทึกงาน",
          data: { bikeModel: "Wave 125i" }
        }) + "\n```" },
        { meta: {
          source: "offline_isan",
          model: "Local-0.1",
          departmentName: "แผนกช่างคุย",
          grounded: true,
          realShopData: true,
          mediaAnalyzed: null
        } }
      ];
      return {
        ok: true,
        body: new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          }
        })
      };
    }
  });
  try {
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "knowledge seed");
    setValue(app.window, "#mascotInput", "แบตเตอรี่ yếu ต้องตรวจอะไร");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelector("#mascotMessages").textContent.includes("ตรวจแบตเตอรี่ก่อน"), "mascot response");
    assert.ok(chatBody);
    assert.match(chatBody.screenContext.title, /MotorBoy Studio AI/);
    assert.equal(chatBody.screenContext.id, "home");
    assert.ok(chatBody.storeContext.inventoryStats.totalItems >= 4);
    assert.ok(chatBody.storeContext.centralKnowledge.length >= 1);
    assert.ok(chatBody.storeContext.centralKnowledge.every((record) => record.title && record.content));
    assert.ok(Array.isArray(chatBody.knowledgeRecords));
    assert.ok(chatBody.knowledgeRecords.length >= 1);
    assert.ok(chatBody.centralKnowledge.length >= 1);
    assert.ok(chatBody.centralKnowledge.every((record) => (
      typeof record.bikeModel === "string" && typeof record.symptomPattern === "string"
      && typeof record.recommendedParts !== "undefined"
    )));
    const battery = chatBody.centralKnowledge.find((record) => record.bikeModel.includes("BAT-12V-60"));
    assert.ok(battery);
    assert.match(battery.symptomPattern, /ราคา 2890 บาท/);
    assert.match(battery.symptomPattern, /สต็อก 8/);
    assert.ok(chatBody.memories.length >= 1);
    assert.ok(chatBody.memories.every((memory) => typeof memory.text === "string" && memory.text.length > 0));
    assert.equal(chatBody.history.length, 0);
    assert.equal(chatBody.dialect, "isan", "RCMB browser requests use the persistent Isan profile");
    const message = app.document.querySelector("#mascotMessages").lastElementChild;
    assert.equal(message.querySelector(".mascot-action-card").hidden, false);
    assert.match(message.textContent, /เปิดเคสตรวจแบตเตอรี่/);
    assert.match(message.textContent, /ยังไม่รันใน Studio/);
    assert.equal(message.querySelectorAll(".mascot-action-card").length, 1);
    assert.equal(message.querySelector(".mascot-bubble").textContent.includes("garage_action"), false);
    assert.match(message.querySelector(".mascot-message-meta").textContent, /OFFLINE ISAN/);
    assert.match(message.querySelector(".mascot-message-meta").textContent, /GROUNDED/);
    assert.equal(app.document.querySelector("#mascotInput").readOnly, false);
  } finally {
    app.close();
  }
});

test("mascot falls back to bundled Local-0.1 when the server is unreachable", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "knowledge seed");
    setValue(app.window, "#mascotInput", "จักรยานไฟฟ้าชาร์จไม่เข้า");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelector("#mascotMessages").textContent.includes("LOCAL-0.1 · OFFLINE FALLBACK"), "offline fallback");
    const message = app.document.querySelector("#mascotMessages").lastElementChild;
    assert.match(message.textContent, /\[AI ออฟไลน์ร้าน · ภาษาอีสาน · Local-0\.1\]/);
    assert.match(message.textContent, /ที่ชาร์จ\/พอร์ต\/BMS/);
    assert.match(message.querySelector(".mascot-message-meta").textContent, /OFFLINE FALLBACK/);
    assert.match(app.document.querySelector("#mascotHealth").textContent, /LOCAL-0\.1 READY/);
  } finally {
    app.close();
  }
});

test("mascot HTTP rate limits stay visible and never masquerade as offline answers", async () => {
  const app = harness({
    fetch: async (url) => {
      if (String(url).includes("health")) {
        return { ok: true, json: async () => ({ ok: true, ai: { geminiKeyConfigured: false }, source: {} }) };
      }
      return {
        ok: false,
        status: 429,
        headers: { get: () => "application/json; charset=utf-8" },
        json: async () => ({ ok: false, error: "rate_limited" })
      };
    }
  });
  try {
    setValue(app.window, "#mascotInput", "วันนี้วันอะไร");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelector("#mascotMessages").textContent.includes("ส่งคำถามถี่เกินไป"), "rate-limit message");
    const message = app.document.querySelector("#mascotMessages").lastElementChild;
    assert.equal(message.classList.contains("error"), true);
    assert.match(message.querySelector(".mascot-message-meta").textContent, /NOT ANSWERED/);
    assert.equal(message.textContent.includes("[AI ออฟไลน์ร้าน"), false);
  } finally {
    app.close();
  }
});

test("mascot image attachment rejects oversized or unsupported files before upload", async () => {
  const app = harness();
  try {
    const input = app.document.querySelector("#mascotImageFile");
    const error = app.document.querySelector("#mascotImageError");
    const large = new app.window.File(
      [new Uint8Array(2 * 1024 * 1024 + 1)],
      "large.png",
      { type: "image/png" }
    );
    Object.defineProperty(input, "files", { configurable: true, value: [large] });
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    await waitFor(() => error.textContent.includes("2 MB"), "oversized image warning");
    assert.equal(app.document.querySelector("#mascotImagePreview").hidden, true);
    assert.equal(app.document.querySelector("#mascotImagePreview").hasAttribute("src"), false);

    const unsupported = new app.window.File(["not an image"], "notes.txt", { type: "text/plain" });
    Object.defineProperty(input, "files", { configurable: true, value: [unsupported] });
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    await waitFor(() => error.textContent.includes("JPEG"), "unsupported image warning");
    assert.equal(app.document.querySelector("#mascotImagePreview").hidden, true);
  } finally {
    app.close();
  }
});


test("terminal tool commands close the drawer and expose all nine callable tools", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "knowledge seed records");
    app.click("[data-open-terminal]");
    setValue(app.window, "#terminalInput", "tools");
    submit(app.window, "#terminalForm");
    const output = app.document.querySelector("#terminalOutput").textContent;
    for (const id of ["dtc", "vin", "json", "base64", "hash", "catalog", "knowledge", "javascript", "typescript"]) {
      assert.match(output, new RegExp(id));
    }

    app.click('[data-terminal-quick="dtc P0300"]');
    app.click('[data-terminal-quick="quota"]');
    const quickOutput = app.document.querySelector("#terminalOutput").textContent;
    assert.match(quickOutput, /\[LOCAL DTC\] P0300/);
    assert.match(quickOutput, /Random or multiple cylinder misfire/);
    assert.match(quickOutput, /Free-Tier Quota Monitor/);

    setValue(app.window, "#terminalInput", "tool javascript");
    submit(app.window, "#terminalForm");
    assert.equal(app.document.querySelector("#terminalDrawer").classList.contains("open"), false);
    assert.equal(app.document.querySelector("#main-content").hasAttribute("inert"), false);
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), true);
    assert.ok(app.document.querySelector("#javascriptSource"));
  } finally {
    app.close();
  }
});

test("catalog health treats inherited object keys as invalid categories", () => {
  const app = harness({
    repositories: [{
      id: "hostile-category",
      name: "hostile/category",
      category: "constructor",
      subcategory: "Invalid",
      language: "Text",
      branch: "main",
      files: 0,
      size: "0 B",
      updatedAt: Date.now(),
      offline: false,
      private: false,
      core: "antiX-core",
      description: "Malformed category from local storage"
    }]
  });
  try {
    app.click('[data-tool="catalog"]');
    const invalid = app.document.querySelector("#catalogHealth div:nth-child(3) strong");
    assert.equal(invalid.textContent, "1");
    assert.match(app.document.querySelector("#catalogResult").className, /warning/);
  } finally {
    app.close();
  }
});

test("knowledge import sanitizes prototype-like type keys instead of inheriting metadata", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelectorAll(".knowledge-card").length === 4, "knowledge seed records");
    app.window.confirm = () => true;
    const records = [{
      id: "import-prototype-type",
      title: "Prototype type record",
      type: "__proto__",
      content: "ต้องถูก normalize เป็น memory ไม่ใช่ object ที่ 상속จาก Object.prototype",
      tags: []
    }];
    const file = new app.window.File([JSON.stringify({ records })], "knowledge.json", { type: "application/json" });
    const input = app.document.querySelector("#knowledgeImportFile");
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "05", "prototype-like knowledge import");
    const card = app.document.querySelector('[data-knowledge-id="import-prototype-type"]');
    assert.ok(card);
    assert.match(card.querySelector(".knowledge-type").className, /memory/);
    assert.doesNotMatch(card.querySelector(".knowledge-type").className, /__proto__/);
    assert.match(card.querySelector(".knowledge-type").textContent, /Customer Memory/);
  } finally {
    app.close();
  }
});

test("mascot privacy stays unknown when health does not prove public-AI status", async () => {
  const app = harness({
    fetch: async (url) => {
      if (String(url).includes("health")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            source: { commit: "be3a6c0e215b6242619cc39c641585433c2cdfab" },
            ai: { geminiKeyConfigured: false }
          })
        };
      }
      throw new Error("chat not used");
    }
  });
  try {
    await waitFor(() => app.document.querySelector("#mascotHealth").textContent.includes("CASCADE READY"), "health response");
    assert.match(app.document.querySelector("#mascotPrivacyStatus").textContent, /unknown/);
    assert.doesNotMatch(app.document.querySelector("#mascotPrivacyNote").textContent, /อาจใช้ Public AI —/);
  } finally {
    app.close();
  }
});

test("mascot uses Local-0.1 for static-host HTML fallbacks instead of parsing the page as SSE", async () => {
  const app = harness({
    fetch: async (url) => {
      if (String(url).includes("health")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            source: { commit: "be3a6c0e215b6242619cc39c641585433c2cdfab" },
            ai: { publicAiFallback: { enabled: false } }
          })
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => String(name).toLowerCase() === "content-type" ? "text/html; charset=utf-8" : "" },
        text: async () => "<!doctype html><title>static fallback</title>"
      };
    }
  });
  try {
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "knowledge seed records");
    setValue(app.window, "#mascotInput", "จักรยานไฟฟ้าชาร์จไม่เข้า");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelector("#mascotMessages").textContent.includes("LOCAL-0.1 · OFFLINE FALLBACK"), "static-host fallback");
    const message = app.document.querySelector("#mascotMessages").lastElementChild;
    assert.equal(message.classList.contains("error"), false);
    assert.match(message.textContent, /Local-0\.1/);
    assert.match(app.document.querySelector("#mascotPrivacyStatus").textContent, /disabled/);
  } finally {
    app.close();
  }
});

test("PWA manifest ships raster and maskable icons for installability", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  const icons = manifest.icons || [];
  assert.ok(icons.some((icon) => icon.sizes === "192x192" && icon.type === "image/png"));
  assert.ok(icons.some((icon) => icon.sizes === "512x512" && icon.type === "image/png" && icon.purpose === "any"));
  assert.ok(icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable"));
  for (const icon of icons) {
    assert.equal(fs.existsSync(path.join(ROOT, icon.src)), true, `missing ${icon.src}`);
  }
  const worker = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  assert.match(worker, /motorboy-studio-v\d+/);
  for (const icon of icons) assert.match(worker, new RegExp(icon.src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("Terminal modal traps context, restores focus, and never focuses after a fast close", async () => {
  const app = harness();
  try {
    const trigger = app.document.querySelector(".console-actions [data-open-terminal]");
    trigger.focus();
    trigger.click();
    const drawer = app.document.querySelector("#terminalDrawer");
    const main = app.document.querySelector("#main-content");
    assert.equal(drawer.getAttribute("aria-hidden"), "false");
    assert.equal(main.hasAttribute("inert"), true);
    assert.equal(app.document.body.classList.contains("terminal-open"), true);
    await waitFor(() => app.document.activeElement.id === "terminalInput", "terminal focus");

    app.document.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(drawer.getAttribute("aria-hidden"), "true");
    assert.equal(main.hasAttribute("inert"), false);
    assert.equal(app.document.body.classList.contains("terminal-open"), false);
    assert.equal(app.document.activeElement, trigger);

    trigger.click();
    app.document.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 220));
    assert.equal(app.document.activeElement, trigger);
    assert.equal(drawer.classList.contains("open"), false);
  } finally {
    app.close();
  }
});

test("mascot local fallback includes matching IndexedDB price and stock", async () => {
  const app = harness();
  try {
    await waitFor(() => app.document.querySelector("#knowledgeTotal").textContent === "04", "knowledge seed");
    setValue(app.window, "#mascotInput", "แบตเตอรี่ 12V 60Ah ราคาเท่าไหร่");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelector("#mascotMessages").textContent.includes("LOCAL-0.1 · OFFLINE FALLBACK"), "offline knowledge fallback");
    const message = app.document.querySelector("#mascotMessages").lastElementChild;
    assert.match(message.textContent, /แบตเตอรี่ 12V 60Ah/);
    assert.match(message.textContent, /ราคา 2890 บาท/);
    assert.match(message.textContent, /สต็อก 8/);
  } finally {
    app.close();
  }
});

test("AI Model Lab trains a local intent model, evaluates it, and persists the artifact", async () => {
  const app = harness();
  try {
    assert.equal(app.document.querySelector("#modelDatasetCount").textContent, "15");
    assert.equal(app.document.querySelector("#modelLabelCount").textContent, "05");
    assert.equal(app.document.querySelector("#modelExport").disabled, true);

    setValue(app.window, "#modelExampleLabel", "parts");
    setValue(app.window, "#modelExampleText", "เช็คราคาผ้าเบรกและสต็อก");
    submit(app.window, "#modelExampleForm");
    assert.equal(app.document.querySelector("#modelDatasetCount").textContent, "16");

    app.click("#modelTrain");
    await waitFor(() => app.document.querySelector("#modelTrainStatus").textContent.includes("TRAINED"), "model training");
    assert.equal(app.document.querySelector("#modelType").textContent, "NAIVE BAYES");
    assert.notEqual(app.document.querySelector("#modelAccuracy").textContent, "—");
    assert.equal(app.document.querySelector("#modelExport").disabled, false);
    const saved = JSON.parse(app.window.localStorage.getItem(app.window.MotorBoyModelLab.storageKeys.model));
    assert.equal(saved.type, "motorboy-intent-naive-bayes");
    assert.equal(saved.totalDocs, 16);
    assert.ok(saved.vocabularySize > 0);

    setValue(app.window, "#modelTestInput", "ผ้าเบรก Wave 125i ราคาเท่าไหร่");
    submit(app.window, "#modelTestForm");
    const predictions = [...app.document.querySelectorAll("#modelPredictionList li")];
    assert.ok(predictions.length >= 2);
    assert.match(predictions[0].textContent, /parts/);
    assert.match(predictions[0].textContent, /%/);
    assert.equal(app.document.querySelector("#modelTestEcho").textContent, "ผ้าเบรก Wave 125i ราคาเท่าไหร่");
  } finally {
    app.close();
  }
});

test("Model Lab parser and trainer handle prototype-like labels without losing data", () => {
  const app = harness();
  try {
    const lab = app.window.MotorBoyModelLab;
    const examples = [
      { id: "a", label: "__proto__", text: "alpha one" },
      { id: "b", label: "__proto__", text: "alpha two" },
      { id: "c", label: "constructor", text: "beta one" },
      { id: "d", label: "constructor", text: "beta two" }
    ];
    const model = lab.buildModel(examples);
    assert.deepEqual(Object.keys(model.labels).sort(), ["__proto__", "constructor"]);
    const prediction = lab.predict(model, "alpha")[0];
    assert.equal(prediction.label, "__proto__");
    const restored = lab.normalizeModel(JSON.parse(JSON.stringify(model)));
    assert.deepEqual(Object.keys(restored.labels).sort(), ["__proto__", "constructor"]);
    assert.equal(lab.predict(restored, "beta")[0].label, "constructor");
    const normalized = lab.normalizeExamples({ examples: [
      { label: "safe", text: "one" },
      { label: "safe", text: "one" },
      { label: "", text: "missing" },
      { label: "bad", text: "" }
    ] });
    assert.equal(normalized.examples.length, 1);
    assert.equal(normalized.skipped, 3);
  } finally {
    app.close();
  }
});

test("MCP and plugin checks render live read-only inventories", async () => {
  const app = harness({
    fetch: async (url, init = {}) => {
      const target = String(url);
      if (target === "/api/mcp/health") {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            endpoint: "/api/mcp",
            protocolVersion: "2025-03-26",
            transport: "http-json-rpc",
            readOnly: true
          })
        };
      }
      if (target === "/api/mcp" && init.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            jsonrpc: "2.0",
            id: "studio-check",
            result: {
              tools: [
                { name: "motorboy_studio_status", description: "Status" },
                { name: "motorboy_dtc_lookup", description: "DTC" }
              ]
            }
          })
        };
      }
      if (target === "/api/plugins") {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            externalPluginRuntime: "not-installed",
            plugins: [{
              id: "motorboy.local-model-lab",
              name: "Local Model Lab",
              version: "1.0.0",
              kind: "builtin",
              status: "available",
              description: "Train in browser",
              permissions: ["local-storage:model-lab"]
            }],
            externalPlugins: []
          })
        };
      }
      throw new Error(`unexpected ${target}`);
    }
  });
  try {
    app.click("#mcpCheck");
    await waitFor(() => app.document.querySelector("#mcpStatus").textContent.includes("ONLINE"), "MCP check");
    assert.match(app.document.querySelector("#mcpStatus").textContent, /2 TOOLS/);
    assert.match(app.document.querySelector("#mcpToolList").textContent, /motorboy_dtc_lookup/);
    assert.match(app.document.querySelector("#mcpTransport").textContent, /2025-03-26/);

    app.click("#pluginCheck");
    await waitFor(() => app.document.querySelector("#pluginStatus").textContent.includes("BUILT-IN"), "plugin check");
    assert.match(app.document.querySelector("#pluginStatus").textContent, /1 BUILT-IN · 0 EXTERNAL/);
    assert.match(app.document.querySelector("#pluginList").textContent, /Local Model Lab/);
    assert.match(app.document.querySelector("#pluginRuntime").textContent, /ไม่มี external plugin runtime/);
  } finally {
    app.close();
  }
});

test("Finance Lab trains a ridge time-series model and renders a browser-local forecast", async () => {
  const app = harness();
  try {
    const lab = app.window.MotorBoyFinanceLab;
    const points = lab.syntheticPoints(180);
    const model = lab.trainModel(points, { costBps: 15, asset: "DEMO", provider: "synthetic" });
    assert.equal(model.type, "motorboy-finance-ridge-v1");
    assert.equal(model.pointCount, 180);
    assert.ok(model.metrics.trainSamples >= 15);
    assert.ok(model.metrics.samples >= 5);
    assert.ok(Number.isFinite(model.metrics.mae));
    assert.ok(Number.isFinite(model.metrics.rmse));
    assert.ok(model.metrics.directionalAccuracy >= 0 && model.metrics.directionalAccuracy <= 1);
    assert.equal(model.metrics.backtest.costBps, 15);
    const forecast = lab.forecastNext(model);
    assert.ok(forecast.close > 0);
    assert.ok(forecast.low > 0 && forecast.low <= forecast.close && forecast.high >= forecast.close);

    assert.equal(app.document.querySelector("#financePointCount").textContent, "180");
    setValue(app.window, "#financeCostBps", "20");
    app.click("#financeTrain");
    await waitFor(() => app.document.querySelector("#financeTrainStatus").textContent.includes("TRAINED"), "finance training");
    assert.notEqual(app.document.querySelector("#financeForecastClose").textContent, "—");
    assert.notEqual(app.document.querySelector("#financeMae").textContent, "—");
    assert.notEqual(app.document.querySelector("#financePaperReturn").textContent, "—");
    assert.equal(app.document.querySelector("#financeExport").disabled, false);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.financeLab.model.v1"));
    assert.equal(saved.type, "motorboy-finance-ridge-v1");
    assert.equal(saved.metrics.backtest.costBps, 20);
    assert.equal(saved.provider, "synthetic");
  } finally {
    app.close();
  }
});

test("Finance Lab parses revenue CSV and keeps paper backtests long-flat and cost-aware", () => {
  const app = harness();
  try {
    const lab = app.window.MotorBoyFinanceLab;
    const parsed = lab.parseCsv("date,revenue\n2026-01-03,\"13,500\"\n2026-01-01,12000\n2026-01-02,12500\nbad,nope\n2026-01-03,13500");
    assert.deepEqual([...parsed.points].map((point) => point.close), [12000, 12500, 13500]);
    assert.equal(parsed.skipped, 1);
    assert.equal(parsed.points[0].t, "2026-01-01T00:00:00.000Z");

    const thai = lab.parseCsv("วันที่,ยอดขาย\n20260101,100\n20260102,105");
    assert.deepEqual([...thai.points].map((point) => point.close), [100, 105]);
    assert.equal(thai.points[0].t, "2026-01-01T00:00:00.000Z");

    const normalized = lab.normalizePoints({ points: [
      { timestamp: "2026-02-01", value: "100.5" },
      { timestamp: "2026-02-02", value: 102 },
      { timestamp: "bad", value: 999 },
      { timestamp: "2026-02-03", value: -1 }
    ] });
    assert.equal(normalized.points.length, 2);
    assert.equal(normalized.skipped, 2);

    const flat = lab.paperBacktest([
      { predictedReturn: 0, actualReturn: 0.01 },
      { predictedReturn: -0.01, actualReturn: 0.02 },
      { predictedReturn: 0, actualReturn: -0.01 }
    ], 15);
    assert.equal(flat.totalReturn, 0);
    assert.equal(flat.trades, 0);
    assert.equal(flat.exposure, 0);
    assert.ok(Number.isFinite(flat.buyHoldReturn));
  } finally {
    app.close();
  }
});

test("Finance Lab loads supported market providers through the same-origin read-only API", async () => {
  const points = Array.from({ length: 60 }, (_unused, index) => ({
    t: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
    close: 100 + index
  }));
  const app = harness({
    fetch: async (url) => {
      const target = String(url);
      if (target.includes("providers=1")) {
        return {
          ok: true,
          headers: { get: () => "application/json" },
          json: async () => ({
            ok: true,
            providers: [
              { id: "coingecko", name: "CoinGecko", auth: "none", configured: true },
              { id: "binance", name: "Binance", auth: "none", configured: true }
            ]
          })
        };
      }
      assert.match(target, /provider=binance/);
      assert.match(target, /symbol=BTCUSDT/);
      return {
        ok: true,
        headers: { get: () => "application/json" },
        json: async () => ({
          ok: true,
          provider: "binance",
          providerName: "Binance",
          symbol: "BTCUSDT",
          fetchedAt: new Date().toISOString(),
          points
        })
      };
    }
  });
  try {
    setValue(app.window, "#financeProvider", "binance");
    assert.equal(app.document.querySelector("#financeSymbol").value, "BTCUSDT");
    app.click("#financeFetch");
    await waitFor(() => app.document.querySelector("#financeDataStatus").textContent.includes("โหลด 60 จุดจาก Binance"), "market fetch");
    assert.match(app.document.querySelector("#financeDataSource").textContent, /BINANCE · BTCUSDT/);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.financeLab.dataset.v1"));
    assert.equal(saved.points.length, 60);
    assert.equal(saved.source, "binance");
  } finally {
    app.close();
  }
});

test("Video Teacher learns visual labels from frame features and reports honest validation", () => {
  const frames = [];
  for (let index = 0; index < 6; index += 1) {
    for (const [label, value] of [["red", 0.9], ["blue", 0.1]]) {
      const features = Array(56).fill(0).map((_unused, feature) => (
        feature === 0 ? value + (index % 2) * 0.01 : ((index + feature) % 7) / 100
      ));
      frames.push({
        id: `${label}-${index}`,
        label,
        features,
        thumb: "",
        time: index,
        source: "test"
      });
    }
  }
  const app = harness({ visionFrames: frames });
  try {
    const lab = app.window.MotorBoyVisionLab;
    assert.equal(lab.FEATURE_COUNT, 56);
    const pixels = new Uint8ClampedArray(64 * 64 * 4);
    for (let index = 0; index < pixels.length; index += 4) {
      pixels[index] = 255;
      pixels[index + 3] = 255;
    }
    const extracted = [...lab.featuresFromRgba(pixels)];
    assert.equal(extracted.length, 56);
    assert.deepEqual(extracted.slice(0, 3), [1, 0, 0]);
    assert.ok(Math.abs(extracted.slice(48).reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
    const model = lab.trainVisualModel(frames);
    assert.equal(model.type, "motorboy-visual-centroid-v1");
    assert.equal(model.metrics.samples, 12);
    assert.equal(model.metrics.accuracy, 1);
    assert.deepEqual([...model.labels], ["blue", "red"]);
    const predictions = [...lab.predictVisual(model, frames[0].features)];
    assert.equal(predictions[0].label, "red");
    assert.ok(Math.abs(predictions.reduce((sum, prediction) => sum + prediction.score, 0) - 1) < 1e-9);
    assert.equal(lab.normalizeFrames({ frames: [{ label: "bad", features: [1, 2] }] }).frames.length, 0);

    assert.equal(app.document.querySelector("#visionFrameCount").textContent, "12");
    assert.equal(app.document.querySelector("#visionLabelCount").textContent, "02");
    app.click("#visionTrain");
    assert.match(app.document.querySelector("#visionTrainStatus").textContent, /TRAINED · 12 เฟรม · 2 labels · LOOCV 100%/);
    assert.equal(app.document.querySelector("#visionAccuracy").textContent, "100%");
    assert.equal(app.document.querySelector("#visionExport").disabled, false);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.visionLab.model.v1"));
    assert.equal(saved.type, "motorboy-visual-centroid-v1");
  } finally {
    app.close();
  }
});

test("Grid Runner Q-learning updates a finite policy that actually completes the built-in game", async () => {
  const app = harness();
  try {
    const lab = app.window.MotorBoyGameLab;
    const untrained = lab.createModel();
    assert.equal(lab.greedyPath(untrained).success, false);
    const trained = lab.trainBatch(untrained, 2000);
    assert.equal(trained.episodes, 2000);
    assert.equal(trained.algorithmVersion, 2);
    assert.equal(trained.alpha, 0.5);
    assert.equal(trained.gamma, 0.95);
    assert.equal(trained.q.length, lab.ROWS * lab.COLS * 4);
    assert.equal(trained.q.every(Number.isFinite), true);
    assert.ok(trained.epsilon >= 0.01 && trained.epsilon <= 0.04);
    assert.ok(trained.successes > 0);
    const result = lab.greedyPath(trained);
    assert.equal(result.success, true);
    assert.ok(result.steps <= lab.MAX_STEPS);
    assert.equal(result.path[0], lab.START);
    assert.equal(result.path[result.path.length - 1], lab.GOAL);
    assert.equal(lab.stepState(lab.START, 0).blocked, true);
    assert.equal(lab.stepState(lab.START, 0).state, lab.START);

    setValue(app.window, "#gameEpisodesInput", "100");
    app.click("#gameTrain");
    await waitFor(() => app.document.querySelector("#gameStatus").textContent.includes("TRAINED"), "game training");
    assert.equal(app.document.querySelector("#gameEpisodes").textContent, "100");
    assert.notEqual(app.document.querySelector("#gameAvgReward").textContent, "—");
    assert.equal(app.document.querySelector("#gameSuccessRate").textContent, "100%");
    assert.equal(app.document.querySelector("#gameExport").disabled, false);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.gameLab.model.v1"));
    assert.equal(saved.type, "motorboy-grid-qlearning-v2");
    assert.equal(saved.algorithmVersion, 2);
    assert.equal(saved.episodes, 100);
    app.click('[data-game-action="down"]');
    assert.match(app.document.querySelector("#gamePlayState").textContent, /STEP 1/);
    app.click("#gameWatch");
    await waitFor(() => app.document.querySelector("#gameStatus").textContent.includes("AI ผ่านด่าน 1"), "trained game autoplay");
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    assert.equal(app.document.querySelector("#gameStageNum").textContent, "STG 2 / 5");
    assert.equal(JSON.parse(app.window.localStorage.getItem("motorboy.studio.gameLab.model.v1")).episodes, 0);

    for (let stageIndex = 0; stageIndex < lab.MAX_STAGES; stageIndex += 1) {
      let seed = stageIndex + 1;
      const random = () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 0x1_0000_0000;
      };
      const stageModel = lab.trainBatch(lab.createModel(stageIndex), 2000, random);
      assert.equal(stageModel.q.every(Number.isFinite), true, `stage ${stageIndex + 1} Q-table must remain finite`);
      assert.equal(lab.greedyPath(stageModel).success, true, `stage ${stageIndex + 1} trained policy must finish the actual game`);
    }
  } finally {
    app.close();
  }
});

test("Grid Runner resets non-finite legacy Q tables and asks for retraining", () => {
  const app = harness({
    gameModel: {
      type: "motorboy-grid-qlearning-v1",
      stage: 1,
      q: Array(6 * 6 * 4).fill(null),
      episodes: 250,
      epsilon: 0.02,
      successes: 190,
      recentRewards: [1, 2, 3]
    }
  });
  try {
    assert.match(app.document.querySelector("#gameStatus").textContent, /รีเซ็ต Q-table รุ่นเดิม/);
    const saved = JSON.parse(app.window.localStorage.getItem("motorboy.studio.gameLab.model.v1"));
    assert.equal(saved.type, "motorboy-grid-qlearning-v2");
    assert.equal(saved.algorithmVersion, 2);
    assert.equal(saved.episodes, 0);
    assert.equal(saved.epsilon, 1);
    assert.equal(saved.successes, 0);
    assert.equal(saved.q.length, 6 * 6 * 4);
    assert.equal(saved.q.every((value) => value === 0), true);
  } finally {
    app.close();
  }
});

function atlasFetch(url) {
  if (String(url).includes("atlas/project-index.json")) {
    return Promise.resolve({
      ok: true,
      json: async () => ATLAS_MANIFEST
    });
  }
  return Promise.resolve({
    ok: true,
    json: async () => ({ ok: true, ai: {} })
  });
}

test("Project Atlas searches curated resources and the complete file path inventory", async () => {
  const app = harness({ fetch: atlasFetch, atlas: true });
  try {
    await waitFor(() => app.document.querySelector("#atlasStatus").textContent.includes("INDEX READY"), "Atlas index");
    const atlas = app.window.MotorBoyAtlas;
    assert.ok(atlas);
    assert.equal(atlas.constants.memoryDb, "motorboy-project-memory");
    assert.equal(atlas.constants.memoryStore, "memories");
    assert.match(app.document.querySelector("#atlasResourceCount").textContent, /^\d+$/);
    assert.match(app.document.querySelector("#atlasStatus").textContent, /keyword search/);
    assert.match(app.document.querySelector("#atlasStatus").textContent, /ไม่มี vector index/);
    await waitFor(() => app.document.body.dataset.atlasKnowledgeReady === "true", "Atlas knowledge scan");

    const docs = atlas.flattenManifest(ATLAS_MANIFEST);
    assert.ok(docs.some((doc) => doc.id === "file.app"));
    assert.ok(docs.some((doc) => doc.id === "data.project-memory"));
    assert.ok(docs.some((doc) => doc.id === "skill.project-discovery"));
    assert.ok(docs.some((doc) => doc.id === "tool.mcp-api"));
    assert.ok(docs.some((doc) => doc.id === "memory.agent-durable"));
    assert.ok(docs.some((doc) => doc.id === "file.rcmb-presentation-sdk"));
    assert.ok(docs.some((doc) => doc.id === "file.rcmb-integration-guide"));
    assert.ok(docs.some((doc) => doc.id === "tool.rcmb-adapter-export"));
    assert.ok(docs.some((doc) => doc.id === "path:cloudflare/sandbox-lease.js"));
    assert.ok(ATLAS_MANIFEST.inventory.files.some((file) => file.path === "assets/rcmb-brand.js"));
    assert.ok(ATLAS_MANIFEST.inventory.files.some((file) => file.path === "docs/rcmb-integration.md"));
    assert.ok(ATLAS_MANIFEST.inventory.files.some((file) => file.path === "docs/rcmb-language-policy.md"));
    assert.equal(docs.some((doc) => doc.path === "node_modules"), false);

    const skills = atlas.searchDocuments(docs, "q-learning", "skill");
    assert.ok(skills.some((doc) => doc.id === "skill.game-qlearning"));
    const files = atlas.searchDocuments(docs, "cloudflare", "file");
    assert.ok(files.some((doc) => doc.path === "docs/cloudflare-sandbox-control-plane.md"));
    const data = atlas.searchDocuments(docs, "supabase", "data");
    assert.ok(data.some((doc) => doc.id === "data.agent-durable"));

    setValue(app.window, "#atlasSearch", "q-learning");
    app.click('[data-atlas-filter="skill"]');
    await waitFor(() => app.document.querySelector("#atlasResultCount").textContent === "1 RESULTS", "skill filter");
    const result = app.document.querySelector("#atlasResults [data-atlas-id]");
    assert.equal(result.dataset.atlasId, "skill.game-qlearning");
    result.click();
    assert.match(app.document.querySelector("#atlasDetail").textContent, /skill.game-qlearning/);
    assert.equal(app.document.querySelector('[data-atlas-filter="skill"]').getAttribute("aria-pressed"), "true");
  } finally {
    app.close();
  }
});

test("Project Memory persists locally and context packs are explicit model handoffs", async () => {
  const app = harness({ fetch: atlasFetch, atlas: true });
  try {
    await waitFor(() => app.document.querySelector("#atlasStorageBackend").textContent === "INDEXEDDB", "Project Memory backend");
    await waitFor(() => app.document.body.dataset.atlasKnowledgeReady === "true", "Atlas knowledge scan");
    setValue(app.window, "#atlasMemoryTitle", "Q-learning stays in the built-in game");
    setValue(app.window, "#atlasMemoryKind", "decision");
    setValue(app.window, "#atlasMemoryTags", "game, safety");
    setValue(app.window, "#atlasMemoryContent", "Grid Runner must not claim control of external or gambling games.");
    submit(app.window, "#atlasMemoryForm");
    await waitFor(() => app.document.querySelector("#atlasMemoryCount").textContent === "01", "saved Project Memory");
    assert.match(app.document.querySelector("#atlasMemoryList").textContent, /Q-learning stays in the built-in game/);

    const database = await new Promise((resolve, reject) => {
      const request = app.indexedDB.open("motorboy-project-memory", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const records = await new Promise((resolve, reject) => {
      const tx = database.transaction("memories", "readonly");
      const request = tx.objectStore("memories").getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    database.close();
    assert.equal(records.length, 1);
    assert.equal(records[0].kind, "decision");
    assert.deepEqual([...records[0].tags], ["game", "safety"]);

    app.window.localStorage.setItem("motorboy.studio.gameLab.model.v1", JSON.stringify({
      type: "motorboy-grid-qlearning-v1",
      trainedAt: "2026-12-09T00:00:00.000Z"
    }));
    const memoryRecords = records.map((record) => app.window.MotorBoyAtlas.normalizeMemory(record));
    const privateKnowledge = [{
      id: "shop-knowledge:customer-1",
      category: "memory",
      title: "Customer private Q-learning note",
      description: "private customer content",
      source: "shop-knowledge"
    }];
    const pack = app.window.MotorBoyAtlas.makeContextPack({
      index: ATLAS_MANIFEST,
      documents: [...app.window.MotorBoyAtlas.flattenManifest(ATLAS_MANIFEST), ...privateKnowledge],
      memoryRecords,
      knowledgeRecords: [{ id: "customer-1", title: "Customer Q-learning", content: "private" }],
      query: "Q-learning",
      category: "all",
      includeShop: false
    });
    assert.equal(pack.schema, "motorboy.project-context.v1");
    assert.equal(pack.memories.length, 1);
    assert.equal(pack.shopKnowledge.length, 0);
    assert.equal(pack.privacy.shopKnowledgeIncluded, false);
    assert.equal(pack.resources.some((resource) => resource.source === "shop-knowledge"), false);
    assert.equal(pack.modelInventory.find((entry) => entry.key === "motorboy.studio.gameLab.model.v1").present, true);
    assert.ok(pack.resources.some((resource) => resource.id === "skill.game-qlearning"));

    const withShop = app.window.MotorBoyAtlas.makeContextPack({
      index: ATLAS_MANIFEST,
      documents: privateKnowledge,
      memoryRecords: [],
      knowledgeRecords: [{ id: "customer-1", title: "Customer Q-learning", content: "private" }],
      query: "Q-learning",
      category: "all",
      includeShop: true
    });
    assert.equal(withShop.shopKnowledge.length, 1);
    assert.equal(withShop.privacy.shopKnowledgeIncluded, true);
    assert.equal(withShop.resources.some((resource) => resource.source === "shop-knowledge"), true);
  } finally {
    app.close();
  }
});

const STUDY_ALLOWLIST = {
  schemaVersion: 1,
  mode: "allowlist-only",
  webSearch: false,
  crawling: false,
  linkFollowing: false,
  sources: [{
    id: "test-docs",
    name: "Test Docs",
    origins: ["https://docs.example.com"],
    pathPrefixes: ["/"]
  }]
};

const STUDY_NOTE = {
  sourceId: "local-1",
  url: "https://docs.example.com/guide",
  title: "Allowlisted study notes",
  summary: "The Study Library reads one allowlisted page and compiles reusable notes without searching the internet.",
  keyPoints: ["No web search", "No link following", "Durable only with Supabase"],
  facts: [],
  glossary: [],
  reviewQuestions: ["What is not allowed?"],
  contentHash: "b".repeat(64),
  method: "extractive-local",
  model: null,
  version: 1,
  updatedAt: "2026-12-09T00:00:00.000Z"
};

function studyFetch(url, init = {}, durable = false) {
  const target = String(url);
  if (target.includes("/api/study/status")) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        allowlist: STUDY_ALLOWLIST,
        store: { durable, missing: durable ? [] : ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] },
        ai: { configured: false, model: null },
        counts: { sources: durable ? 1 : 0, knowledge: durable ? 1 : 0 }
      })
    });
  }
  if (target.includes("/api/study/sources") && init.method === "POST") {
    return Promise.resolve({
      ok: false,
      status: 503,
      json: async () => ({ ok: false, error: "study_store_not_configured" })
    });
  }
  if (target.includes("/api/study/sources")) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, durable: true, sources: [{
        id: "source-1",
        url: STUDY_NOTE.url,
        title: STUDY_NOTE.title,
        status: "ready",
        refresh_interval_minutes: 1440,
        last_studied_at: STUDY_NOTE.updatedAt
      }] })
    });
  }
  if (target.includes("/api/study/knowledge")) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, durable: true, results: [{
        source_id: "source-1",
        url: STUDY_NOTE.url,
        title: STUDY_NOTE.title,
        summary: STUDY_NOTE.summary,
        key_points: STUDY_NOTE.keyPoints,
        facts: [],
        glossary: [],
        review_questions: STUDY_NOTE.reviewQuestions,
        content_hash: STUDY_NOTE.contentHash,
        method: STUDY_NOTE.method,
        version: 1,
        updated_at: STUDY_NOTE.updatedAt
      }] })
    });
  }
  if (target.includes("/api/study/run")) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        durable,
        source: { url: STUDY_NOTE.url },
        knowledge: STUDY_NOTE
      })
    });
  }
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, ai: {} }) });
}

test("Study Library keeps URL study allowlisted and stores local notes without claiming durable memory", async () => {
  const app = harness({ study: true, fetch: (url, init) => studyFetch(url, init, false) });
  try {
    await waitFor(() => app.document.querySelector("#studyStatus").textContent.includes("Supabase"), "study status");
    assert.equal(app.document.querySelector("#studyAllowlistCount").textContent, "01");
    assert.equal(app.document.querySelector("#studyDurable").textContent, "LOCAL / EXPORT");
    assert.match(app.document.querySelector("#studyAllowlist").textContent, /docs.example.com/);
    assert.equal(app.document.querySelector("#studySubmit").disabled, false);

    setValue(app.window, "#studyUrl", "https://docs.example.com/guide");
    submit(app.window, "#studyForm");
    await waitFor(() => app.document.querySelector("#studyKnowledge").textContent.includes("Allowlisted study notes"), "study note");
    assert.match(app.document.querySelector("#studyKnowledge").textContent, /No web search/);
    assert.match(app.document.querySelector("#studyKnowledge").textContent, /LOCAL ONLY/);
    assert.match(app.document.querySelector("#studySources").textContent, /LOCAL-ONLY/);
    const stored = JSON.parse(app.window.localStorage.getItem("motorboy.studio.studyLibrary.v1"));
    assert.equal(stored.knowledge.length, 1);
    assert.equal(stored.knowledge[0].url, "https://docs.example.com/guide");
    assert.equal(stored.knowledge[0].method, "extractive-local");
    assert.equal(app.window.MotorBoyStudy.normalizeKnowledge({ url: "", summary: "x" }), null);
  } finally {
    app.close();
  }
});

test("Study Library shows durable server notes when Supabase is configured", async () => {
  const app = harness({ study: true, fetch: (url, init) => studyFetch(url, init, true) });
  try {
    await waitFor(() => app.document.querySelector("#studyKnowledge").textContent.includes("Allowlisted study notes"), "durable study note");
    assert.equal(app.document.querySelector("#studyDurable").textContent, "SUPABASE");
    assert.match(app.document.querySelector("#studyStatus").textContent, /durable notes/);
    assert.match(app.document.querySelector("#studySources").textContent, /READY/);
    assert.match(app.document.querySelector("#studyKnowledge").textContent, /DURABLE MODEL KNOWLEDGE/);
    assert.equal(app.window.localStorage.getItem("motorboy.studio.studyLibrary.v1"), null);
  } finally {
    app.close();
  }
});

test("Study Library denies submission for an empty allowlist even if the status payload says open mode", async () => {
  let runCalls = 0;
  const app = harness({
    study: true,
    fetch: async (url) => {
      const target = String(url);
      if (target.includes("/api/study/status")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            mode: "allowlist-only",
            allowlist: { schemaVersion: 1, mode: "open", sources: [] },
            store: { durable: false, missing: [] }
          })
        };
      }
      if (target.includes("/api/study/run")) runCalls += 1;
      return { ok: true, status: 200, json: async () => ({ ok: true, durable: false }) };
    }
  });
  try {
    await waitFor(() => app.document.querySelector("#studyStatus").textContent.includes("ALLOWLIST ONLY"), "deny-by-default study status");
    assert.equal(app.document.querySelector("#studyAllowlistCount").textContent, "00");
    assert.equal(app.document.querySelector("#studySubmit").disabled, true);
    assert.match(app.document.querySelector("#studyAllowlist").textContent, /เจ้าของระบบต้องกำหนด HTTPS origin/);
    setValue(app.window, "#studyUrl", "https://docs.example.com/guide");
    submit(app.window, "#studyForm");
    assert.equal(runCalls, 0);
  } finally {
    app.close();
  }
});

test("Translation & Two-Way Clarity Lab trains bilingual pairs, prevents confusion, and assists RCMB Mascot offline", async () => {
  const app = harness();
  try {
    const lab = app.window.MotorBoyTranslationLab;
    assert.ok(lab);
    assert.equal(app.document.querySelector("#transPairCount").textContent, "12");
    assert.equal(app.document.querySelector("#transTestRun").disabled, true);

    setValue(app.window, "#transCategory", "parts");
    setValue(app.window, "#transTh", "ซีลโช้คหน้า");
    setValue(app.window, "#transEn", "Front Fork Oil Seal");
    setValue(app.window, "#transSlang", "โช้ครั่ว, ซีลโช้คซึม, น้ำมันโช้คเยิ้ม");
    setValue(app.window, "#transCustomer", "ซีลกันน้ำมันโช้คหน้ารั่ว ทำให้น้ำมันซึมเปื้อนแกนโช้คและซับแรงกระแทกได้ไม่ดี");
    setValue(app.window, "#transTech", "ตรวจแกนโช้คในว่ามีรอยตามดหรือไม่ ก่อนเปลี่ยนซีลโช้คและเติมน้ำมันโช้คตามปริมาตรคู่มือ");
    setValue(app.window, "#transGuard", "อย่าสับสนกับซีลล้อหรือลูกปืนคอ ให้เช็กคราบน้ำมันบนกระบอกโช้คหน้าโดยตรง");
    submit(app.window, "#transExampleForm");

    assert.equal(app.document.querySelector("#transPairCount").textContent, "13");

    app.click("#transTrain");
    await waitFor(() => app.document.querySelector("#transTrainStatus").textContent.includes("TRAINED"), "translation model training");
    assert.equal(app.document.querySelector("#transAccuracy").textContent, "100%");
    assert.equal(app.document.querySelector("#transTestRun").disabled, false);

    const saved = JSON.parse(app.window.localStorage.getItem(lab.storageKeys.model));
    assert.equal(saved.type, "motorboy-translation-clarity-v1");
    assert.equal(saved.totalDocs, 13);

    setValue(app.window, "#transDirection", "en-to-th");
    setValue(app.window, "#transTestInput", "Front Fork Oil Seal");
    submit(app.window, "#transTestForm");
    assert.equal(app.document.querySelector("#transOutputCard").hidden, false);
    assert.match(app.document.querySelector("#transOutTh").textContent, /ซีลโช้คหน้า/);
    assert.match(app.document.querySelector("#transOutEn").textContent, /Front Fork Oil Seal/);
    assert.match(app.document.querySelector("#transOutCustomer").textContent, /ซับแรงกระแทก/);
    assert.match(app.document.querySelector("#transOutTech").textContent, /ปริมาตรคู่มือ/);
    assert.match(app.document.querySelector("#transOutGuard").textContent, /อย่าสับสนกับซีลล้อ/);

    setValue(app.window, "#transDirection", "slang-to-clear");
    setValue(app.window, "#transTestInput", "เม็ดเบิ่ด ออกตัวช้า");
    submit(app.window, "#transTestForm");
    assert.match(app.document.querySelector("#transOutEn").textContent, /CVT Roller Weight/);
    assert.match(app.document.querySelector("#transOutGuard").textContent, /Roller Weight/);

    const mascotHit = lab.lookupForMascot("Front Fork Oil Seal");
    assert.ok(mascotHit);
    assert.equal(mascotHit.th, "ซีลโช้คหน้า");
    assert.match(mascotHit.copyText, /ฝั่งผู้รับ \/ ลูกค้า/);
    assert.match(mascotHit.copyText, /ฝั่งช่าง \/ ผู้ปฏิบัติ/);

    setValue(app.window, "#mascotInput", "Front Fork Oil Seal");
    submit(app.window, "#mascotForm");
    await waitFor(() => app.document.querySelector("#mascotMessages").textContent.includes("ซีลโช้คหน้า"), "mascot translation fallback");
    const lastMessage = app.document.querySelector("#mascotMessages").lastElementChild;
    assert.match(lastMessage.textContent, /คำแปล \+ อธิบาย 2 ฝ่าย/);
    assert.match(lastMessage.textContent, /ฝั่งลูกค้า \(เข้าใจง่าย\)/);
    assert.match(lastMessage.textContent, /ฝั่งช่าง \(ตรงจุด\)/);
  } finally {
    app.close();
  }
});

test("Study Library normalizes bare URLs inside its configured allowlist and falls back to local run when storage fails", async () => {
  let runUrl = "";
  const app = harness({
    study: true,
    fetch: async (url, init = {}) => {
      const target = String(url);
      if (target.includes("/api/study/status")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            mode: "allowlist-only",
            allowlist: {
              schemaVersion: 1,
              mode: "allowlist-only",
              webSearch: false,
              crawling: false,
              linkFollowing: false,
              sources: [{ id: "docs", name: "Docs", origins: ["https://docs.example.com"], pathPrefixes: ["/guide"], enabled: true }]
            },
            store: { durable: true, missing: [] }
          })
        };
      }
      if (target.includes("/api/study/sources") && init.method === "POST") {
        return {
          ok: false,
          status: 502,
          json: async () => ({ ok: false, error: "store_network_error" })
        };
      }
      if (target.includes("/api/study/sources") || target.includes("/api/study/knowledge")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, durable: true, sources: [], results: [] })
        };
      }
      if (target.includes("/api/study/run")) {
        runUrl = JSON.parse(init.body).url;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            durable: false,
            source: { url: runUrl },
            knowledge: { ...STUDY_NOTE, url: runUrl, title: "Fallback Allowlisted Study" }
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, ai: {} }) };
    }
  });
  try {
    await waitFor(() => app.document.querySelector("#studyAllowlistCount").textContent === "01", "configured study allowlist");
    assert.match(app.document.querySelector("#studyAllowlist").textContent, /docs.example.com/);
    setValue(app.window, "#studyUrl", "docs.example.com/guide");
    submit(app.window, "#studyForm");
    await waitFor(() => app.document.querySelector("#studyKnowledge").textContent.includes("Fallback Allowlisted Study"), "fallback study note");
    assert.equal(runUrl, "https://docs.example.com/guide");
    assert.equal(app.document.querySelector("#studySubmit").disabled, false);
    assert.match(app.document.querySelector("#studyStatus").textContent, /ศึกษาสำเร็จ/);
  } finally {
    app.close();
  }
});

test("Mother Console Quick Start, five primary tabs, and sidebar navigation work together", () => {
  const app = harness();
  try {
    app.window.eval(MOTHER_CONSOLE);
    const quickCards = [...app.document.querySelectorAll("#quick-start .quick-start-card")];
    assert.equal(quickCards.length, 6);
    const tabs = [...app.document.querySelectorAll("#mobileTabbar .mobile-tab")];
    assert.deepEqual(tabs.map((tab) => tab.dataset.mobileTab), ["overview", "apps", "rcmb", "tools", "menu"]);
    assert.ok(app.document.querySelector('.navigation .nav-item[data-scroll-target="translation-lab"]'));
    assert.equal(app.document.querySelector("#topbarSectionTitle").textContent, "ภาพรวม");

    app.click('#quick-start .quick-start-card[data-scroll-target="translation-lab"]');
    assert.equal(app.window.MotorBoyMotherConsole.getCurrentRoute(), "translation-lab");
    assert.equal(app.document.querySelector("#topbarSectionTitle").textContent, "Translation Lab");

    app.click('#quick-start .quick-start-card[data-scroll-target="studio-ai"]');
    assert.equal(app.window.MotorBoyMotherConsole.getCurrentRoute(), "studio-ai");
    assert.equal(app.document.querySelector("#topbarSectionTitle").textContent, "RCMB AI");
    assert.equal(app.document.querySelector('.mobile-tab[data-mobile-tab="rcmb"]').getAttribute("aria-current"), "page");

    app.click('.mobile-tab[data-mobile-tab="tools"]');
    assert.equal(app.window.MotorBoyMotherConsole.getCurrentRoute(), "mother-tools");
    assert.equal(app.document.querySelector("#topbarSectionTitle").textContent, "เครื่องมือ");
    assert.equal(app.document.querySelector('.mobile-tab[data-mobile-tab="tools"]').getAttribute("aria-current"), "page");
    app.click('.mother-tool-card[data-mother-tool="dtc"]');
    assert.equal(app.document.querySelector("#toolDialog").hasAttribute("open"), true);
    assert.ok(app.document.querySelector("#dtcForm"));
    app.click('[data-close-dialog="toolDialog"]');

    app.click('.mobile-tab[data-mobile-tab="menu"]');
    assert.equal(app.window.MotorBoyMotherConsole.getCurrentRoute(), "menu");
    assert.equal(app.document.querySelector("#topbarSectionTitle").textContent, "เมนูทั้งหมด");
    assert.equal(app.document.querySelector('.mobile-tab[data-mobile-tab="menu"]').getAttribute("aria-current"), "page");

    const mobileMenu = app.document.querySelector("#mobileMenu");
    mobileMenu.click();
    assert.equal(mobileMenu.getAttribute("aria-expanded"), "true");
    assert.equal(app.document.querySelector("#sidebar").classList.contains("open"), true);
    assert.equal(app.document.activeElement.id, "sidebarClose");

    app.document.dispatchEvent(new app.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(mobileMenu.getAttribute("aria-expanded"), "false");
    assert.equal(app.document.querySelector("#sidebar").classList.contains("open"), false);
    assert.equal(app.document.activeElement.id, "mobileMenu");

    assert.ok(CSS.includes("MOBILE-FIRST EASY UX OVERLAY"));
    assert.ok(CSS.includes("min-height: 44px;"));
    assert.ok(CSS.includes("font-size: 16px !important;"));
    assert.ok(CSS.includes("font-size: max(14px, 1em);"));
    assert.ok(CSS.includes(".content :where(a[href],button,.button,[role=\"button\"],summary) { min-height: 48px; }"));
  } finally {
    app.close();
  }
});



