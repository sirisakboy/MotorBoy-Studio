"use strict";

const {
  cleanString,
  getSupabaseAuthConfig,
  bearerToken,
  ownerEmails,
  resolveMotorBoyRole,
  readJsonResponse,
  verifySupabaseAccessToken
} = require("../auth/supabase");

const MAX_BODY_BYTES = 16 * 1024;
const EMAIL_PATTERN = /^[^\s@<>(),;:\\[\]"\\]+@[^\s@<>(),;:\\[\]"\\]+\.[^\s@<>(),;:\\[\]"\\]+$/u;

function requestUrl(req) {
  try {
    return new URL(req.originalUrl || req.url || "/", "http://localhost");
  } catch {
    return new URL("/", "http://localhost");
  }
}

function actionOf(req) {
  const url = requestUrl(req);
  const value = (req.query && typeof req.query.action === "string" ? req.query.action : "") || url.searchParams.get("action") || "";
  return String(value).trim().toLowerCase();
}

function sendJson(res, status, payload) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (typeof res.status === "function" && typeof res.json === "function") return res.status(status).json(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body === null) return { ok: false, error: "invalid_json" };
  if (req.body !== undefined && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    if (Array.isArray(req.body)) return { ok: false, error: "invalid_json" };
    let serialized;
    try { serialized = JSON.stringify(req.body); } catch { return { ok: false, error: "invalid_json" }; }
    if (Buffer.byteLength(serialized || "", "utf8") > MAX_BODY_BYTES) return { ok: false, error: "payload_too_large" };
    return { ok: true, value: req.body };
  }
  let text = "";
  if (Buffer.isBuffer(req.body)) text = req.body.toString("utf8");
  else if (typeof req.body === "string") text = req.body;
  else {
    if (typeof req?.[Symbol.asyncIterator] !== "function") return { ok: false, error: "invalid_json" };
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.byteLength;
      if (total > MAX_BODY_BYTES) return { ok: false, error: "payload_too_large" };
      chunks.push(buffer);
    }
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return { ok: false, error: "payload_too_large" };
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body)
      ? { ok: true, value: body }
      : { ok: false, error: "invalid_json" };
  } catch {
    return { ok: false, error: "invalid_json" };
  }
}

function safeUser(user, role) {
  return {
    id: String(user.id),
    email: String(user.email),
    role
  };
}

function validInviteEmail(value) {
  const email = cleanString(value, 254).toLowerCase();
  if (!email || !EMAIL_PATTERN.test(email) || email.length > 254) return "";
  return email;
}

function safeAdminFetch(fetchImpl, url, options) {
  return fetchImpl(url, { ...options, redirect: "manual", signal: AbortSignal.timeout(12000) });
}

async function inviteStaff(email, config, fetchImpl) {
  const inviteUrl = new URL(`${config.url}/auth/v1/invite`);
  inviteUrl.searchParams.set("redirect_to", config.callbackUrl);
  let inviteResponse;
  try {
    inviteResponse = await safeAdminFetch(fetchImpl, inviteUrl.href, {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({ email })
    });
  } catch {
    return { ok: false, status: 503, error: "invite_service_unavailable" };
  }
  const invited = await readJsonResponse(inviteResponse);
  if (!inviteResponse.ok || !invited?.id) {
    if (inviteResponse.status === 429) return { ok: false, status: 429, error: "invite_rate_limited" };
    if (inviteResponse.status === 409 || inviteResponse.status === 422 || inviteResponse.status === 400) {
      return { ok: false, status: 409, error: "account_exists_or_invite_rejected" };
    }
    return { ok: false, status: inviteResponse.status >= 500 ? 503 : 502, error: "invite_failed" };
  }

  const appMetadata = invited.app_metadata && typeof invited.app_metadata === "object" && !Array.isArray(invited.app_metadata)
    ? invited.app_metadata
    : {};
  let roleResponse;
  try {
    roleResponse = await safeAdminFetch(fetchImpl, `${config.url}/auth/v1/admin/users/${encodeURIComponent(String(invited.id))}`, {
      method: "PUT",
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({ app_metadata: { ...appMetadata, motorboy_role: "staff" } })
    });
  } catch {
    roleResponse = null;
  }
  const updated = roleResponse ? await readJsonResponse(roleResponse) : null;
  if (!roleResponse?.ok || updated?.app_metadata?.motorboy_role !== "staff") {
    // Do not leave an invited identity without a server-authoritative role.
    try {
      await safeAdminFetch(fetchImpl, `${config.url}/auth/v1/admin/users/${encodeURIComponent(String(invited.id))}`, {
        method: "DELETE",
        headers: {
          apikey: config.serviceRoleKey,
          Authorization: `Bearer ${config.serviceRoleKey}`,
          Accept: "application/json"
        }
      });
    } catch { /* The caller still receives failure; no access is granted without role metadata. */ }
    return { ok: false, status: 502, error: "role_assignment_failed" };
  }
  return { ok: true, user: { id: String(updated.id || invited.id), email: String(updated.email || email), role: "staff" } };
}

