"use strict";

const { verifyFirebaseOwnerToken } = require("../integrations/firebase-admin");

const DROPBOX_API = "https://api.dropboxapi.com/2";
const DROPBOX_CONTENT_API = "https://content.dropboxapi.com/2";
const VAULT_ROOT = "/Repository Vault";
const INCOMING_PATH = `${VAULT_ROOT}/Incoming`;
const CHUNK_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;
const MAX_JSON_BYTES = 3 * 1024 * 1024;
const ARCHIVE_EXTENSIONS = Object.freeze([".zip", ".tar", ".tar.gz", ".tgz"]);

class DropboxRequestError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function getRequestUrl(req) {
  try {
    return new URL(req.originalUrl || req.url || "/", "http://localhost");
  } catch {
    return new URL("/", "http://localhost");
  }
}

function readAction(req) {
  const fromQuery = req.query && typeof req.query.action === "string" ? req.query.action : "";
  return String(fromQuery || getRequestUrl(req).searchParams.get("action") || "").trim().toLowerCase();
}

function getHeader(req, name) {
  if (typeof req.get === "function") return String(req.get(name) || "");
  const headers = req.headers || {};
  return String(headers[name.toLowerCase()] || headers[name] || "");
}

function bearerToken(req) {
  const header = getHeader(req, "authorization").trim();
  const separator = header.indexOf(" ");
  if (separator < 1 || header.slice(0, separator).toLowerCase() !== "bearer") return "";
  const token = header.slice(separator + 1).trim();
  if (!token || [...token].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)) return "";
  return token;
}

function safeJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (Buffer.isBuffer(req.body)) {
    if (req.body.byteLength > maxBytes) throw new DropboxRequestError("payload_too_large");
    const parsed = safeJson(req.body.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new DropboxRequestError("invalid_json");
    return parsed;
  }
  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body) > maxBytes) throw new DropboxRequestError("payload_too_large");
    const parsed = safeJson(req.body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new DropboxRequestError("invalid_json");
    return parsed;
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    if (totalBytes > maxBytes) throw new DropboxRequestError("payload_too_large");
    chunks.push(buffer);
  }
  const parsed = safeJson(Buffer.concat(chunks).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new DropboxRequestError("invalid_json");
  return parsed;
}

function getDropboxConfig(env) {
  const appKey = String(env.DROPBOX_APP_KEY || "").trim();
  const appSecret = String(env.DROPBOX_APP_SECRET || "").trim();
  const refreshToken = String(env.DROPBOX_REFRESH_TOKEN || "").trim();
  return {
    appKey,
    appSecret,
    refreshToken,
    configured: Boolean(appKey && appSecret && refreshToken)
  };
}

function normalizeVaultPath(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  let path = raw || VAULT_ROOT;
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path !== VAULT_ROOT && !path.startsWith(`${VAULT_ROOT}/`)) return null;
  if ([...path].some((character) => character === "\\" || character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  const segments = path.split("/").slice(1);
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  return path;
}

function validArchiveName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  const hasControlCharacter = [...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
  const hasAllowedExtension = ARCHIVE_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension));
  if (!name || name.length > 180 || name.includes("/") || name.includes("\\") || hasControlCharacter || !hasAllowedExtension || name === "." || name === "..") return "";
  return name;
}

function parseDropboxError(data) {
  const summary = String(data?.error_summary || "");
  if (summary.includes("path/not_found")) return "path_not_found";
  if (summary.includes("insufficient_space")) return "dropbox_insufficient_space";
  if (summary.includes("expired_access_token") || summary.includes("invalid_access_token")) return "dropbox_auth_failed";
  return "dropbox_api_error";
}

function toSafeDropboxArg(value) {
  return JSON.stringify(value).replace(/[^\x20-\x7e]/g, (character) => {
    const code = character.charCodeAt(0).toString(16).padStart(4, "0");
    return `\\u${code}`;
  });
}

function parseBase64Chunk(value) {
  const allowedCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  if (typeof value !== "string" || !value || value.length > Math.ceil(CHUNK_BYTES / 3) * 4 + 8 || value.length % 4 !== 0) {
    throw new DropboxRequestError("invalid_chunk");
  }
  if ([...value].some((character, index) => !allowedCharacters.includes(character) || (character === "=" && index < value.length - 2))) {
    throw new DropboxRequestError("invalid_chunk");
  }
  const decoded = Buffer.from(value, "base64");
  if (!decoded.byteLength || decoded.byteLength > CHUNK_BYTES || decoded.toString("base64") !== value) {
    throw new DropboxRequestError("invalid_chunk");
  }
  return decoded;
}

