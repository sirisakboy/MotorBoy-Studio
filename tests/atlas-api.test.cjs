const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const atlasHandler = require(path.join(ROOT, "core/http/atlas.js"));
const { manifest, searchAtlas, flattenAtlas, categoryCounts } = atlasHandler;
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

function request(url, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString("utf8")
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("Atlas manifest has valid categories and existing implementation paths", () => {
  assert.equal(manifest.schemaVersion, 1);
  assert.deepEqual(manifest.categories.map((category) => category.id), [
    "file",
    "data",
    "skill",
    "tool",
    "memory"
  ]);
  const ids = new Set();
  for (const resource of manifest.resources) {
    assert.equal(ids.has(resource.id), false, `duplicate ${resource.id}`);
    ids.add(resource.id);
    assert.ok(resource.title && resource.description);
    assert.ok(Array.isArray(resource.tags));
    if (resource.path) {
      assert.ok(fs.existsSync(path.join(ROOT, resource.path)), `${resource.id} missing ${resource.path}`);
    }
    if (resource.endpoint?.startsWith("/api/")) {
      const endpointPath = resource.endpoint.replace(/^\//, "").split("?")[0];
      const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
      const rewritten = (vercel.rewrites || []).find((rule) => rule.source === `/${endpointPath}`);
      const resolvedPath = (rewritten?.destination || `/${endpointPath}`).replace(/^\//, "").split("?")[0];
      const candidates = [
        `${endpointPath}.js`,
        path.join(endpointPath, "index.js"),
        endpointPath,
        `${resolvedPath}.js`,
        path.join(resolvedPath, "index.js"),
        resolvedPath
      ];
      assert.ok(candidates.some((candidate) => fs.existsSync(path.join(ROOT, candidate))), `${resource.id} missing endpoint`);
    }
  }
  for (const skill of manifest.skills) {
    assert.equal(ids.has(skill.id), false, `duplicate ${skill.id}`);
    ids.add(skill.id);
    assert.ok(fs.existsSync(path.join(ROOT, skill.entry)), `${skill.id} missing ${skill.entry}`);
    assert.ok(skill.inputs.length && skill.outputs.length && skill.steps.length);
  }
  for (const entry of manifest.storage) {
    if (entry.owner && entry.owner.includes("/")) {
      assert.ok(fs.existsSync(path.join(ROOT, entry.owner)), `${entry.id} missing owner`);
    }
  }
  assert.ok(manifest.inventory);
  assert.equal(manifest.inventory.generatedBy, "scripts/build-atlas.mjs");
  assert.match(manifest.inventory.privacy, /no file contents/i);
  assert.ok(manifest.inventory.files.length > 100);
  const inventoryPaths = manifest.inventory.files.map((entry) => entry.path);
  assert.equal(new Set(inventoryPaths).size, inventoryPaths.length);
  for (const filePath of inventoryPaths) {
    assert.ok(fs.existsSync(path.join(ROOT, filePath)), `inventory missing ${filePath}`);
    assert.doesNotMatch(filePath, /(^|\/)node_modules(\/|$)|(^|\/)\.git(\/|$)|^\.env$/);
  }
  assert.ok(inventoryPaths.includes("core/http/atlas.js"));
  assert.ok(inventoryPaths.includes("assets/atlas.js"));
  assert.ok(inventoryPaths.includes("scripts/build-atlas.mjs"));
  assert.ok(manifest.inventory.storageKeys.length >= 10);
  const documentedKeys = new Set(manifest.storage.flatMap((entry) => [entry.key, entry.fallbackKey].filter(Boolean)));
  for (const entry of manifest.inventory.storageKeys) {
    assert.match(entry.key, /^motorboy\.studio\.[A-Za-z0-9_.-]+$/);
    assert.ok(entry.owners.length >= 1);
    assert.ok(documentedKeys.has(entry.key), `undocumented storage key ${entry.key}`);
  }
  const counts = categoryCounts();
  assert.equal(counts.file, manifest.inventory.files.length);
  assert.equal(counts.skill, manifest.skills.length);
  assert.equal(counts.data, manifest.storage.length);
  assert.equal(counts.memory, manifest.memory.length);
  assert.ok(flattenAtlas().length > manifest.resources.length);
  const flattenedIds = flattenAtlas().map((entry) => entry.id);
  assert.equal(new Set(flattenedIds).size, flattenedIds.length);
});

test("Atlas API searches resources, skills, tools, and data with filters", async () => {
  resetRateLimits();
  const app = await listen(atlasHandler);
  try {
    const all = await request(`${app.url}/api/atlas?limit=100`);
    assert.equal(all.status, 200);
    assert.match(all.headers["cache-control"], /public, max-age=300/);
    const allPayload = JSON.parse(all.text);
    assert.equal(allPayload.ok, true);
    assert.equal(allPayload.project.id, "motorboy-studio");
    assert.equal(allPayload.total, flattenAtlas().filter((entry) => entry.source !== "file-index").length);
    assert.ok(allPayload.counts.file >= manifest.inventory.files.length);
    assert.ok(allPayload.counts.skill >= 1);
    assert.ok(allPayload.results.every((entry) => entry.id && entry.category));
    assert.ok(allPayload.results.every((entry) => entry.source !== "file-index"));
    assert.equal(allPayload.coverage.indexedFiles, manifest.inventory.files.length);
    assert.match(allPayload.coverage.note, /not file contents or browser memory/);

    const fileSearch = await request(`${app.url}/api/atlas?q=cloudflare&category=file&limit=20`);
    assert.equal(fileSearch.headers["cache-control"], "no-store, max-age=0");
    const filePayload = JSON.parse(fileSearch.text);
    assert.ok(filePayload.results.some((entry) => entry.path === "docs/cloudflare-sandbox-control-plane.md"));
    assert.ok(filePayload.results.some((entry) => entry.source === "file-index"));

    const skill = await request(`${app.url}/api/atlas?q=q-learning&category=skill`);
    assert.equal(skill.status, 200);
    const skillPayload = JSON.parse(skill.text);
    assert.equal(skillPayload.total, 1);
    assert.equal(skillPayload.results[0].id, "skill.game-qlearning");

    const memory = await request(`${app.url}/api/atlas?q=memory&category=data&limit=10`);
    const memoryPayload = JSON.parse(memory.text);
    assert.ok(memoryPayload.results.some((entry) => entry.id === "data.project-memory"));
    assert.ok(memoryPayload.results.every((entry) => entry.category === "data"));

    const full = await request(`${app.url}/api/atlas?manifest=1`);
    const fullPayload = JSON.parse(full.text);
    assert.equal(fullPayload.schemaVersion, 1);
    assert.ok(Array.isArray(fullPayload.resources));
    assert.doesNotMatch(full.text, /BEGIN PRIVATE KEY|AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{16,}|service_role/i);

    const invalid = await request(`${app.url}/api/atlas?category=unknown`);
    assert.equal(invalid.status, 400);
    assert.deepEqual(JSON.parse(invalid.text), { ok: false, error: "invalid_category" });

    const write = await request(`${app.url}/api/atlas`, "POST");
    assert.equal(write.status, 405);
    assert.equal(write.headers.allow, "GET");
  } finally {
    await app.close();
  }
});

test("Atlas search handles unmatched queries without inventing resources", () => {
  const result = searchAtlas(manifest, { query: "no-such-motorboy-resource", limit: 10 });
  assert.equal(result.total, 0);
  assert.deepEqual(result.results, []);
});

test("Atlas endpoint rate limits abusive callers", async () => {
  resetRateLimits();
  const app = await listen(atlasHandler);
  try {
    let last;
    for (let index = 0; index < 61; index += 1) {
      last = await request(`${app.url}/api/atlas?q=memory`);
    }
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers["retry-after"]) >= 1);
  } finally {
    await app.close();
  }
});
