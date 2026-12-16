"use strict";

const crypto = require("node:crypto");
const express = require("express");

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_COOKIE_NAMES = Object.freeze({ github: "mb_gh_session", gitlab: "mb_gl_session" });
const STATE_COOKIE_NAMES = Object.freeze({ github: "mb_gh_oauth_state", gitlab: "mb_gl_oauth_state" });

function timingSafeHexEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b)) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function cookieOptions(maxAgeMs, secure = true) {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeMs
  };
}

function getAppOrigin(req) {
  const raw = String(process.env.APP_URL || "").trim();
  if (raw && raw !== "MY_APP_URL") {
    try {
      const parsed = new URL(raw);
      if (["https:", "http:"].includes(parsed.protocol) && parsed.hostname && !parsed.username && !parsed.password) return parsed.origin;
    } catch {
      // Fall through to the request origin.
    }
  }
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim().toLowerCase();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "localhost:3000").split(",")[0].trim();
  if (!["https", "http"].includes(proto) || !host || /[\s/@\\]/.test(host)) return "https://localhost";
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return "https://localhost";
  }
}

function secureCookies(req) {
  return getAppOrigin(req).startsWith("https://");
}

function providerClientSecret(provider) {
  const key = provider === "gitlab" ? "GITLAB_CLIENT_SECRET" : "GITHUB_CLIENT_SECRET";
  return String(process.env[key] || "").trim();
}

function sessionKey(provider) {
  const secret = providerClientSecret(provider);
  if (!secret) return null;
  return crypto.createHash("sha256").update(`MotorBoy-Studio:git-oauth:${provider}:${secret}`).digest();
}

function sealSession(provider, session) {
  const key = sessionKey(provider);
  if (!key) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`MotorBoy-Studio:${provider}:session-v1`));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify({ ...session, provider }), "utf8"),
    cipher.final()
  ]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

function openSession(provider, token) {
  const key = sessionKey(provider);
  if (!key || typeof token !== "string" || token.length > 8192) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");
    if (iv.byteLength !== 12 || tag.byteLength !== 16 || !encrypted.byteLength) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(`MotorBoy-Studio:${provider}:session-v1`));
    decipher.setAuthTag(tag);
    const clear = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    const session = JSON.parse(clear);
    if (
      !session || session.provider !== provider ||
      typeof session.accessToken !== "string" || !session.accessToken || session.accessToken.length > 4096 ||
      typeof session.login !== "string" || !session.login || session.login.length > 120 ||
      !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()
    ) return null;
    return session;
  } catch {
    return null;
  }
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const reqOrigin = new URL(origin).origin;
    const expected = getAppOrigin(req);
    if (reqOrigin === expected) return true;
    const host = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim();
    if (host && (reqOrigin === `https://${host}` || reqOrigin === `http://${host}`)) return true;
    return false;
  } catch {
    return false;
  }
}