function parseUploadCursor(body) {
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const offset = Number(body.offset);
  const totalSize = Number(body.totalSize);
  const allowedSessionCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=_-";
  if (!sessionId || sessionId.length > 256 || [...sessionId].some((character) => !allowedSessionCharacters.includes(character))) {
    throw new DropboxRequestError("invalid_upload_session");
  }
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > MAX_UPLOAD_BYTES) throw new DropboxRequestError("invalid_upload_offset");
  if (!Number.isSafeInteger(totalSize) || totalSize < 1 || totalSize > MAX_UPLOAD_BYTES || offset > totalSize) {
    throw new DropboxRequestError("invalid_upload_size");
  }
  return { sessionId, offset, totalSize };
}

function normalizeEntry(entry) {
  const tag = String(entry?.[".tag"] || "");
  if (tag !== "folder" && tag !== "file") return null;
  return {
    kind: tag,
    id: String(entry.id || ""),
    name: String(entry.name || ""),
    path: String(entry.path_display || ""),
    size: tag === "file" && Number.isFinite(Number(entry.size)) ? Number(entry.size) : null,
    modifiedAt: tag === "file" ? String(entry.server_modified || entry.client_modified || "") : null
  };
}

function setNoStoreHeaders(res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Authorization");
}

function sendJson(res, status, payload) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(status).json(payload);
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(payload));
}

