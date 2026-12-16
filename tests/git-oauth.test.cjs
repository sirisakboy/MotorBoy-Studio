"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const catalogHandler = require("../api/catalog");

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        origin: `http://127.0.0.1:${port}`,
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

function cookieFrom(headers, name) {
  const cookies = Array.isArray(headers["set-cookie"]) ? headers["set-cookie"] : [headers["set-cookie"] || ""];
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  return cookie ? cookie.split(";", 1)[0] : "";
}

function queryRoute(path, query = {}) {
  const params = new URLSearchParams({ route: "oauth", path, ...query });
  return `/api/catalog?${params.toString()}`;
}

const ENV_KEYS = ["APP_URL", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GITLAB_CLIENT_ID", "GITLAB_CLIENT_SECRET"];

async function withOAuthEnvironment(callback) {
  const saved = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.GITHUB_CLIENT_ID = "github-client-id-test";
  process.env.GITHUB_CLIENT_SECRET = "github-client-secret-test-strong-random-value";
  process.env.GITLAB_CLIENT_ID = "gitlab-client-id-test";
  process.env.GITLAB_CLIENT_SECRET = "gitlab-client-secret-test-strong-random-value";
  delete process.env.APP_URL;
  try {
    await callback();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("Git OAuth routes are served by the consolidated Vercel handler with stable encrypted sessions", async () => {
  await withOAuthEnvironment(async () => {
    const originalFetch = global.fetch;
    const upstreamCalls = [];
    global.fetch = async (url, options = {}) => {
      const target = String(url);
      upstreamCalls.push({ url: target, options });
      if (target === "https://github.com/login/oauth/access_token") {
        return new Response(JSON.stringify({ access_token: "gho_private_access_token_for_test" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (target === "https://api.github.com/user") {
        return new Response(JSON.stringify({ login: "motorboy-owner", avatar_url: "https://avatars.githubusercontent.com/u/1" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (target === "https://api.github.com/user/repos?sort=updated&per_page=15") {
        return new Response(JSON.stringify([{
          id: 91,
          full_name: "motorboy-owner/project-one",
          private: true,
          default_branch: "main",
          language: "JavaScript",
          updated_at: "2026-12-01T12:00:00Z",
          html_url: "https://github.com/motorboy-owner/project-one"
        }]), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      throw new Error(`Unexpected Git provider request: ${target}`);
    };

    const firstInstance = await listen(catalogHandler);
    let secondInstance;
    try {
      const start = await request(`${firstInstance.origin}${queryRoute("/api/auth/github/url")}`);
      assert.equal(start.status, 200);
      const auth = JSON.parse(start.text);
      assert.equal(auth.provider, "github");
      const authorizeUrl = new URL(auth.url);
      const state = authorizeUrl.searchParams.get("state");
      assert.match(state, /^[a-f0-9]{48}$/);
      assert.equal(authorizeUrl.searchParams.get("redirect_uri"), `${firstInstance.origin}/auth/callback`);
      assert.equal(authorizeUrl.searchParams.get("scope"), "read:user repo");
      const stateCookie = cookieFrom(start.headers, "mb_gh_oauth_state");
      assert.ok(stateCookie);
      assert.match(String(start.headers["set-cookie"]), /HttpOnly/);
      assert.match(String(start.headers["set-cookie"]), /SameSite=Lax/i);

      const callback = await request(`${firstInstance.origin}${queryRoute("/auth/callback", { code: "code-test", state })}`, {
        headers: { cookie: stateCookie }
      });
      assert.equal(callback.status, 200);
      assert.match(callback.text, /window\.opener\.postMessage\(data, targetOrigin\)/);
      assert.match(callback.text, new RegExp(firstInstance.origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.doesNotMatch(callback.text, /postMessage\(data, "\*"\)/);
      const encryptedSessionCookie = cookieFrom(callback.headers, "mb_gh_session");
      assert.ok(encryptedSessionCookie);
      assert.equal(encryptedSessionCookie.includes("gho_private_access_token_for_test"), false);

      // A second server instance can decrypt the session; no process-local Map is needed.
      secondInstance = await listen(catalogHandler);
      const status = await request(`${secondInstance.origin}${queryRoute("/api/auth/status")}`, {
        headers: { cookie: encryptedSessionCookie }
      });
      assert.equal(status.status, 200);
      const authStatus = JSON.parse(status.text);
      assert.deepEqual(authStatus.github, { configured: true, connected: true, login: "motorboy-owner" });
      assert.deepEqual(authStatus.gitlab, { configured: true, connected: false, login: null });

      const repositories = await request(`${secondInstance.origin}${queryRoute("/api/git/repos", { provider: "github" })}`, {
        headers: { cookie: encryptedSessionCookie }
      });
      assert.equal(repositories.status, 200);
      const payload = JSON.parse(repositories.text);
      assert.equal(payload.ok, true);
      assert.equal(payload.provider, "github");
      assert.equal(payload.login, "motorboy-owner");
      assert.deepEqual(payload.repos[0], {
        id: "91",
        fullName: "motorboy-owner/project-one",
        private: true,
        defaultBranch: "main",
        language: "JavaScript",
        updatedAt: "2026-12-01T12:00:00Z",
        htmlUrl: "https://github.com/motorboy-owner/project-one"
      });
      assert.ok(upstreamCalls.some((call) => call.options.headers?.Authorization === "Bearer gho_private_access_token_for_test"));
      assert.doesNotMatch(JSON.stringify([status.text, repositories.text]), /gho_private_access_token_for_test/);

      const logout = await request(`${secondInstance.origin}${queryRoute("/api/auth/logout")}`, {
        method: "POST",
        headers: {
          origin: secondInstance.origin,
          cookie: encryptedSessionCookie,
          "content-type": "application/json"
        },
        body: JSON.stringify({ provider: "github" })
      });
      assert.equal(logout.status, 200);
      assert.deepEqual(JSON.parse(logout.text), { ok: true });
      assert.match(String(logout.headers["set-cookie"]), /mb_gh_session=;/);

      const crossOriginLogout = await request(`${secondInstance.origin}${queryRoute("/api/auth/logout")}`, {
        method: "POST",
        headers: {
          origin: "https://attacker.example",
          cookie: encryptedSessionCookie,
          "content-type": "application/json"
        },
        body: JSON.stringify({ provider: "all" })
      });
      assert.equal(crossOriginLogout.status, 403);
    } finally {
      global.fetch = originalFetch;
      await firstInstance.close();
      await secondInstance?.close();
    }
  });
});

test("Git OAuth uses provider-specific state cookies and rejects a callback state mismatch", async () => {
  await withOAuthEnvironment(async () => {
    const instance = await listen(catalogHandler);
    try {
      const start = await request(`${instance.origin}${queryRoute("/api/auth/gitlab/url")}`);
      assert.equal(start.status, 200);
      const auth = JSON.parse(start.text);
      assert.equal(auth.provider, "gitlab");
      const authorizeUrl = new URL(auth.url);
      assert.equal(authorizeUrl.searchParams.get("scope"), "read_api read_user");
      assert.equal(authorizeUrl.searchParams.get("redirect_uri"), `${instance.origin}/auth/gitlab/callback`);
      const stateCookie = cookieFrom(start.headers, "mb_gl_oauth_state");
      assert.ok(stateCookie);
      assert.equal(cookieFrom(start.headers, "mb_gh_oauth_state"), "");

      const callback = await request(`${instance.origin}${queryRoute("/auth/gitlab/callback", { code: "code-test", state: "0".repeat(48) })}`, {
        headers: { cookie: stateCookie }
      });
      assert.equal(callback.status, 200);
      assert.match(callback.text, /Invalid or expired OAuth state/);
      assert.equal(callback.headers["set-cookie"].some((cookie) => cookie.startsWith("mb_gl_oauth_state=;")), true);
    } finally {
      await instance.close();
    }
  });
});
