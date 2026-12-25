"use strict";

const DEFAULT_SITE_URL = "https://motorboy-studio-console.vercel.app";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanString(value, max = 0) {
  if (typeof value !== "string") return "";
  const result = value.trim();
  return max > 0 ? result.slice(0, max) : result;
}

function normalizeBaseUrl(value, { allowLocalHttp = false } = {}) {
  try {
    const url = new URL(value);
    const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname.toLowerCase());
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return "";
    if (url.protocol !== "https:" && !(allowLocalHttp && localHost && url.protocol === "http:")) return "";
    return url.origin;
  } catch {
    return "";
  }
}

function getSupabaseAuthConfig(env = process.env) {
  const url = normalizeBaseUrl(cleanString(env.SUPABASE_URL, 500), { allowLocalHttp: true });
  const publicKey = cleanString(env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY, 8000);
  const serviceRoleKey = cleanString(env.SUPABASE_SERVICE_ROLE_KEY, 8000);
  const siteUrl = normalizeBaseUrl(cleanString(env.MOTORBOY_SITE_URL, 1000) || DEFAULT_SITE_URL, { allowLocalHttp: true });
  return {
    url,
    publicKey,
    serviceRoleKey,
    siteUrl,
    callbackUrl: siteUrl ? `${siteUrl}/auth/supabase/callback` : "",
    configured: Boolean(url && publicKey),
    adminConfigured: Boolean(url && publicKey && serviceRoleKey)
  };
}

function bearerToken(req) {
  const header = typeof req?.get === "function"
    ? String(req.get("authorization") || "")
    : String(req?.headers?.authorization || req?.headers?.Authorization || "");
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  if (!match || match[1].length > 8192 || /[\u0000-\u0020\u007f]/.test(match[1])) return "";
  return match[1];
}

function ownerEmails(env = process.env) {
  return new Set(String(env.MOTORBOY_OWNER_EMAILS || "")
    .split(/[\s,;]+/)
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 3 && email.length <= 254));
}

function resolveMotorBoyRole(user, env = process.env) {
  const email = cleanString(user?.email, 254).toLowerCase();
  if (!email) return null;
  if (ownerEmails(env).has(email)) return "owner";
  const trustedRole = user?.app_metadata?.motorboy_role;
  return trustedRole === "owner" || trustedRole === "staff" ? trustedRole : null;
}

async function readJsonResponse(response, maxBytes = 256 * 1024) {
  let text = "";
  try {
    text = await response.text();
  } catch {
    return null;
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function verifySupabaseAccessToken(token, env = process.env, fetchImpl = globalThis.fetch) {
  const config = getSupabaseAuthConfig(env);
  if (!config.configured || typeof fetchImpl !== "function") {
    return { ok: false, status: 503, reason: "auth_not_configured" };
  }
  if (typeof token !== "string" || !token || token.length > 8192 || /[\u0000-\u0020\u007f]/.test(token)) {
    return { ok: false, status: 401, reason: "invalid_access_token" };
  }

  let response;
  try {
    response = await fetchImpl(`${config.url}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: config.publicKey,
        Authorization: `Bearer ${token}`,
        Accept: "application/json"
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return { ok: false, status: 503, reason: "auth_service_unavailable" };
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, status: 503, reason: "auth_redirect_blocked" };
  }
  const user = await readJsonResponse(response);
  if (!response.ok) {
    const unavailable = response.status >= 500 || response.status === 429;
    return {
      ok: false,
      status: unavailable ? (response.status === 429 ? 429 : 503) : 401,
      reason: unavailable ? "auth_service_unavailable" : "invalid_access_token"
    };
  }
  if (!user || typeof user !== "object" || Array.isArray(user) || !UUID_PATTERN.test(String(user.id || "")) || !cleanString(user.email, 254)) {
    return { ok: false, status: 401, reason: "invalid_access_token" };
  }
  return { ok: true, user };
}

module.exports = {
  DEFAULT_SITE_URL,
  cleanString,
  normalizeBaseUrl,
  getSupabaseAuthConfig,
  bearerToken,
  ownerEmails,
  resolveMotorBoyRole,
  readJsonResponse,
  verifySupabaseAccessToken
};