function createDropboxHandler({
  envProvider = () => process.env,
  fetchImpl = (...args) => fetch(...args),
  ownerTokenVerifier = verifyFirebaseOwnerToken
} = {}) {
  let cachedAccessToken = "";
  let accessTokenExpiresAt = 0;

  async function getAccessToken(config) {
    if (cachedAccessToken && accessTokenExpiresAt > Date.now() + 60_000) return cachedAccessToken;
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: config.refreshToken,
      client_id: config.appKey,
      client_secret: config.appSecret
    });
    let response;
    try {
      response = await fetchImpl("https://api.dropbox.com/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: form.toString(),
        signal: AbortSignal.timeout(8000)
      });
    } catch {
      throw new DropboxRequestError("dropbox_unreachable");
    }
    const data = safeJson(await response.text());
    if (!response.ok || !data?.access_token) {
      cachedAccessToken = "";
      accessTokenExpiresAt = 0;
      throw new DropboxRequestError("dropbox_auth_failed");
    }
    cachedAccessToken = String(data.access_token);
    accessTokenExpiresAt = Date.now() + Math.max(60, Number(data.expires_in) || 14_400) * 1000;
    return cachedAccessToken;
  }

  async function apiRequest(accessToken, endpoint, body) {
    let response;
    try {
      response = await fetchImpl(`${DROPBOX_API}/${endpoint}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000)
      });
    } catch {
      throw new DropboxRequestError("dropbox_unreachable");
    }
    const text = await response.text();
    const data = safeJson(text);
    if (!response.ok) throw new DropboxRequestError(parseDropboxError(data));
    return data || {};
  }

  async function contentRequest(accessToken, endpoint, args, content) {
    let response;
    try {
      response = await fetchImpl(`${DROPBOX_CONTENT_API}/${endpoint}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/octet-stream",
          "Dropbox-API-Arg": toSafeDropboxArg(args)
        },
        body: content,
        signal: AbortSignal.timeout(30_000)
      });
    } catch {
      throw new DropboxRequestError("dropbox_unreachable");
    }
    const text = await response.text();
    const data = safeJson(text);
    if (!response.ok) throw new DropboxRequestError(parseDropboxError(data));
    return data || {};
  }

  async function listFolder(accessToken, path) {
    let page = await apiRequest(accessToken, "files/list_folder", {
      path,
      recursive: false,
      include_deleted: false,
      include_non_downloadable_files: false,
      limit: 200
    });
    const entries = Array.isArray(page.entries) ? [...page.entries] : [];
    let pages = 1;
    while (page.has_more && page.cursor && pages < 5) {
      page = await apiRequest(accessToken, "files/list_folder/continue", { cursor: page.cursor });
      if (Array.isArray(page.entries)) entries.push(...page.entries);
      pages += 1;
    }
    return {
      entries: entries.map(normalizeEntry).filter(Boolean),
      hasMore: Boolean(page.has_more),
      cursor: page.has_more ? String(page.cursor || "") : null
    };
  }

  async function authorize(req, res, env) {
    const token = bearerToken(req);
    if (!token) {
      sendJson(res, 401, {
        ok: false,
        configured: true,
        error: "owner_auth_required",
        message: "กรุณาเข้าสู่ระบบด้วยบัญชีเจ้าของก่อนเปิด Dropbox Vault"
      });
      return false;
    }
    let result;
    try {
      result = await ownerTokenVerifier(token, env);
    } catch {
      result = { ok: false, status: 503, reason: "owner_auth_unavailable" };
    }
    if (!result?.ok) {
      const status = Number(result?.status) || 401;
      sendJson(res, status, {
        ok: false,
        configured: true,
        error: String(result?.reason || "owner_auth_failed"),
        message: status === 503
          ? "ระบบยืนยันบัญชีเจ้าของฝั่งเซิร์ฟเวอร์ยังไม่พร้อม"
          : "บัญชีนี้ไม่มีสิทธิ์เข้าถึง Dropbox Vault"
      });
      return false;
    }
    return true;
  }

  return async function dropboxHandler(req, res) {
    setNoStoreHeaders(res);
    const method = String(req.method || "GET").toUpperCase();
    const action = readAction(req);
    const env = typeof envProvider === "function" ? envProvider() || {} : envProvider || {};
    const config = getDropboxConfig(env);
    const allowedMethods = { status: "GET", list: "GET", "upload-start": "POST", "upload-append": "POST", "upload-finish": "POST" };
    if (!Object.hasOwn(allowedMethods, action)) return sendJson(res, 404, { ok: false, error: "not_found" });
    if (allowedMethods[action] !== method) {
      res.setHeader("Allow", allowedMethods[action]);
      return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
    }

    if (method === "GET" && action === "status" && !config.configured) {
      return sendJson(res, 200, {
        ok: true,
        configured: false,
        connected: false,
        storage: "Dropbox App Folder",
        vaultPath: VAULT_ROOT,
        incomingPath: INCOMING_PATH,
        message: "Dropbox server-side credentials are not configured. No repository is connected or synced."
      });
    }
    if (!config.configured) {
      return sendJson(res, 503, {
        ok: false,
        configured: false,
        error: "dropbox_not_configured",
        message: "Dropbox App Folder credentials are not configured on the server"
      });
    }
    if (!await authorize(req, res, env)) return;

    let accessToken;
    try {
      accessToken = await getAccessToken(config);
      if (method === "GET" && action === "status") {
        const account = await apiRequest(accessToken, "users/get_current_account", {});
        let vaultExists = false;
        try {
          await listFolder(accessToken, VAULT_ROOT);
          vaultExists = true;
        } catch (error) {
          if (!(error instanceof DropboxRequestError) || error.code !== "path_not_found") throw error;
        }
        return sendJson(res, 200, {
          ok: true,
          configured: true,
          connected: true,
          storage: "Dropbox App Folder",
          account: { displayName: String(account?.name?.display_name || "Dropbox account") },
          vaultPath: VAULT_ROOT,
          incomingPath: INCOMING_PATH,
          vaultExists,
          appFolderAccess: true,
          repositorySync: "not-configured"
        });
      }

      if (method === "GET" && action === "list") {
        const url = getRequestUrl(req);
        const rawPath = req.query && typeof req.query.path === "string"
          ? req.query.path
          : url.searchParams.get("path");
        const path = normalizeVaultPath(rawPath);
        if (!path) return sendJson(res, 400, { ok: false, error: "path_outside_vault" });
        const listing = await listFolder(accessToken, path);
        return sendJson(res, 200, { ok: true, path, ...listing });
      }

      if (method === "POST" && action === "upload-start") {
        const body = await readJsonBody(req);
        if (body.confirmed !== true) return sendJson(res, 400, { ok: false, error: "explicit_confirmation_required" });
        const filename = validArchiveName(body.filename);
        const size = Number(body.size);
        if (!filename) return sendJson(res, 400, { ok: false, error: "archive_filename_required" });
        if (!Number.isSafeInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
          return sendJson(res, 400, { ok: false, error: "invalid_upload_size", maxBytes: MAX_UPLOAD_BYTES });
        }
        const started = await contentRequest(accessToken, "files/upload_session/start", { close: false }, Buffer.alloc(0));
        if (typeof started.session_id !== "string" || !started.session_id) {
          throw new DropboxRequestError("dropbox_api_error");
        }
        return sendJson(res, 200, {
          ok: true,
          sessionId: started.session_id,
          filename,
          totalSize: size,
          chunkBytes: CHUNK_BYTES,
          destinationFolder: INCOMING_PATH
        });
      }

      if (method === "POST" && action === "upload-append") {
        const body = await readJsonBody(req);
        const cursor = parseUploadCursor(body);
        const chunk = parseBase64Chunk(body.data);
        if (cursor.offset + chunk.byteLength >= cursor.totalSize) {
          return sendJson(res, 400, { ok: false, error: "final_chunk_must_use_finish" });
        }
        await contentRequest(accessToken, "files/upload_session/append_v2", {
          cursor: { session_id: cursor.sessionId, offset: cursor.offset },
          close: false
        }, chunk);
        return sendJson(res, 200, { ok: true, nextOffset: cursor.offset + chunk.byteLength });
      }

      if (method === "POST" && action === "upload-finish") {
        const body = await readJsonBody(req);
        if (body.confirmed !== true) return sendJson(res, 400, { ok: false, error: "explicit_confirmation_required" });
        const cursor = parseUploadCursor(body);
        const filename = validArchiveName(body.filename);
        if (!filename) return sendJson(res, 400, { ok: false, error: "archive_filename_required" });
        const chunk = body.data ? parseBase64Chunk(body.data) : Buffer.alloc(0);
        if (cursor.offset + chunk.byteLength !== cursor.totalSize) {
          return sendJson(res, 400, { ok: false, error: "upload_size_mismatch" });
        }
        const uploaded = await contentRequest(accessToken, "files/upload_session/finish", {
          cursor: { session_id: cursor.sessionId, offset: cursor.offset },
          commit: {
            path: `${INCOMING_PATH}/${filename}`,
            mode: "add",
            autorename: true,
            mute: true
          }
        }, chunk);
        return sendJson(res, 200, {
          ok: true,
          file: normalizeEntry(uploaded),
          path: String(uploaded.path_display || `${INCOMING_PATH}/${filename}`),
          size: Number(uploaded.size) || cursor.totalSize,
          storedAt: new Date().toISOString(),
          storage: "Dropbox",
          destinationFolder: INCOMING_PATH,
          repositorySync: "not-configured"
        });
      }

      return sendJson(res, 404, { ok: false, error: "not_found" });
    } catch (error) {
      if (error instanceof DropboxRequestError) {
        if (error.code === "invalid_json" || error.code === "payload_too_large" || error.code === "invalid_chunk" || error.code.startsWith("invalid_upload") || error.code === "archive_filename_required") {
          const status = error.code === "payload_too_large" ? 413 : 400;
          return sendJson(res, status, { ok: false, error: error.code });
        }
        const status = error.code === "path_not_found" ? 404 : error.code === "dropbox_auth_failed" ? 502 : 502;
        return sendJson(res, status, {
          ok: false,
          configured: true,
          error: error.code,
          message: error.code === "dropbox_auth_failed"
            ? "Dropbox authorization failed. Reconnect the server-side Dropbox App Folder credentials."
            : error.code === "path_not_found"
              ? "The requested folder does not exist inside the Dropbox App Folder."
              : "Dropbox request failed; no sync was confirmed."
        });
      }
      return sendJson(res, 500, { ok: false, error: "internal_error", message: "Dropbox Vault request failed; no sync was confirmed." });
    }
  };
}

const handler = createDropboxHandler();
handler.createDropboxHandler = createDropboxHandler;
handler.normalizeVaultPath = normalizeVaultPath;
handler.getDropboxConfig = getDropboxConfig;
handler.constants = Object.freeze({ VAULT_ROOT, INCOMING_PATH, CHUNK_BYTES, MAX_UPLOAD_BYTES });

module.exports = handler;
