"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");

test("index.html has no local asset reference that 404s", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const references = [...html.matchAll(/(?:src|href)="(\.\/[^"#]+)"/g)].map((m) => m[1]);
  const missing = references.filter((ref) => !fs.existsSync(path.join(ROOT, ref.slice(2))));
  assert.deepEqual(missing, []);
});

test("sw.js precache list contains only existing files", () => {
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const entries = [...sw.matchAll(/^\s*"\.\/([^"]+)"/gm)].map((m) => `./${m[1]}`);
  assert.ok(entries.length > 20);
  const missing = entries.filter((entry) => !fs.existsSync(path.join(ROOT, entry.slice(2))));
  assert.deepEqual(missing, []);
});

test("disabled feature surfaces are hidden until their logic modules ship", () => {
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"));
  const hiddenSelectors = [
    "#media-studio",
    "#commandPalette",
    "#searchTrigger",
    ".workspace-controls",
    ".game-server-panel"
  ];
  for (const selector of hiddenSelectors) {
    const node = dom.window.document.querySelector(selector);
    assert.ok(node, `${selector} should exist in markup`);
    assert.equal(node.hasAttribute("hidden"), true, `${selector} must carry the hidden attribute`);
  }
});

test("removed module filenames are no longer referenced from frontend shells", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const removed = ["assets/game-engine.js", "assets/media-studio.js", "assets/workspace-shell.js", "assets/workspace-shell.css", "assets/command-palette.js"];
  for (const file of removed) {
    assert.ok(!html.includes(file), `index.html must not reference ${file}`);
    assert.ok(!sw.includes(file), `sw.js must not precache ${file}`);
  }
});

test("RCMB Isan TTS panel and offline script are wired into the shell", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const dom = new JSDOM(html);
  assert.ok(dom.window.document.getElementById("rcmbTtsForm"));
  assert.ok(dom.window.document.getElementById("rcmbTtsSpeak"));
  assert.ok(html.includes("./assets/rcmb-tts.js"));
  assert.ok(fs.existsSync(path.join(ROOT, "assets", "rcmb-tts.js")));
  const catalog = fs.readFileSync(path.join(ROOT, "api", "catalog.js"), "utf8");
  assert.ok(catalog.includes('"/api/tts"'));
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const ttsRewrite = vercel.rewrites.find((entry) => entry.source === "/api/tts/:path*");
  assert.ok(ttsRewrite, "vercel must rewrite /api/tts to the supplemental catalog");
});

test("Clarify-Then-Compare panel and script are wired into the shell", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const dom = new JSDOM(html);
  assert.ok(dom.window.document.getElementById("clarifyForm"));
  assert.ok(dom.window.document.getElementById("clarifyRunCompare"));
  assert.ok(html.includes("./assets/clarify-compare.js"));
  assert.ok(fs.existsSync(path.join(ROOT, "assets", "clarify-compare.js")));
  const catalog = fs.readFileSync(path.join(ROOT, "api", "catalog.js"), "utf8");
  assert.ok(catalog.includes('"/api/clarify"'));
});

test("offline T2T Bot panel, script and catalog prefix are wired", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const dom = new JSDOM(html);
  assert.ok(dom.window.document.getElementById("t2tForm"));
  assert.ok(dom.window.document.getElementById("t2tFallbackBtn"));
  assert.ok(html.includes("./assets/t2t-offline.js"));
  assert.ok(fs.existsSync(path.join(ROOT, "assets", "t2t-offline.js")));
  const catalog = fs.readFileSync(path.join(ROOT, "api", "catalog.js"), "utf8");
  assert.ok(catalog.includes('"/api/t2t"'));
});
