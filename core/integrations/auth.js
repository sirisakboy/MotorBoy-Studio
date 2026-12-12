"use strict";

const crypto = require("node:crypto");
const { verifyFirebaseOwnerToken } = require("./firebase-admin");

const API_KEY_PATTERN = /^mb_([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{43,128})$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const PROJECT_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const KNOWN_SCOPES = Object.freeze(new Set([
  "catalog:read",
  "study:read",
  "study:write",
  "shop:read",
  "shop:write",
  "customer:read",
  "customer:write",
  "inventory:read",
  "inventory:write",
  "workspace:read",
  "workspace:write",
  "creative:read",
  "creative:write",
  "eval:read",
  "eval:write",
  "eval:approve",
  "eval:archive",
  "files:read",
  "files:write",
  "files:delete"
]));

const OWNER_SCOPES = Object.freeze([...KNOWN_SCOPES]);

function sha256(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest();
}

function validSha256Hex(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

function secretMatches(candidate, expectedHash) {
  if (typeof candidate !== "string" || !validSha256Hex(expectedHash)) return false;
  const actual = sha256(candidate);
  const expected = Buffer.from(expectedHash, "hex");
  return crypto.timingSafeEqual(actual, expected);
}

function readApiKeysConfig(env = process.env) {
  const raw = typeof env.MOTORBOY_API_KEYS_JSON === "string"
    ? env.MOTORBOY_API_KEYS_JSON.trim()
    : "";
  if (!raw) return { ok: true, keys: new Map(), configured: false };
  if (Buffer.byteLength(raw, "utf8") > 65_536) return { ok: false, reason: "integration_api_keys_invalid" };

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "integration_api_keys_invalid" };
  }
  if (!Array.isArray(parsed) || parsed.length > 100) {
    return { ok: false, reason: "integration_api_keys_invalid" };
  }

  const keys = new Map();
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, reason: "integration_api_keys_invalid" };
    }
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const projectId = typeof entry.projectId === "string" ? entry.projectId.trim() : "";
    const secretHash = typeof entry.secretHash === "string" ? entry.secretHash.trim().toLowerCase() : "";
    const scopes = entry.scopes;
    const rateLimitPerMinute = entry.rateLimitPerMinute === undefined ? 60 : entry.rateLimitPerMinute;
    const allowedFields = new Set(["id", "projectId", "secretHash", "scopes", "rateLimitPerMinute"]);
    if (
      Object.keys(entry).some((key) => !allowedFields.has(key)) ||
      !ID_PATTERN.test(id) ||
      !PROJECT_PATTERN.test(projectId) ||
      !validSha256Hex(secretHash) ||
      !Array.isArray(scopes) || scopes.length > KNOWN_SCOPES.size ||
      scopes.some((scope) => typeof scope !== "string" || !KNOWN_SCOPES.has(scope)) ||
      new Set(scopes).size !== scopes.length ||
      !Number.isInteger(rateLimitPerMinute) || rateLimitPerMinute < 1 || rateLimitPerMinute > 600 ||
      keys.has(id)
    ) {
      return { ok: false, reason: "integration_api_keys_invalid" };
    }
    keys.set(id, Object.freeze({
      id,
      projectId,
      secretHash,
      scopes: Object.freeze([...scopes]),
      rateLimitPerMinute
    }));
  }
  return { ok: true, keys, configured: true };
}

function header(req, name) {
  if (!req || !req.headers) return "";
  if (typeof req.headers.get === "function") return String(req.headers.get(name) || "");
  const value = req.headers[name.toLowerCase()] ?? req.headers[name];
  return Array.isArray(value) ? String(value[0] || "") : String(value || "");
}

function validOwnerUid(value) {
  return typeof value === "string" && ID_PATTERN.test(value);
}

async function authenticateIntegrationRequest(req, {
  env = process.env,
  firebaseVerifier = verifyFirebaseOwnerToken
} = {}) {
  if (req?.integrationAuth && Array.isArray(req.integrationAuth.scopes)) {
    return { ok: true, auth: req.integrationAuth };
  }

  const authorization = header(req, "authorization").trim();
  const bearer = /^Bearer\s+([^\s]+)$/i.exec(authorization);
  if (!bearer) return { ok: false, status: 401, reason: "integration_auth_required" };
  const credential = bearer[1];

  const apiKeyMatch = API_KEY_PATTERN.exec(credential);
  if (apiKeyMatch) {
    const config = readApiKeysConfig(env);
    if (!config.ok) return { ok: false, status: 503, reason: config.reason };
    if (!config.configured) {
      return { ok: false, status: 503, reason: "integration_api_keys_not_configured" };
    }
    const [, id, secret] = apiKeyMatch;
    const entry = config.keys.get(id);
    if (!entry || !secretMatches(secret, entry.secretHash)) {
      return { ok: false, status: 401, reason: "integration_auth_invalid" };
    }
    return {
      ok: true,
      auth: Object.freeze({
        type: "api-key",
        keyId: entry.id,
        projectId: entry.projectId,
        principalId: `key:${entry.id}`,
        fingerprint: sha256(`${entry.id}.${entry.secretHash}`).toString("hex").slice(0, 24),
        ownerUid: null,
        scopes: entry.scopes,
        rateLimitPerMinute: entry.rateLimitPerMinute
      })
    };
  }

  if (credential.length > 8192 || credential.split(".").length !== 3) {
    return { ok: false, status: 401, reason: "integration_auth_invalid" };
  }
  const identity = await firebaseVerifier(credential, env);
  if (!identity?.ok) {
    return {
      ok: false,
      status: identity?.status || 401,
      reason: identity?.reason || "firebase_token_invalid"
    };
  }
  if (!validOwnerUid(identity.uid)) {
    return { ok: false, status: 403, reason: "firebase_uid_invalid" };
  }
  const uidHash = sha256(identity.uid).toString("hex").slice(0, 24);
  return {
    ok: true,
    auth: Object.freeze({
      type: "firebase-owner",
      keyId: null,
      projectId: "motorboy-owner",
      principalId: `firebase:${uidHash}`,
      fingerprint: uidHash,
      ownerUid: identity.uid,
      scopes: OWNER_SCOPES,
      rateLimitPerMinute: 60
    })
  };
}

function missingScopes(auth, requiredScopes) {
  const required = Array.isArray(requiredScopes) ? requiredScopes : [requiredScopes];
  return required.filter((scope) => !auth?.scopes?.includes(scope));
}

module.exports = {
  API_KEY_PATTERN,
  KNOWN_SCOPES,
  OWNER_SCOPES,
  readApiKeysConfig,
  authenticateIntegrationRequest,
  missingScopes,
  secretMatches,
  validOwnerUid,
  header,
  sha256
};
