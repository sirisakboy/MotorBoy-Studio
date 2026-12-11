"use strict";

const crypto = require("node:crypto");
const express = require("express");

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const pendingStates = new Map();
const oauthSessions = new Map();

function pruneExpired() {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  for (const [k, v] of oauthSessions.entries()) {
    if (v.expiresAt <= now) oauthSessions.delete(k);
  }
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function cookieOptions(maxAgeMs) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/",
    maxAge: maxAgeMs
  };
}

function getAppOrigin(req) {
  const raw = String(process.env.APP_URL || "").trim();
  if (raw && raw !== "MY_APP_URL") {
    try {
      return new URL(raw).origin;
    } catch {
      // Fall through to request origin
    }
  }
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "localhost:3000").split(",")[0].trim();
  return `${proto}://${host}`;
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

function renderPopupResult(ok, provider, message) {
  const payload = JSON.stringify({
    type: ok ? "OAUTH_AUTH_SUCCESS" : "OAUTH_AUTH_ERROR",
    provider,
    message: String(message || "")
  });
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>MotorBoy Studio OAuth</title></head>
<body style="background:#09060d;color:#f5f0ff;font-family:system-ui,sans-serif;padding:24px;text-align:center;">
  <p>${ok ? "Authentication successful. Returning to MotorBoy Studio…" : "Authentication did not complete. You may close this window."}</p>
  <script>
    (function () {
      var data = ${payload};
      if (window.opener && typeof window.opener.postMessage === "function") {
        window.opener.postMessage(data, "*");
        window.close();
      } else {
        window.location.href = "/";
      }
    })();
  </script>
</body>
</html>`;
}

function getSession(req, provider) {
  pruneExpired();
  const cookieName = provider === "gitlab" ? "mb_gl_session" : "mb_gh_session";
  const token = req.cookies?.[cookieName];
  if (!token) return null;
  const session = oauthSessions.get(token);
  if (!session || session.provider !== provider || session.expiresAt <= Date.now()) {
    return null;
  }
  return session;
}

function createGitOAuthRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "64kb" }));

  // 1. Auth URL endpoints
  router.get("/api/auth/github/url", (req, res) => {
    pruneExpired();
    const clientId = String(process.env.GITHUB_CLIENT_ID || "").trim();
    if (!clientId) {
      return res.status(400).json({
        ok: false,
        error: "github_oauth_not_configured",
        message: "ยังไม่ได้ตั้งค่า GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET ใน AI Studio Secrets"
      });
    }
    const state = crypto.randomBytes(24).toString("hex");
    const nonce = crypto.randomBytes(24).toString("hex");
    pendingStates.set(state, {
      provider: "github",
      nonceHash: sha256Hex(nonce),
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS
    });
    res.cookie("oauth_state_nonce", nonce, cookieOptions(OAUTH_STATE_TTL_MS));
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
    pruneExpired();
    const clientId = String(process.env.GITLAB_CLIENT_ID || "").trim();
    if (!clientId) {
      return res.status(400).json({
        ok: false,
        error: "gitlab_oauth_not_configured",
        message: "ยังไม่ได้ตั้งค่า GITLAB_CLIENT_ID / GITLAB_CLIENT_SECRET ใน AI Studio Secrets"
      });
    }
    const state = crypto.randomBytes(24).toString("hex");
    const nonce = crypto.randomBytes(24).toString("hex");
    pendingStates.set(state, {
      provider: "gitlab",
      nonceHash: sha256Hex(nonce),
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS
    });
    res.cookie("oauth_state_nonce", nonce, cookieOptions(OAUTH_STATE_TTL_MS));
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
    pruneExpired();
    const code = String(req.query.code || "").trim();
    const state = String(req.query.state || "").trim();
    const nonce = String(req.cookies?.oauth_state_nonce || "");
    res.clearCookie("oauth_state_nonce", cookieOptions(0));

    const entry = pendingStates.get(state);
    pendingStates.delete(state);
    if (!code || !entry || entry.provider !== "github" || !timingSafeHexEqual(entry.nonceHash, sha256Hex(nonce))) {
      return res.status(200).type("html").send(renderPopupResult(false, "github", "Invalid or expired OAuth state"));
    }

    const clientId = String(process.env.GITHUB_CLIENT_ID || "").trim();
    const clientSecret = String(process.env.GITHUB_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) {
      return res.status(200).type("html").send(renderPopupResult(false, "github", "GitHub OAuth credentials missing"));
    }

    try {
      const tokenResp = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${getAppOrigin(req)}/auth/callback`
        }),
        signal: AbortSignal.timeout(8000)
      });
      const tokenData = await tokenResp.json();
      if (!tokenData?.access_token) {
        return res.status(200).type("html").send(renderPopupResult(false, "github", tokenData?.error_description || "Token exchange failed"));
      }
      const userResp = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "MotorBoy-Studio"
        },
        signal: AbortSignal.timeout(8000)
      });
      const user = userResp.ok ? await userResp.json() : {};
      const sessionId = crypto.randomBytes(32).toString("hex");
      oauthSessions.set(sessionId, {
        provider: "github",
        accessToken: tokenData.access_token,
        login: String(user.login || "github-user"),
        avatarUrl: String(user.avatar_url || ""),
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      res.cookie("mb_gh_session", sessionId, cookieOptions(SESSION_TTL_MS));
      return res.status(200).type("html").send(renderPopupResult(true, "github", "Connected"));
    } catch (err) {
      console.error("[oauth/github]", err?.message || err);
      return res.status(200).type("html").send(renderPopupResult(false, "github", "OAuth exchange error"));
    }
  }

  async function handleGitLabCallback(req, res) {
    pruneExpired();
    const code = String(req.query.code || "").trim();
    const state = String(req.query.state || "").trim();
    const nonce = String(req.cookies?.oauth_state_nonce || "");
    res.clearCookie("oauth_state_nonce", cookieOptions(0));

    const entry = pendingStates.get(state);
    pendingStates.delete(state);
    if (!code || !entry || entry.provider !== "gitlab" || !timingSafeHexEqual(entry.nonceHash, sha256Hex(nonce))) {
      return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "Invalid or expired OAuth state"));
    }

    const clientId = String(process.env.GITLAB_CLIENT_ID || "").trim();
    const clientSecret = String(process.env.GITLAB_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) {
      return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "GitLab OAuth credentials missing"));
    }

    try {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: `${getAppOrigin(req)}/auth/gitlab/callback`
      });
      const tokenResp = await fetch("https://gitlab.com/oauth/token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(8000)
      });
      const tokenData = await tokenResp.json();
      if (!tokenData?.access_token) {
        return res.status(200).type("html").send(renderPopupResult(false, "gitlab", tokenData?.error_description || "Token exchange failed"));
      }
      const userResp = await fetch("https://gitlab.com/api/v4/user", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(8000)
      });
      const user = userResp.ok ? await userResp.json() : {};
      const sessionId = crypto.randomBytes(32).toString("hex");
      oauthSessions.set(sessionId, {
        provider: "gitlab",
        accessToken: tokenData.access_token,
        login: String(user.username || "gitlab-user"),
        avatarUrl: String(user.avatar_url || ""),
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      res.cookie("mb_gl_session", sessionId, cookieOptions(SESSION_TTL_MS));
      return res.status(200).type("html").send(renderPopupResult(true, "gitlab", "Connected"));
    } catch (err) {
      console.error("[oauth/gitlab]", err?.message || err);
      return res.status(200).type("html").send(renderPopupResult(false, "gitlab", "OAuth exchange error"));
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
    if (provider === "all" || provider === "github") {
      if (req.cookies?.mb_gh_session) oauthSessions.delete(req.cookies.mb_gh_session);
      res.clearCookie("mb_gh_session", cookieOptions(0));
    }
    if (provider === "all" || provider === "gitlab") {
      if (req.cookies?.mb_gl_session) oauthSessions.delete(req.cookies.mb_gl_session);
      res.clearCookie("mb_gl_session", cookieOptions(0));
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
