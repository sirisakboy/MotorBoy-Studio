"use strict";

// Read-only model/client discovery over a curated project manifest.
// This endpoint never scans the host filesystem and cannot read browser memory.
const manifest = require("../atlas/project-index.json");
const { consumeRateLimit, requestIp } = require("../core/agent/http");

const CATEGORIES = new Set(["file", "data", "skill", "tool", "memory"]);

function fileRuntime(filePath) {
  if (filePath.startsWith("assets/")) return "browser";
  if (filePath.startsWith("api/") || filePath.startsWith("core/")) return "serverless";
  if (filePath.startsWith("tests/") || filePath.startsWith("scripts/")) return "node";
  if (filePath.startsWith("migrations/")) return "postgres";
  return "static";
}

function flattenAtlas(index = manifest) {
  const resources = (index.resources || []).map((resource) => ({
    ...resource,
    source: "project-index"
  }));
  const curatedPaths = new Set(resources.map((resource) => resource.path).filter(Boolean));
  const indexedFiles = (index.inventory?.files || [])
    .filter((file) => file && typeof file.path === "string" && !curatedPaths.has(file.path))
    .map((file) => {
      const segments = file.path.split("/");
      return {
        id: `path:${file.path}`,
        category: "file",
        title: file.path,
        description: `Repository ${file.extension || "file"} file, ${Number(file.bytes) || 0} bytes. Indexed path metadata only.`,
        tags: [...new Set([segments[0], file.extension, "file-index"].filter(Boolean))],
        runtime: fileRuntime(file.path),
        path: file.path,
        bytes: Number(file.bytes) || 0,
        modelUse: "Read this repository file when its path matches the task. The Atlas API does not return file contents.",
        source: "file-index"
      };
    });
  const storage = (index.storage || []).map((entry) => ({
    id: entry.id,
    category: "data",
    title: entry.id,
    description: entry.contains,
    tags: [entry.backend, entry.owner, entry.privacy].filter(Boolean),
    runtime: entry.backend,
    path: entry.owner,
    location: entry.key || [entry.database, entry.store].filter(Boolean).join("/") || "",
    privacy: entry.privacy,
    modelUse: entry.modelAccess,
    source: "project-index"
  }));
  const skills = (index.skills || []).map((skill) => ({
    id: skill.id,
    category: "skill",
    title: skill.title,
    description: `${(skill.inputs || []).join(", ")} → ${(skill.outputs || []).join(", ")}`,
    tags: skill.tags || [],
    runtime: skill.runtime,
    path: skill.entry,
    endpoint: skill.ui,
    permissions: skill.permissions || [],
    inputs: skill.inputs || [],
    outputs: skill.outputs || [],
    steps: skill.steps || [],
    modelUse: `Run the documented steps in ${skill.entry}.`,
    source: "project-index"
  }));
  const memory = (index.memory || []).map((entry) => ({
    id: entry.id,
    category: "memory",
    title: entry.title,
    description: entry.contains,
    tags: [entry.backend, entry.owner].filter(Boolean),
    runtime: entry.backend,
    location: entry.location,
    privacy: entry.privacy,
    modelUse: entry.export,
    source: "project-index"
  }));
  return [...resources, ...storage, ...skills, ...memory, ...indexedFiles];
}

function searchAtlas(index, { query = "", category = "", limit = 20 } = {}) {
  const normalizedQuery = String(query || "").normalize("NFKC").trim().slice(0, 200);
  const normalizedCategory = CATEGORIES.has(category) ? category : "";
  const terms = normalizedQuery.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const includeFileInventory = Boolean(normalizedQuery || normalizedCategory);
  const docs = flattenAtlas(index).filter((doc) => {
    if (normalizedCategory && doc.category !== normalizedCategory) return false;
    // Keep the default overview curated; expose the complete path inventory
    // as soon as the caller searches or explicitly asks for files.
    return includeFileInventory || doc.source !== "file-index";
  });
  const scored = [];
  for (const doc of docs) {
    const title = String(doc.title || "").toLocaleLowerCase();
    const tags = (doc.tags || []).join(" ").toLocaleLowerCase();
    const location = [doc.path, doc.endpoint, doc.location].filter(Boolean).join(" ").toLocaleLowerCase();
    const description = String(doc.description || "").toLocaleLowerCase();
    const haystack = `${title} ${tags} ${location} ${description}`;
    if (terms.some((term) => !haystack.includes(term))) continue;
    let score = 0;
    for (const term of terms) {
      if (title === term) score += 30;
      else if (title.includes(term)) score += 10;
      if (tags.includes(term)) score += 6;
      if (location.includes(term)) score += 4;
      if (description.includes(term)) score += 2;
    }
    scored.push({ doc, score });
  }
  scored.sort((a, b) => b.score - a.score || String(a.doc.title).localeCompare(String(b.doc.title)));
  const bounded = Math.max(1, Math.min(100, Math.floor(Number(limit) || 20)));
  return {
    query: normalizedQuery,
    category: normalizedCategory,
    total: scored.length,
    results: scored.slice(0, bounded).map(({ doc, score }) => ({ ...doc, score }))
  };
}

function categoryCounts(index = manifest) {
  return flattenAtlas(index).reduce((counts, doc) => {
    counts[doc.category] = (counts[doc.category] || 0) + 1;
    return counts;
  }, {});
}

function send(res, status, payload, cacheControl = "no-store, max-age=0") {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(payload));
}

module.exports = function atlas(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    send(res, 405, { ok: false, error: "method_not_allowed" });
    return;
  }
  const rate = consumeRateLimit(`atlas:${requestIp(req)}`, Date.now(), 60, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))));
    send(res, 429, { ok: false, error: "rate_limited" });
    return;
  }
  const url = new URL(req.url || "/", "http://motorboy.local");
  if (url.searchParams.get("manifest") === "1") {
    send(res, 200, { ok: true, ...manifest }, "public, max-age=300, s-maxage=300");
    return;
  }
  const category = String(url.searchParams.get("category") || "").toLowerCase();
  if (category && !CATEGORIES.has(category)) {
    send(res, 400, { ok: false, error: "invalid_category" });
    return;
  }
  const result = searchAtlas(manifest, {
    query: url.searchParams.get("q") || "",
    category,
    limit: url.searchParams.get("limit") || 20
  });
  const cacheControl = result.query || result.category
    ? "no-store, max-age=0"
    : "public, max-age=300, s-maxage=300";
  send(res, 200, {
    ok: true,
    project: manifest.project,
    categories: manifest.categories,
    counts: categoryCounts(),
    query: result.query,
    category: result.category,
    total: result.total,
    results: result.results,
    coverage: {
      mode: "curated-metadata-plus-file-and-storage-inventory",
      curatedResources: manifest.resources.length,
      indexedFiles: manifest.inventory?.files?.length || 0,
      browserStorageKeys: manifest.inventory?.storageKeys?.length || 0,
      note: "Search covers metadata and file paths, not file contents or browser memory. Use q or category=file to include the complete file path inventory."
    },
    conventions: manifest.conventions
  }, cacheControl);
};

module.exports.manifest = manifest;
module.exports.flattenAtlas = flattenAtlas;
module.exports.searchAtlas = searchAtlas;
module.exports.categoryCounts = categoryCounts;
