const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const SDK_PATH = path.join(ROOT, "assets", "rcmb-brand.js");
const SDK = fs.readFileSync(SDK_PATH, "utf8");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const ADAPTER_EXPORTER = path.join(ROOT, "scripts", "export-rcmb-adapter.mjs");

test("RCMB remains reachable from the top navigation, home Quick Action, and mobile tab", () => {
  const dom = new JSDOM(HTML, { url: "https://motorboy.test/" });
  try {
    const { document } = dom.window;
    assert.equal(document.querySelectorAll('.navigation [data-scroll-target="studio-ai"]').length, 1);
    assert.equal(document.querySelectorAll('#quick-start [data-scroll-target="studio-ai"]').length, 1);
    assert.equal(document.querySelectorAll('.mobile-tab[data-scroll-target="studio-ai"]').length, 1);
  } finally {
    dom.window.close();
  }
});

test("RCMB presentation SDK is standalone and gates verified host interaction states", () => {
  const dom = new JSDOM('<!doctype html><img id="avatar" alt="RCMB mascot">', {
    url: "https://ecu.example/workbench/",
    runScripts: "outside-only"
  });
  const { window } = dom;
  const diagnostics = [];
  let networkCalls = 0;
  window.fetch = () => { networkCalls += 1; throw new Error("SDK must not make network calls"); };
  window.eval(SDK);

  try {
    const element = window.document.querySelector("#avatar");
    const controller = window.RCMBBrand.createController({
      element,
      assetBaseUrl: "/assets/mascot/",
      onDiagnostic: (message) => diagnostics.push(message)
    });

    assert.equal(controller.version, "1.0.0");
    assert.equal(controller.getState(), "idle");
    assert.ok(element.src.endsWith("/assets/mascot/rcmb-poses/01_idle.webp"));
    assert.equal(controller.setState("processing"), false, "processing needs an active host operation id");
    assert.equal(controller.setState("success"), false, "success needs a verified host result");
    assert.equal(controller.getState(), "idle");
    assert.equal(controller.setState("thinking"), true);
    assert.equal(controller.setState("processing", { operationId: "ecu-read-42" }), true);
    assert.equal(element.dataset.rcmbState, "processing");
    assert.ok(element.src.endsWith("/assets/mascot/rcmb-poses/05_working.webp"));
    assert.equal(controller.setState("success", { verified: true }), true);
    assert.equal(element.dataset.rcmbState, "success");
    assert.ok(element.src.endsWith("/assets/mascot/rcmb-poses/09_success.webp"));
    assert.equal(controller.setState("complete"), false);
    assert.equal(controller.getState(), "idle", "unknown states fall back to idle");
    assert.ok(diagnostics.some((message) => message.includes("operation id")));
    assert.ok(diagnostics.some((message) => message.includes("verified host-operation")));
    assert.ok(diagnostics.some((message) => message.includes("falling back to idle")));
    assert.equal(networkCalls, 0);
    assert.equal(window.MotorBoyStudio, undefined);
  } finally {
    window.close();
  }
});

test("RCMB adapter exporter prints one reviewed app profile as standalone JSON", () => {
  const output = execFileSync(process.execPath, [ADAPTER_EXPORTER, "motorboy-ecu-remap"], {
    cwd: ROOT,
    encoding: "utf8"
  });
  const manifest = JSON.parse(output);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.core.id, "rcmb-brand-core");
  assert.equal(manifest.core.status, "draft");
  assert.equal(manifest.identity.characterId, "rcmb");
  assert.equal(manifest.adapter.appId, "motorboy-ecu-remap");
  assert.equal(manifest.interactionStates.processing.pose, "work");
  assert.equal(manifest.interactionStates.success.pose, "happy");
  assert.equal(manifest.presentation.sdkScript, "./assets/rcmb-brand.js");
  assert.equal(manifest.presentation.assetBaseUrl, "./assets/mascot/");

  const studioManifest = JSON.parse(execFileSync(process.execPath, [ADAPTER_EXPORTER, "motorboy-studio"], {
    cwd: ROOT,
    encoding: "utf8"
  }));
  assert.equal(studioManifest.adapter.defaultResponseLanguage, "isan");
  assert.match(studioManifest.adapter.languagePolicy, /อีสาน/);

  const invalid = spawnSync(process.execPath, [ADAPTER_EXPORTER, "not-a-motorboy-app"], {
    cwd: ROOT,
    encoding: "utf8"
  });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /Unknown RCMB appId/);
  assert.equal(invalid.stdout, "");
});
