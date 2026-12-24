"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const MOTHER_CONSOLE = fs.readFileSync(path.join(ROOT, "assets/mother-console.js"), "utf8");

function createConsole(url = "http://localhost/#overview") {
  const requests = [];
  const dom = new JSDOM(HTML, {
    url,
    runScripts: "outside-only",
    pretendToBeVisual: true
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.fetch = async (input) => {
    const endpoint = String(input);
    requests.push(endpoint);
    const payload = endpoint === "/api/mcp/health"
      ? { ok: true, endpoint: "/api/mcp", tools: [] }
      : endpoint === "/api/plugins"
        ? { ok: true, plugins: [], externalPlugins: [], externalPluginRuntime: "not installed" }
        : { ok: true, version: "v1", apiConfigured: false, storageConfigured: false };
    return { ok: true, status: 200, json: async () => payload };
  };
  window.eval(MOTHER_CONSOLE);
  return { dom, window, requests };
}

function visibleMainSections(document) {
  return [...document.querySelectorAll(".content > section")]
    .filter((section) => !["motherModuleContext", "showcase"].includes(section.id) && !section.hidden);
}

test("Mother Console routes every shipped destination as a single visible page", () => {
  const { dom, window } = createConsole();
  try {
    const api = window.MotorBoyMotherConsole;
    const routes = [
      "overview", "apps", "mother-tools", "menu", "categories", "studio-ai", "repositories",
      "shop-ai", "workbench", "model-lab", "finance-lab", "vision-lab", "game-lab",
      "translation-lab", "rcmb-tts", "t2t-offline", "clarify-compare", "study", "atlas",
      "creative-studio", "commerce-deals", "crypto-lab", "news-intelligence", "live-conversation",
      "agent-evolution", "mcp", "plugin-inventory", "module-detail", "tool-registry", "tools", "console"
    ];

    for (const route of routes) {
      assert.equal(window.MotorBoyMotherConsole.navigate(route, { push: false }), true, `${route} should be accepted`);
      const visible = visibleMainSections(window.document);
      assert.equal(visible.length, 1, `${route} should show one top-level destination`);
      assert.equal(window.location.hash, `#${route}`, `${route} should remain addressable by hash`);
    }

    const registry = window.MotorBoyMotherConsole.getRegistry();
    assert.equal(registry.length, 31);
    for (const app of registry) {
      const route = app.openAddress.slice(1);
      assert.ok(window.document.getElementById(route), `${app.appId} target ${app.openAddress} must exist`);
    }
    for (const card of window.document.querySelectorAll(".mother-menu-item")) {
      if (card.hasAttribute("data-mother-external-project")) {
        assert.equal(card.tagName, "A");
        assert.equal(card.href, "https://github.com/sirisakboy/2027-1");
        assert.equal(card.target, "_blank");
        assert.match(card.rel, /noopener/);
      } else {
        assert.ok(window.document.getElementById(card.dataset.motherRoute), `${card.textContent} should target a real element`);
      }
    }
    api.navigate("apps", { push: false });
    const project = window.document.querySelector('#motherExternalProjects [data-project-id="arena-vpn"]');
    assert.equal(project.dataset.projectStatus, "source-only");
    assert.equal(project.querySelector(".mother-status-chip"), null, "an external source link must not imply live readiness");
    const projectLink = project.querySelector("a[href]");
    assert.equal(projectLink.href, "https://github.com/sirisakboy/2027-1");
    assert.equal(projectLink.target, "_blank");
    assert.match(projectLink.rel, /noopener/);
    assert.match(project.textContent, /ยังไม่ได้ติดตั้ง เชื่อม runtime หรือเฝ้าสถานะ/);
    api.navigate("menu", { push: false });
    const menuProject = window.document.querySelector('[data-mother-external-project="arena-vpn"]');
    assert.ok(menuProject);
    assert.equal(menuProject.href, projectLink.href);
    const search = window.document.querySelector("#motherMenuSearch");
    search.value = "Arena VPN";
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.deepEqual([...window.document.querySelectorAll(".mother-menu-item")].map((card) => card.dataset.motherExternalProject || card.dataset.motherRoute), ["arena-vpn"]);
    assert.equal(window.document.querySelectorAll("#mobileTabbar .mobile-tab").length, 5);
    assert.equal(window.document.querySelector("#media-studio").hidden, true);
    assert.equal(window.document.querySelector("#commandPalette").hidden, true);
    assert.equal(window.document.querySelector(".workspace-controls").hidden, true);
  } finally {
    dom.window.close();
  }
});

test("legacy model-lab hashes open only their requested submodule", () => {
  const { dom, window } = createConsole();
  try {
    const api = window.MotorBoyMotherConsole;
    assert.equal(api.navigate("translation-lab", { push: false }), true);
    assert.equal(window.document.querySelector("#rcmb-tts").hidden, true);

    assert.equal(api.navigate("rcmb-tts", { push: false }), true);
    assert.equal(window.document.querySelector("#rcmb-tts").hidden, false);
    assert.equal(window.document.querySelector('[data-mother-model-group="integrations"]').hidden, true);

    assert.equal(api.navigate("mcp", { push: false }), true);
    assert.equal(window.document.querySelector("#mcp").hidden, false);
    assert.equal(window.document.querySelector("#plugin-inventory").hidden, true);
  } finally {
    dom.window.close();
  }
});

test("direct legacy hashes open and the page back control replaces to Overview", () => {
  const { dom, window } = createConsole("http://localhost/#categories");
  try {
    const api = window.MotorBoyMotherConsole;
    assert.equal(api.getCurrentRoute(), "categories");
    assert.equal(visibleMainSections(window.document)[0].id, "categories");
    api.back();
    assert.equal(api.getCurrentRoute(), "overview");
    assert.equal(window.location.hash, "#overview");
  } finally {
    dom.window.close();
  }
});

test("health probes are limited to public read-only same-origin status endpoints", async () => {
  const { dom, window, requests } = createConsole();
  try {
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(requests.sort(), ["/api/mcp/health", "/api/plugins", "/api/v1/health"].sort());
    assert.ok(!requests.some((endpoint) => endpoint.includes("/api/agent/status")));

    const apiStatus = window.MotorBoyMotherConsole.getRegistry().find((app) => app.appId === "external-api-v1");
    assert.equal(apiStatus.status, "setup", "unconfigured API/storage must not be shown as ready");
  } finally {
    dom.window.close();
  }
});
