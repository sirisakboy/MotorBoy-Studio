const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const mcpHandler = require(path.join(ROOT, "api/mcp.js"));
const healthHandler = require(path.join(ROOT, "api/mcp/health.js"));
const pluginHandler = require(path.join(ROOT, "api/plugins.js"));
const { resetRateLimits } = require(path.join(ROOT, "core/agent/http.js"));

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

function request(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8")
      }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function rpc(app, payload, ip = "198.51.100.44") {
  return request(`${app.url}/api/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip
    },
    body: typeof payload === "string" ? payload : JSON.stringify(payload)
  });
}

test("MCP server exposes a read-only initialize, ping, tools/list, and tools/call contract", async () => {
  resetRateLimits();
  const app = await listen(mcpHandler);
  try {
    const initialized = await rpc(app, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } }
    });
    assert.equal(initialized.status, 200);
    const init = JSON.parse(initialized.text);
    assert.equal(init.result.protocolVersion, "2025-03-26");
    assert.equal(init.result.serverInfo.name, "motorboy-studio");
    assert.equal(init.result.capabilities.tools.listChanged, false);
    assert.equal(init.result.capabilities.prompts.listChanged, false);
    assert.deepEqual(init.result.capabilities.resources, { listChanged: false, subscribe: false });

    const ping = await rpc(app, { jsonrpc: "2.0", id: 2, method: "ping" });
    assert.deepEqual(JSON.parse(ping.text), { jsonrpc: "2.0", id: 2, result: {} });

    const listed = await rpc(app, { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} });
    const tools = JSON.parse(listed.text).result.tools;
    assert.deepEqual(tools.map((tool) => tool.name), [
      "motorboy_studio_status",
      "motorboy_dtc_lookup",
      "motorboy_model_lab_info",
      "motorboy_project_index",
      "motorboy_project_search",
      "motorboy_study_knowledge_search",
      "motorboy_study_source_list",
      "motorboy_skill_catalog_search",
      "motorboy_skill_catalog_get",
      "motorboy_skill_menu",
      "motorboy_ecu_file_search",
      "motorboy_ecu_file_get",
      "motorboy_catalog_status"
    ]);
    assert.ok(tools.every((tool) => tool.inputSchema.type === "object"));

    const called = await rpc(app, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "motorboy_dtc_lookup", arguments: { code: "p0300" } }
    });
    const result = JSON.parse(called.text).result;
    assert.equal(result.isError, false);
    assert.equal(result.structuredContent.code, "P0300");
    assert.equal(result.structuredContent.found, true);
    assert.match(result.content[0].text, /P0300/);

    const modelInfo = await rpc(app, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "motorboy_model_lab_info", arguments: {} }
    });
    const modelInfoPayload = JSON.parse(modelInfo.text).result.structuredContent;
    assert.deepEqual(modelInfoPayload.models.map((entry) => entry.modelType), [
      "motorboy-intent-naive-bayes",
      "motorboy-finance-ridge-v1",
      "motorboy-visual-centroid-v1",
      "motorboy-grid-qlearning-v1"
    ]);
    assert.deepEqual(modelInfoPayload.marketDataConnectors, [
      "coingecko",
      "binance",
      "alphavantage",
      "twelvedata"
    ]);
    assert.match(modelInfoPayload.marketDataAccess, /no order or payment endpoint/);

    const projectIndex = await rpc(app, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "motorboy_project_index", arguments: {} }
    });
    const indexPayload = JSON.parse(projectIndex.text).result.structuredContent;
    assert.equal(indexPayload.project.id, "motorboy-studio");
    assert.equal(indexPayload.browserMemoryAccess, false);
    assert.ok(indexPayload.counts.skill >= 1);
    assert.ok(indexPayload.counts.file >= 1);

    const projectSearch = await rpc(app, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "motorboy_project_search", arguments: { query: "q-learning", category: "skill", limit: 5 } }
    });
    const searchPayload = JSON.parse(projectSearch.text).result.structuredContent;
    assert.ok(searchPayload.results.some((entry) => entry.id === "skill.game-qlearning"));
    assert.equal(searchPayload.browserMemoryAccess, false);

    const fileSearch = await rpc(app, {
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "motorboy_project_search", arguments: { query: "cloudflare", category: "file", limit: 10 } }
    });
    const filePayload = JSON.parse(fileSearch.text).result.structuredContent;
    assert.ok(filePayload.results.some((entry) => entry.path === "docs/cloudflare-sandbox-control-plane.md"));
    assert.equal(filePayload.browserMemoryAccess, false);

    const studyKnowledge = await rpc(app, {
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "motorboy_study_knowledge_search", arguments: { query: "atlas", limit: 5 } }
    });
    const studyPayload = JSON.parse(studyKnowledge.text).result;
    assert.equal(studyPayload.isError, true);
    assert.equal(studyPayload.structuredContent.error, "study_store_not_configured");

    const studySources = await rpc(app, {
      jsonrpc: "2.0",
      id: 14,
      method: "tools/call",
      params: { name: "motorboy_study_source_list", arguments: { limit: 5 } }
    });
    assert.equal(JSON.parse(studySources.text).result.structuredContent.error, "study_store_not_configured");

    const invalid = await rpc(app, {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "motorboy_dtc_lookup", arguments: { code: "bad" } }
    });
    assert.equal(JSON.parse(invalid.text).result.isError, true);

    const unknownTool = await rpc(app, {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "shell_exec", arguments: {} }
    });
    assert.equal(JSON.parse(unknownTool.text).error.code, -32602);

    const unknownMethod = await rpc(app, { jsonrpc: "2.0", id: 10, method: "unknown/method" });
    assert.equal(JSON.parse(unknownMethod.text).error.code, -32601);

    const resources = await rpc(app, { jsonrpc: "2.0", id: 15, method: "resources/list" });
    const resourcePayload = JSON.parse(resources.text).result;
    assert.deepEqual(resourcePayload.resources.map((entry) => entry.uri), [
      "motorboy://catalog/status",
      "motorboy://skills/menu"
    ]);
    const templates = await rpc(app, { jsonrpc: "2.0", id: 16, method: "resources/templates/list" });
    assert.deepEqual(JSON.parse(templates.text).result.resourceTemplates.map((entry) => entry.uriTemplate), [
      "motorboy://skills/{id}",
      "motorboy://ecu/{id}"
    ]);
    const promptList = await rpc(app, { jsonrpc: "2.0", id: 17, method: "prompts/list", params: {} });
    assert.equal(JSON.parse(promptList.text).error.code, -32001);
    const promptGet = await rpc(app, {
      jsonrpc: "2.0",
      id: 18,
      method: "prompts/get",
      params: { name: "skill.studio-skills.MotorBoy-ECU", arguments: { task: "review" } }
    });
    assert.equal(JSON.parse(promptGet.text).error.code, -32001);
    const resourceRead = await rpc(app, {
      jsonrpc: "2.0",
      id: 19,
      method: "resources/read",
      params: { uri: "motorboy://skills/menu" }
    });
    assert.equal(JSON.parse(resourceRead.text).error.code, -32001);

    const skillMenu = await rpc(app, {
      jsonrpc: "2.0",
      id: 20,
      method: "tools/call",
      params: { name: "motorboy_skill_menu", arguments: {} }
    });
    const skillMenuPayload = JSON.parse(skillMenu.text).result;
    assert.equal(skillMenuPayload.isError, true);
    assert.equal(skillMenuPayload.structuredContent.error, "studio_catalog_store_not_configured");

    const catalogStatus = await rpc(app, {
      jsonrpc: "2.0",
      id: 21,
      method: "tools/call",
      params: { name: "motorboy_catalog_status", arguments: {} }
    });
    assert.equal(JSON.parse(catalogStatus.text).result.structuredContent.error, "studio_catalog_store_not_configured");

    const notification = await rpc(app, { jsonrpc: "2.0", method: "notifications/initialized" });
    assert.equal(notification.status, 202);
    assert.equal(notification.text, "");

    const malformed = await rpc(app, "{not-json");
    assert.equal(malformed.status, 400);
    const invalidRpc = await rpc(app, { jsonrpc: "1.0", id: 11, method: "ping" });
    assert.equal(invalidRpc.status, 400);

    const get = await request(`${app.url}/api/mcp`);
    assert.equal(get.status, 405);
    assert.equal(get.headers.allow, "POST");
  } finally {
    await app.close();
  }
});

test("MCP health and plugin inventory report real capabilities without secrets", () => {
  const healthRes = {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body || ""; }
  };
  healthHandler({ method: "GET" }, healthRes);
  const health = JSON.parse(healthRes.body);
  assert.equal(healthRes.statusCode, 200);
  assert.equal(health.ok, true);
  assert.equal(health.readOnly, true);
  assert.equal(health.authentication, "none");
  assert.deepEqual(health.tools, [
    "motorboy_studio_status",
    "motorboy_dtc_lookup",
    "motorboy_model_lab_info",
    "motorboy_project_index",
    "motorboy_project_search",
    "motorboy_study_knowledge_search",
    "motorboy_study_source_list",
    "motorboy_skill_catalog_search",
    "motorboy_skill_catalog_get",
    "motorboy_skill_menu",
    "motorboy_ecu_file_search",
    "motorboy_ecu_file_get",
    "motorboy_catalog_status"
  ]);
  assert.deepEqual(health.capabilities.resources, { listChanged: false, subscribe: false });
  assert.doesNotMatch(healthRes.body, /secret|token|password|api[_-]?key/i);

  const pluginRes = {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body || ""; }
  };
  pluginHandler({ method: "GET" }, pluginRes);
  const inventory = JSON.parse(pluginRes.body);
  assert.equal(pluginRes.statusCode, 200);
  assert.equal(inventory.ok, true);
  assert.equal(inventory.externalPluginRuntime, "not-installed");
  assert.equal(inventory.counts.builtin, inventory.plugins.length);
  assert.equal(inventory.counts.external, 0);
  assert.ok(inventory.plugins.some((plugin) => plugin.id === "motorboy.local-model-lab"));
  assert.ok(inventory.plugins.some((plugin) => plugin.id === "motorboy.market-data-connectors"));
  assert.ok(inventory.plugins.some((plugin) => plugin.id === "motorboy.video-game-learning"));
  assert.ok(inventory.plugins.some((plugin) => plugin.id === "motorboy.project-atlas"));
  assert.doesNotMatch(pluginRes.body, /AIza|sk-[A-Za-z0-9]/);
});

test("MCP endpoint rate limits abusive callers", async () => {
  resetRateLimits();
  const app = await listen(mcpHandler);
  try {
    let last;
    for (let index = 0; index < 61; index += 1) {
      last = await rpc(app, { jsonrpc: "2.0", id: index, method: "ping" }, "203.0.113.77");
    }
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers["retry-after"]) >= 1);
    assert.deepEqual(JSON.parse(last.text), { error: "rate_limited" });
  } finally {
    await app.close();
  }
});

test("MCP exposes Git-backed skill prompts and catalog resources when Supabase is configured", async () => {
  resetRateLimits();
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousFetch = globalThis.fetch;
  process.env.SUPABASE_URL = "https://catalog-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";

  const skillId = "11111111-1111-4111-8111-111111111111";
  const ecuId = "22222222-2222-4222-8222-222222222222";
  const skillRow = {
    id: skillId,
    name: "MotorBoy-ECU",
    description: "ECU reference skill",
    collection: "studio-skills",
    subdomain: "general",
    category: "dual-use",
    risk_class: "dual_use",
    source_url: "https://github.com/sirisakboy/love-u/blob/abc/skills/motorboy-ecu/SKILL.md",
    source_path: "skills/motorboy-ecu/SKILL.md",
    source_commit: "abc123",
    content_sha256: "a".repeat(64),
    execution_policy: "disabled",
    total_count: 1
  };
  const fullSkill = {
    ...skillRow,
    classification_reason: "local-skill-policy",
    tags: ["studio-skills"],
    version: "1.0.0",
    author: "MotorBoy",
    license: "MIT",
    frameworks: {},
    content_markdown: "# MotorBoy ECU\nUse for reference only.",
    source_repo: "https://github.com/sirisakboy/love-u",
    has_scripts: false,
    script_count: 0,
    reference_count: 0
  };
  const routes = {
    "/rest/v1/rpc/list_studio_skills": [skillRow],
    "/rest/v1/rpc/get_studio_skill_by_ref": [fullSkill],
    "/rest/v1/rpc/get_studio_skill_by_id": [fullSkill],
    "/rest/v1/rpc/get_studio_ecu_by_id": [{
      id: ecuId,
      file_name: "38770-K0F-T01.bin",
      source_repo: "https://github.com/sirisakboy/file",
      source_path: "2021 S6/38770-K0F-T01.bin",
      extension: "bin",
      size_bytes: 262144,
      sha256: "b".repeat(64),
      category: "rom",
      make: "Honda",
      model: "Monkey125",
      ecu_id: "38770-K0F-T01",
      file_role: "stock-rom",
      storage_bucket: null,
      storage_object: null,
      source_url: "https://github.com/sirisakboy/file/blob/abc/2021%20S6/38770-K0F-T01.bin",
      download_url: "https://raw.githubusercontent.com/sirisakboy/file/abc/2021%20S6/38770-K0F-T01.bin",
      source_ref: "main",
      source_commit: "def456",
      git_blob_sha: "c".repeat(40),
      is_canonical: true,
      duplicate_of_path: "",
      metadata: { binaryStorage: "github-only" }
    }],
    "/rest/v1/rpc/studio_skill_menu": {
      total: 1,
      collections: [{ collection: "studio-skills", count: 1 }],
      subdomains: [{ collection: "studio-skills", subdomain: "general", count: 1 }],
      categories: { "dual-use": 1 },
      executionPolicy: "disabled"
    },
    "/rest/v1/rpc/studio_catalog_stats": {
      skills: 849,
      skillCollections: 3,
      ecuFiles: 376,
      ecuCanonicalFiles: 297,
      ecuBytes: 18077686,
      importRuns: 6,
      binaryStorage: "github-only"
    }
  };
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname;
    if (!Object.hasOwn(routes, path)) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(routes[path]), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  const app = await listen(mcpHandler);
  try {
    const prompts = await rpc(app, { jsonrpc: "2.0", id: 1, method: "prompts/list", params: {} });
    const promptPayload = JSON.parse(prompts.text).result;
    assert.equal(promptPayload.prompts.length, 1);
    assert.equal(promptPayload.prompts[0].name, "skill.studio-skills.MotorBoy-ECU");
    assert.equal(promptPayload.prompts[0].arguments[0].name, "task");
    assert.equal(promptPayload.nextCursor, undefined);

    const prompt = await rpc(app, {
      jsonrpc: "2.0",
      id: 2,
      method: "prompts/get",
      params: { name: "skill.studio-skills.MotorBoy-ECU", arguments: { task: "Explain safe use." } }
    });
    const promptGetPayload = JSON.parse(prompt.text).result;
    assert.equal(promptGetPayload.messages[0].role, "user");
    assert.match(promptGetPayload.messages[0].content.text, /Use for reference only/);
    assert.match(promptGetPayload.messages[0].content.text, /Explain safe use/);
    assert.match(promptGetPayload.messages[0].content.text, /Execution policy: disabled/);
    assert.equal(promptGetPayload._meta.executionPolicy, "disabled");

    const badPrompt = await rpc(app, {
      jsonrpc: "2.0",
      id: 3,
      method: "prompts/get",
      params: { name: "not-a-skill-prompt" }
    });
    assert.equal(JSON.parse(badPrompt.text).error.code, -32602);

    const menu = await rpc(app, {
      jsonrpc: "2.0",
      id: 4,
      method: "resources/read",
      params: { uri: "motorboy://skills/menu" }
    });
    const menuPayload = JSON.parse(menu.text).result;
    assert.equal(JSON.parse(menuPayload.contents[0].text).total, 1);

    const ecuResource = await rpc(app, {
      jsonrpc: "2.0",
      id: 5,
      method: "resources/read",
      params: { uri: `motorboy://ecu/${ecuId}` }
    });
    const ecuPayload = JSON.parse(ecuResource.text).result;
    const ecuRecord = JSON.parse(ecuPayload.contents[0].text);
    assert.equal(ecuRecord.ecu_id, "38770-K0F-T01");
    assert.equal(ecuRecord.binaryContentReturned, false);

    const status = await rpc(app, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "motorboy_catalog_status", arguments: {} }
    });
    const statusPayload = JSON.parse(status.text).result.structuredContent;
    assert.equal(statusPayload.ok, true);
    assert.equal(statusPayload.stats.skills, 849);
    assert.equal(statusPayload.stats.ecuCanonicalFiles, 297);
  } finally {
    await app.close();
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});

test("skill prompt names round-trip collection and exact skill name", () => {
  const { promptNameFor, parsePromptName } = require(path.join(ROOT, "api/mcp.js"));
  const name = promptNameFor({ collection: "studio-skills", name: "MotorBoy-ECU" });
  assert.equal(name, "skill.studio-skills.MotorBoy-ECU");
  assert.deepEqual(parsePromptName(name), { collection: "studio-skills", name: "MotorBoy-ECU" });
  assert.equal(parsePromptName("tool.motorboy"), null);
});