function createAuthHandler({ envProvider = () => process.env, fetchImpl = (...args) => fetch(...args) } = {}) {
  return async function authHandler(req, res) {
    res.setHeader("Vary", "Authorization");
    const env = typeof envProvider === "function" ? envProvider() || {} : envProvider || {};
    const config = getSupabaseAuthConfig(env);
    const action = actionOf(req);
    const method = String(req.method || "GET").toUpperCase();

    if (action === "config") {
      if (method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      }
      if (!config.configured || !config.siteUrl) {
        return sendJson(res, 200, { ok: true, configured: false, inviteOnly: true });
      }
      return sendJson(res, 200, {
        ok: true,
        configured: true,
        inviteOnly: true,
        supabaseUrl: config.url,
        publishableKey: config.publicKey,
        callbackUrl: config.callbackUrl,
        siteUrl: config.siteUrl,
        inviteConfigured: config.adminConfigured
      });
    }

    if (action === "session") {
      if (method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      }
      if (!config.configured) return sendJson(res, 503, { ok: false, error: "auth_not_configured" });
      const token = bearerToken(req);
      if (!token) return sendJson(res, 401, { ok: false, error: "authentication_required" });
      const result = await verifySupabaseAccessToken(token, env, fetchImpl);
      if (!result.ok) return sendJson(res, result.status, { ok: false, error: result.reason });
      const role = resolveMotorBoyRole(result.user, env);
      if (!role) return sendJson(res, 403, { ok: false, error: "invite_required" });
      return sendJson(res, 200, { ok: true, user: safeUser(result.user, role) });
    }

    if (action === "invite") {
      if (method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      }
      if (!config.adminConfigured || !config.callbackUrl) return sendJson(res, 503, { ok: false, error: "invite_not_configured" });
      const token = bearerToken(req);
      if (!token) return sendJson(res, 401, { ok: false, error: "authentication_required" });
      const identity = await verifySupabaseAccessToken(token, env, fetchImpl);
      if (!identity.ok) return sendJson(res, identity.status, { ok: false, error: identity.reason });
      const actorRole = resolveMotorBoyRole(identity.user, env);
      if (actorRole !== "owner") return sendJson(res, 403, { ok: false, error: "owner_role_required" });
      const parsedBody = await readBody(req);
      if (!parsedBody.ok) return sendJson(res, parsedBody.error === "payload_too_large" ? 413 : 400, { ok: false, error: parsedBody.error });
      const email = validInviteEmail(parsedBody.value.email);
      if (!email) return sendJson(res, 400, { ok: false, error: "valid_email_required" });
      if (ownerEmails(env).has(email)) return sendJson(res, 400, { ok: false, error: "owner_email_cannot_be_invited_as_staff" });
      const result = await inviteStaff(email, config, fetchImpl);
      if (!result.ok) return sendJson(res, result.status, { ok: false, error: result.error });
      return sendJson(res, 201, { ok: true, user: result.user });
    }

    return sendJson(res, 404, { ok: false, error: "not_found" });
  };
}

const handler = createAuthHandler();
handler.createAuthHandler = createAuthHandler;
handler.validInviteEmail = validInviteEmail;
handler.inviteStaff = inviteStaff;
module.exports = handler;
