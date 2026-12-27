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

test("supplemental rewrites map to existing router modules", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const supplemental = (vercel.rewrites || []).filter((rule) => String(rule.destination || "").includes("route=supplemental"));
  assert.ok(supplemental.length >= 8, "expected supplemental rewrites for owner-sync, kline, gemini, crypto, news, tts, clarify and t2t");
  const routers = {
    "/api/owner-sync": "core/auth/owner-pin-sync.js",
    "/api/kline": "core/kline/routes.js",
    "/api/gemini": "core/gemini/routes.js",
    "/api/crypto": "core/http/public-feeds.js",
    "/api/news": "core/http/public-feeds.js",
    "/api/tts": "core/tts/routes.js",
    "/api/clarify": "core/clarify/routes.js",
    "/api/t2t": "core/t2t-bot/routes.js",
    "/api/huggingface": "core/huggingface/routes.js"
  };
  for (const rule of supplemental) {
    const prefix = Object.keys(routers).find((candidate) => rule.source.startsWith(candidate));
    assert.ok(prefix, `supplemental source ${rule.source} has no registered router`);
    assert.ok(fs.existsSync(path.join(ROOT, routers[prefix])), `${rule.source} missing router ${routers[prefix]}`);
  }
});

test("every cron target resolves to a deployed handler file or rewrite destination", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const rewrites = vercel.rewrites || [];
  for (const cron of vercel.crons || []) {
    const candidatePaths = [
      `${cron.path}.js`,
      path.join(cron.path, "index.js"),
      cron.path
    ].map((candidate) => path.join(ROOT, candidate.replace(/^\//, "")));
    let resolves = candidatePaths.some((candidate) => fs.existsSync(candidate));
    if (!resolves) {
      const rule = rewrites.find((entry) => entry.source === cron.path);
      if (rule) {
        const destinationFile = `${rule.destination.split("?")[0].replace(/^\//, "")}.js`;
        resolves = fs.existsSync(path.join(ROOT, destinationFile));
      }
    }
    assert.ok(resolves, `cron ${cron.path} points to a handler that does not exist`);
  }
});

test("OAuth popup remains usable under the deployed CSP and opener policy", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const globalHeaders = vercel.headers.find((rule) => rule.source === "/(.*)")?.headers || [];
  const coop = globalHeaders.find((header) => header.key === "Cross-Origin-Opener-Policy")?.value;
  const csp = globalHeaders.find((header) => header.key === "Content-Security-Policy")?.value || "";
  assert.equal(coop, "same-origin-allow-popups");
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.ok(fs.existsSync(path.join(ROOT, "assets/oauth-popup.js")));
});

test("Android APK tags publish a version-matched GitHub Release and README download", () => {
  const workflow = fs.readFileSync(path.join(ROOT, ".github/workflows/build-android-webview-apk.yml"), "utf8");
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.match(workflow, /tags:\s*\n\s+-\s+"v\*"/);
  assert.match(workflow, /Verify release tag matches Android version/);
  assert.match(workflow, /RELEASE_TAG"\s*!=\s*"v\$VERSION_NAME"/);
  assert.match(workflow, /uses: gradle\/actions\/setup-gradle@v5/);
  assert.match(workflow, /uses: actions\/upload-artifact@v7/);
  assert.match(workflow, /uses: actions\/download-artifact@v8/);
  assert.match(workflow, /publish-release:[\s\S]*?permissions:\s*\n\s+contents: write/);
  assert.match(workflow, /gh release create[\s\S]*?--verify-tag/);
  assert.match(workflow, /gh release upload[\s\S]*?--clobber/);
  assert.match(workflow, /sha256sum release\/motorboy-studio-webview-debug\.apk/);
  assert.match(readme, /releases\/latest\/download\/motorboy-studio-webview-debug\.apk/);
  assert.match(readme, /actions\/workflows\/build-android-webview-apk\.yml/);
  assert.match(readme, /debug-signed/);
});