function renderPopupResult(ok, provider, message, targetOrigin) {
  const payload = JSON.stringify({
    type: ok ? "OAUTH_AUTH_SUCCESS" : "OAUTH_AUTH_ERROR",
    provider,
    message: String(message || "")
  }).replace(/</g, "\\u003c");
  const target = JSON.stringify(String(targetOrigin || "https://localhost")).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>MotorBoy Studio OAuth</title></head>
<body style="background:#09060d;color:#f5f0ff;font-family:system-ui,sans-serif;padding:24px;text-align:center;">
  <p>${ok ? "Authentication completed. Return to MotorBoy Studio." : "Authentication did not complete. You may close this window."}</p>
  <script>
    (function () {
      var data = ${payload};
      var targetOrigin = ${target};
      if (window.opener && typeof window.opener.postMessage === "function") {
        window.opener.postMessage(data, targetOrigin);
      }
      window.close();
    })();
  </script>
</body>
</html>`;
}

function getSession(req, provider) {
  const cookieName = SESSION_COOKIE_NAMES[provider];
  const token = cookieName ? req.cookies?.[cookieName] : "";
  return token ? openSession(provider, token) : null;
}

function createGitOAuthRouter({ parseBody = true } = {}) {
  const router = express.Router();
  if (parseBody) router.use(express.json({ limit: "64kb" }));
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });

  // 1. Auth URL endpoints
  router.get("/api/auth/github/url", (req, res) => {
    const clientId = String(process.env.GITHUB_CLIENT_ID || "").trim();
    const clientSecret = providerClientSecret("github");
    if (!clientId || !clientSecret) {
      return res.status(400).json({
        ok: false,
        error: "github_oauth_not_configured",
        message: "ยังไม่ได้ตั้งค่า GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET ใน AI Studio Secrets"
      });
    }
    const state = crypto.randomBytes(24).toString("hex");
    const stateCookie = STATE_COOKIE_NAMES.github;
    res.cookie(stateCookie, state, cookieOptions(OAUTH_STATE_TTL_MS, secureCookies(req)));
    const redirectUri = `${getAppOrigin(req)}/auth/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "read:user repo",
      state
    });
    return res.json({
      ok: true,
      provider: "github",
      url: `https://github.com/login/oauth/authorize?${params.toString()}`
    });
  });

  router.get("/api/auth/gitlab/url", (req, res) => {
    const clientId = String(process.env.GITLAB_CLIENT_ID || "").trim();
    const clientSecret = providerClientSecret("gitlab");
    if (!clientId || !clientSecret) {
      return res.status(400).json({
        ok: false,
        error: "gitlab_oauth_not_configured",
        message: "ยังไม่ได้ตั้งค่า GITLAB_CLIENT_ID / GITLAB_CLIENT_SECRET ใน AI Studio Secrets"
      });
    }
    const state = crypto.randomBytes(24).toString("hex");
    const stateCookie = STATE_COOKIE_NAMES.gitlab;
    res.cookie(stateCookie, state, cookieOptions(OAUTH_STATE_TTL_MS, secureCookies(req)));
    const redirectUri = `${getAppOrigin(req)}/auth/gitlab/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "read_api read_user",
      state
    });
    return res.json({
      ok: true,
      provider: "gitlab",
      url: `https://gitlab.com/oauth/authorize?${params.toString()}`
    });
  });

  // 2. Callback handlers (register with and without trailing slash; never return 502/503/504)
  async function handleGitHubCallback(req, res) {
    const callbackOrigin = getAppOrigin(req);
    const code = String(req.query.code || "").trim();
    const state = String(req.query.state || "").trim();
    const stateCookie = String(req.cookies?.[STATE_COOKIE_NAMES.github] || "");
    res.clearCookie(STATE_COOKIE_NAMES.github, cookieOptions(0, secureCookies(req)));
    if (!code || code.length > 2048 || !timingSafeHexEqual(state, stateCookie)) {
      return res.status(200).type("html").send(renderPopupResult(false, "github", "Invalid or expired OAuth state", callbackOrigin));
    }

    const clientId = String(process.env.GITHUB_CLIENT_ID || "").trim();
    const clientSecret = providerClientSecret("github");
    if (!clientId || !clientSecret) {
      return res.status(200).type("html").send(renderPopupResult(false, "github", "GitHub OAuth credentials missing", callbackOrigin));
    }

    try {
      const tokenResp = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${callbackOrigin}/auth/callback`
        }),
        signal: AbortSignal.timeout(8000)
      });
      const tokenData = await tokenResp.json().catch(() => ({}));
      const accessToken = typeof tokenData?.access_token === "string" && tokenData.access_token.length <= 4096
        ? tokenData.access_token
        : "";
      if (!tokenResp.ok || !accessToken) {
        return res.status(200).type("html").send(renderPopupResult(false, "github", "Token exchange failed", callbackOrigin));
      }
      const userResp = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "MotorBoy-Studio"
        },
        signal: AbortSignal.timeout(8000)
      });
      if (!userResp.ok) {
        return res.status(200).type("html").send(renderPopupResult(false, "github", "GitHub account lookup failed", callbackOrigin));
      }
      const user = await userResp.json();
      const login = String(user?.login || "").trim();
      if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) {
        return res.status(200).type("html").send(renderPopupResult(false, "github", "GitHub returned an invalid account", callbackOrigin));
      }
      const sessionCookie = sealSession("github", {
        accessToken,
        login,
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      if (!sessionCookie) {
        return res.status(200).type("html").send(renderPopupResult(false, "github", "Secure session could not be created", callbackOrigin));
      }
      res.cookie(SESSION_COOKIE_NAMES.github, sessionCookie, cookieOptions(SESSION_TTL_MS, secureCookies(req)));
      return res.status(200).type("html").send(renderPopupResult(true, "github", "Connected", callbackOrigin));
    } catch (err) {
      console.error("[oauth/github]", err?.message || err);
      return res.status(200).type("html").send(renderPopupResult(false, "github", "OAuth exchange error", callbackOrigin));
    }
  }

  async function handleGitLabCallback(req, res) {
    const callbackOrigin = getAppOrigin(req);
    const code = String(req.query.code || "").trim();
    const state = String(req.query.state || "").trim();
    const stateCookie = String(req.cookies?.[STATE_COOKIE_NAMES.gitlab] || "");
    res.clearCookie(STATE_COOKIE_NAMES.gitlab, cookieOptions(0, secureCookies(req)));
    if (!code || code.length > 2048 || !timingSafeHexEqual(state, stateCookie)) {
      return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "Invalid or expired OAuth state", callbackOrigin));
    }

    const clientId = String(process.env.GITLAB_CLIENT_ID || "").trim();
    const clientSecret = providerClientSecret("gitlab");
    if (!clientId || !clientSecret) {
      return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "GitLab OAuth credentials missing", callbackOrigin));
    }

    try {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: `${callbackOrigin}/auth/gitlab/callback`
      });
      const tokenResp = await fetch("https://gitlab.com/oauth/token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(8000)
      });
      const tokenData = await tokenResp.json().catch(() => ({}));
      const accessToken = typeof tokenData?.access_token === "string" && tokenData.access_token.length <= 4096
        ? tokenData.access_token
        : "";
      if (!tokenResp.ok || !accessToken) {
        return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "Token exchange failed", callbackOrigin));
      }
      const userResp = await fetch("https://gitlab.com/api/v4/user", {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8000)
      });
      if (!userResp.ok) {
        return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "GitLab account lookup failed", callbackOrigin));
      }
      const user = await userResp.json();
      const login = String(user?.username || "").trim();
      if (!/^[A-Za-z0-9._-]{1,120}$/.test(login)) {
        return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "GitLab returned an invalid account", callbackOrigin));
      }
      const sessionCookie = sealSession("gitlab", {
        accessToken,
        login,
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      if (!sessionCookie) {
        return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "Secure session could not be created", callbackOrigin));
      }
      res.cookie(SESSION_COOKIE_NAMES.gitlab, sessionCookie, cookieOptions(SESSION_TTL_MS, secureCookies(req)));
      return res.status(200).type("html").send(renderPopupResult(true, "gitlab", "Connected", callbackOrigin));
    } catch (err) {
      console.error("[oauth/gitlab]", err?.message || err);
      return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "OAuth exchange error", callbackOrigin));
    }
  }

  router.get(["/auth/callback", "/auth/callback/"], handleGitHubCallback);
  router.get(["/auth/gitlab/callback", "/auth/gitlab/callback/"], handleGitLabCallback);

  // 3. Status & Logout (with strict Origin check on logout)
  router.get("/api/auth/status", (req, res) => {
    const gh = getSession(req, "github");
    const gl = getSession(req, "gitlab");
    res.json({
      ok: true,
      github: {
        configured: Boolean(String(process.env.GITHUB_CLIENT_ID || "").trim() && String(process.env.GITHUB_CLIENT_SECRET || "").trim()),
        connected: Boolean(gh),
        login: gh?.login || null
      },
      gitlab: {
        configured: Boolean(String(process.env.GITLAB_CLIENT_ID || "").trim() && String(process.env.GITLAB_CLIENT_SECRET || "").trim()),
        connected: Boolean(gl),
        login: gl?.login || null
      }
    });
  });

  router.post("/api/auth/logout", (req, res) => {
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ ok: false, error: "invalid_origin" });
    }
    const provider = String(req.body?.provider || "all").toLowerCase();
    if (!["all", "github", "gitlab"].includes(provider)) {
      return res.status(400).json({ ok: false, error: "invalid_provider" });
    }
    if (provider === "all" || provider === "github") {
      res.clearCookie(SESSION_COOKIE_NAMES.github, cookieOptions(0, secureCookies(req)));
    }
    if (provider === "all" || provider === "gitlab") {
      res.clearCookie(SESSION_COOKIE_NAMES.gitlab, cookieOptions(0, secureCookies(req)));
    }
    return res.json({ ok: true });
  });

  // 4. Scoped Read-Only Git / GitHub / GitLab API proxies
  router.get("/api/git/repos", async (req, res) => {
    const provider = String(req.query.provider || "github").toLowerCase() === "gitlab" ? "gitlab" : "github";
    const session = getSession(req, provider);
    if (!session) {
      return res.status(401).json({ ok: false, error: "not_connected", provider });
    }
    try {
      if (provider === "github") {
        const resp = await fetch("https://api.github.com/user/repos?sort=updated&per_page=15", {
          headers: {
            Authorization: `Bearer ${session.accessToken}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "MotorBoy-Studio"
          },
          signal: AbortSignal.timeout(8000)
        });
        if (!resp.ok) return res.status(resp.status).json({ ok: false, error: "github_api_error" });
        const list = await resp.json();
        return res.json({
          ok: true,
          provider: "github",
          login: session.login,
          repos: (Array.isArray(list) ? list : []).map((r) => ({
            id: String(r.id),
            fullName: r.full_name,
            private: Boolean(r.private),
            defaultBranch: r.default_branch || "main",
            language: r.language || "—",
            updatedAt: r.updated_at,
            htmlUrl: r.html_url
          }))
        });
      }

      const resp = await fetch("https://gitlab.com/api/v4/projects?membership=true&order_by=last_activity_at&per_page=15", {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        signal: AbortSignal.timeout(8000)
      });
      if (!resp.ok) return res.status(resp.status).json({ ok: false, error: "gitlab_api_error" });
      const list = await resp.json();
      return res.json({
        ok: true,
        provider: "gitlab",
        login: session.login,
        repos: (Array.isArray(list) ? list : []).map((r) => ({
          id: String(r.id),
          fullName: r.path_with_namespace,
          private: r.visibility !== "public",
          defaultBranch: r.default_branch || "main",
          language: "GitLab",
          updatedAt: r.last_activity_at,
          htmlUrl: r.web_url
        }))
      });
    } catch (err) {
      console.error("[git/repos]", err?.message || err);
      return res.status(502).json({ ok: false, error: "git_fetch_failed" });
    }
  });

  router.get("/api/git/inspect", async (req, res) => {
    const provider = String(req.query.provider || "github").toLowerCase() === "gitlab" ? "gitlab" : "github";
    const repo = String(req.query.repo || "").trim();
    if (!repo || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+$/.test(repo)) {
      return res.status(400).json({ ok: false, error: "invalid_repo_name" });
    }
    const session = getSession(req, provider);
    if (!session) {
      return res.status(401).json({ ok: false, error: "not_connected", provider });
    }
    try {
      if (provider === "github") {
        const headers = {
          Authorization: `Bearer ${session.accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "MotorBoy-Studio"
        };
        const [branchesR, commitsR, pullsR] = await Promise.all([
          fetch(`https://api.github.com/repos/${repo}/branches?per_page=10`, { headers, signal: AbortSignal.timeout(8000) }),
          fetch(`https://api.github.com/repos/${repo}/commits?per_page=8`, { headers, signal: AbortSignal.timeout(8000) }),
          fetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=8`, { headers, signal: AbortSignal.timeout(8000) })
        ]);
        const branches = branchesR.ok ? await branchesR.json() : [];
        const commits = commitsR.ok ? await commitsR.json() : [];
        const pulls = pullsR.ok ? await pullsR.json() : [];
        return res.json({
          ok: true,
          provider: "github",
          repo,
          branches: (Array.isArray(branches) ? branches : []).map((b) => b.name),
          commits: (Array.isArray(commits) ? commits : []).map((c) => ({
            sha: String(c.sha || "").slice(0, 7),
            message: String(c.commit?.message || "").split("\n")[0].slice(0, 120),
            author: c.commit?.author?.name || "—",
            date: c.commit?.author?.date || null
          })),
          pullRequests: (Array.isArray(pulls) ? pulls : []).map((p) => ({
            number: p.number,
            title: String(p.title || "").slice(0, 140),
            state: p.state,
            url: p.html_url
          }))
        });
      }

      const encoded = encodeURIComponent(repo);
      const headers = { Authorization: `Bearer ${session.accessToken}` };
      const [branchesR, commitsR, mrsR] = await Promise.all([
        fetch(`https://gitlab.com/api/v4/projects/${encoded}/repository/branches?per_page=10`, { headers, signal: AbortSignal.timeout(8000) }),
        fetch(`https://gitlab.com/api/v4/projects/${encoded}/repository/commits?per_page=8`, { headers, signal: AbortSignal.timeout(8000) }),
        fetch(`https://gitlab.com/api/v4/projects/${encoded}/merge_requests?state=opened&per_page=8`, { headers, signal: AbortSignal.timeout(8000) })
      ]);
      const branches = branchesR.ok ? await branchesR.json() : [];
      const commits = commitsR.ok ? await commitsR.json() : [];
      const mrs = mrsR.ok ? await mrsR.json() : [];
      return res.json({
        ok: true,
        provider: "gitlab",
        repo,
        branches: (Array.isArray(branches) ? branches : []).map((b) => b.name),
        commits: (Array.isArray(commits) ? commits : []).map((c) => ({
          sha: String(c.short_id || c.id || "").slice(0, 7),
          message: String(c.title || "").slice(0, 120),
          author: c.author_name || "—",
          date: c.created_at || null
        })),
        pullRequests: (Array.isArray(mrs) ? mrs : []).map((m) => ({
          number: m.iid,
          title: String(m.title || "").slice(0, 140),
          state: m.state,
          url: m.web_url
        }))
      });
    } catch (err) {
      console.error("[git/inspect]", err?.message || err);
      return res.status(502).json({ ok: false, error: "git_inspect_failed" });
    }
  });

  // 5. Confirmation-gated GitHub issue proposal (strict Origin check + explicit confirmed: true)
  router.post("/api/git/create-issue", async (req, res) => {
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ ok: false, error: "invalid_origin" });
    }
    if (req.body?.confirmed !== true) {
      return res.status(400).json({ ok: false, error: "confirmation_required" });
    }
    const repo = String(req.body?.repo || "").trim();
    const title = String(req.body?.title || "").trim().slice(0, 160);
    const body = String(req.body?.body || "").trim().slice(0, 4000);
    if (!repo || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo) || !title) {
      return res.status(400).json({ ok: false, error: "invalid_issue_payload" });
    }
    const session = getSession(req, "github");
    if (!session) {
      return res.status(401).json({ ok: false, error: "not_connected", provider: "github" });
    }
    try {
      const resp = await fetch(`https://api.github.com/repos/${repo}/issues`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "MotorBoy-Studio"
        },
        body: JSON.stringify({ title, body }),
        signal: AbortSignal.timeout(8000)
      });
      const data = await resp.json();
      if (!resp.ok) {
        return res.status(resp.status).json({ ok: false, error: "github_issue_failed", message: data?.message || "Failed" });
      }
      return res.json({ ok: true, number: data.number, url: data.html_url, title: data.title });
    } catch (err) {
      console.error("[git/create-issue]", err?.message || err);
      return res.status(502).json({ ok: false, error: "github_issue_failed" });
    }
  });

  return router;
}

module.exports = {
  createGitOAuthRouter,
  isAllowedOrigin
};
