const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const VERCEL_HOBBY_FUNCTION_LIMIT = 12;

function javascriptFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return javascriptFiles(fullPath);
    return entry.isFile() && entry.name.endsWith(".js") ? [fullPath] : [];
  });
}

test("Vercel Hobby deployment stays within the serverless function limit", () => {
  const functions = javascriptFiles(path.join(ROOT, "api"));
  assert.ok(
    functions.length <= VERCEL_HOBBY_FUNCTION_LIMIT,
    `expected at most ${VERCEL_HOBBY_FUNCTION_LIMIT} API functions, found ${functions.length}`
  );
});

test("consolidated public API rewrites resolve to deployed handlers", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const rewrites = new Map((vercel.rewrites || []).map((rule) => [rule.source, rule.destination]));
  const publicEndpoints = [
    "/api/atlas",
    "/api/market-data",
    "/api/plugins",
    "/api/dropbox",
    "/api/auth/github/url",
    "/api/auth/gitlab/url",
    "/api/auth/status",
    "/api/auth/logout",
    "/api/git/repos",
    "/api/git/inspect",
    "/api/git/create-issue",
    "/auth/callback",
    "/auth/gitlab/callback",
    "/api/mcp/health",
    "/api/study/status",
    "/api/study/sources",
    "/api/study/run",
    "/api/study/knowledge",
    "/api/study/worker"
  ];
  for (const endpoint of publicEndpoints) {
    const destination = rewrites.get(endpoint);
    assert.ok(destination, `${endpoint} must have a rewrite`);
    const url = new URL(destination, "http://localhost");
    assert.ok(url.searchParams.get("route"), `${endpoint} must select a consolidated route`);
    if (endpoint.startsWith("/api/auth/") || endpoint.startsWith("/api/git/") || endpoint.startsWith("/auth/")) {
      assert.equal(url.searchParams.get("path"), endpoint, `${endpoint} must reach the matching OAuth path`);
    }
    const handlerPath = path.join(ROOT, `${url.pathname.replace(/^\//, "")}.js`);
    assert.ok(fs.existsSync(handlerPath), `${endpoint} missing ${handlerPath}`);
  }
});