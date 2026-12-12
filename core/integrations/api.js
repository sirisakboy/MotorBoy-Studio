"use strict";

const crypto = require("node:crypto");
const { isIP } = require("node:net");
const atlas = require("../http/atlas");
const {
  authenticateIntegrationRequest,
  missingScopes,
  header,
  sha256
} = require("./auth");
const { applyIntegrationRateLimit } = require("./rate-limit");
const { applyCors } = require("./cors");
const { createAuditEvent } = require("./audit");
const { createIntegrationStore } = require("./store");
const {
  createIntegrationStorage,
  ALLOWED_CONTENT_TYPES,
  MAX_FILE_BYTES,
  safeFileName
} = require("./storage");
const openApi = require("../../docs/api-v1.openapi.json");

const API_PREFIX = "/api/v1";
const MAX_JSON_BODY_BYTES = 512 * 1024;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const RESOURCE_DEFINITIONS = Object.freeze({
  shopKnowledge: Object.freeze({ read: "shop:read", write: "shop:write" }),
  studyNotes: Object.freeze({ read: "study:read", write: "study:write" }),
  studySources: Object.freeze({ read: "study:read", write: "study:write" }),
  workbenchProgress: Object.freeze({ read: "workspace:read", write: "workspace:write" }),
  commerceItems: Object.freeze({ read: "inventory:read", write: "inventory:write" }),
  creativeAssets: Object.freeze({ read: "creative:read", write: "creative:write" }),
  agentEvals: Object.freeze({ read: "eval:read", create: "eval:write", approve: "eval:approve", archive: "eval:archive" })
});
const RESOURCE_NAMES = new Set(Object.keys(RESOURCE_DEFINITIONS));
const STUDY_SENSITIVE_QUERY_KEYS = /^(?:token|access_token|api_key|apikey|key|password|secret|signature|sig|auth|authorization)$/i;

function send(res, status, payload, { headers = {}, requestId } = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (requestId) res.setHeader("X-Request-Id", requestId);
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, String(value));
  res.end(JSON.stringify(payload));
}

function sendError(res, status, code, requestId, details) {
  return send(res, status, {
    ok: false,
    error: { code, ...(details ? { details } : {}) },
    ...(requestId ? { requestId } : {})
  }, { requestId });
}

function getRequestUrl(req) {
  try {
    return new URL(req.originalUrl || req.url || "/", "http://motorboy.local");
  } catch {
    return new URL("/", "http://motorboy.local");
  }
}

function getApiPath(url) {
  if (url.pathname === API_PREFIX && url.searchParams.has("path")) {
    const forwarded = url.searchParams.get("path") || "";
    return `/${forwarded.replace(/^\/+/, "")}`.replace(/\/+$/, "") || "/";
  }
  if (url.pathname === API_PREFIX) return "/";
  if (url.pathname.startsWith(`${API_PREFIX}/`)) {
    return url.pathname.slice(API_PREFIX.length).replace(/\/+$/, "") || "/";
  }
  return "/";
}

function decodeSegments(routePath) {
  if (routePath === "/") return [];
  const raw = routePath.split("/").filter(Boolean);
  const segments = [];
  for (const segment of raw) {
    let decoded;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (!decoded || decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\") || /[\u0000-\u001f\u007f]/.test(decoded)) {
      return null;
    }
    segments.push(decoded);
  }
  return segments;
}

function requestOrigin(req) {
  const host = header(req, "host").trim();
  const protocol = String(req.protocol || header(req, "x-forwarded-proto").split(",")[0] || "").trim().toLowerCase();
  if (!host || !["http", "https"].includes(protocol) || /[\s/@\\]/.test(host)) return "";
  try {
    const parsed = new URL(`${protocol}://${host}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

function applyApiCors(req, res, env) {
  const origin = header(req, "origin").trim();
  const serverOrigin = requestOrigin(req);
  if (origin && serverOrigin && origin === serverOrigin) {
    res.setHeader("Vary", "Origin");
    return { ok: true, sameOrigin: true, origin };
  }
  return applyCors(req, res, env);
}

function plainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

async function readJsonBody(req, { optional = false, maxBytes = MAX_JSON_BODY_BYTES } = {}) {
  if (req.body !== undefined) {
    if (req.body === null || req.body === "") return optional ? { ok: true, value: {} } : { ok: false, status: 400, reason: "request_body_required" };
    const parsedContentType = header(req, "content-type").split(";")[0].trim().toLowerCase();
    if (parsedContentType && parsedContentType !== "application/json") {
      return { ok: false, status: 415, reason: "application_json_required" };
    }
    let value = req.body;
    if (Buffer.isBuffer(value)) {
      if (value.byteLength > maxBytes) return { ok: false, status: 413, reason: "request_body_too_large" };
      try { value = JSON.parse(value.toString("utf8")); } catch { return { ok: false, status: 400, reason: "request_json_invalid" }; }
    } else if (typeof value === "string") {
      if (Buffer.byteLength(value, "utf8") > maxBytes) return { ok: false, status: 413, reason: "request_body_too_large" };
      try { value = JSON.parse(value); } catch { return { ok: false, status: 400, reason: "request_json_invalid" }; }
    }
    if (!plainObject(value)) return { ok: false, status: 400, reason: "request_json_object_required" };
    if (Buffer.byteLength(JSON.stringify(value), "utf8") > maxBytes) return { ok: false, status: 413, reason: "request_body_too_large" };
    return { ok: true, value };
  }

  const contentLength = Number(header(req, "content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413, reason: "request_body_too_large" };
  }
  const contentType = header(req, "content-type").split(";")[0].trim().toLowerCase();
  if (contentLength > 0 && contentType !== "application/json") {
    return { ok: false, status: 415, reason: "application_json_required" };
  }

  let raw = "";
  let size = 0;
  if (req && typeof req[Symbol.asyncIterator] === "function") {
    try {
      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.byteLength;
        if (size > maxBytes) return { ok: false, status: 413, reason: "request_body_too_large" };
        raw += buffer.toString("utf8");
      }
    } catch {
      return { ok: false, status: 400, reason: "request_body_unreadable" };
    }
  }
  if (!raw.trim()) return optional ? { ok: true, value: {} } : { ok: false, status: 400, reason: "request_body_required" };
  try {
    const value = JSON.parse(raw);
    if (!plainObject(value)) return { ok: false, status: 400, reason: "request_json_object_required" };
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400, reason: "request_json_invalid" };
  }
}

function queryInteger(url, key, { fallback, min = 0, max = 100_000 } = {}) {
  const values = url.searchParams.getAll(key);
  if (values.length > 1) return { ok: false };
  if (!values.length) return { ok: true, value: fallback };
  if (!/^\d+$/.test(values[0])) return { ok: false };
  const value = Number(values[0]);
  if (!Number.isSafeInteger(value) || value < min || value > max) return { ok: false };
  return { ok: true, value };
}

function auditEvent(ctx, { action, resource, recordId, outcome, status, details } = {}) {
  return createAuditEvent({
    requestId: ctx.requestId,
    auth: ctx.auth,
    operation: `${ctx.method} ${API_PREFIX}${ctx.path}`,
    action,
    resource,
    recordId,
    outcome,
    status,
    request: ctx.req,
    details
  });
}

function publicRecord(row) {
  if (!row) return null;
  const data = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data : {};
  return {
    id: row.record_id,
    ...data,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    revision: Number(row.revision) || 1
  };
}

function publicRpcRecord(record) {
  if (!record || typeof record !== "object") return null;
  return {
    id: record.id,
    ...(record.data && typeof record.data === "object" ? record.data : {}),
    createdAt: new Date(record.createdAt).toISOString(),
    updatedAt: new Date(record.updatedAt).toISOString(),
    revision: Number(record.revision) || 1
  };
}

function allowedKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

function text(value, { required = false, max = 0, min = 0, field } = {}) {
  if (value === undefined || value === null) {
    return required ? { ok: false, field } : { ok: true, omitted: true };
  }
  if (typeof value !== "string") return { ok: false, field };
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max) return { ok: false, field };
  if (required && !normalized) return { ok: false, field };
  return { ok: true, value: normalized };
}

function numberValue(value, { required = false, integer = false, min = 0, max = Number.MAX_SAFE_INTEGER, field } = {}) {
  if (value === undefined || value === null) return required ? { ok: false, field } : { ok: true, omitted: true };
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    return { ok: false, field };
  }
  return { ok: true, value };
}

function stringList(value, { maxItems = 20, maxLength = 200, field } = {}) {
  if (value === undefined) return { ok: true, omitted: true };
  if (!Array.isArray(value) || value.length > maxItems || value.some((item) => typeof item !== "string" || item.trim().length > maxLength)) {
    return { ok: false, field };
  }
  const items = value.map((item) => item.trim());
  if (items.some((item) => !item)) return { ok: false, field };
  return { ok: true, value: items };
}

function safeHttpsUrl(value) {
  const result = text(value, { required: true, min: 8, max: 500, field: "url" });
  if (!result.ok) return result;
  try {
    const url = new URL(result.value);
    const host = url.hostname.toLowerCase();
    const unbracketedHost = host.replace(/^\[|\]$/g, "");
    if (
      url.protocol !== "https:" || url.username || url.password || !host || isIP(unbracketedHost) !== 0 ||
      host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home") ||
      url.hash || [...url.searchParams.keys()].some((key) => STUDY_SENSITIVE_QUERY_KEYS.test(key))
    ) return { ok: false, field: "url" };
    return { ok: true, value: url.toString() };
  } catch {
    return { ok: false, field: "url" };
  }
}

function putResult(out, key, checked) {
  if (!checked.ok) return checked;
  if (!checked.omitted) out[key] = checked.value;
  return { ok: true };
}

function sanitizeRecord(resource, input, { create = false } = {}) {
  if (!plainObject(input)) return { ok: false, field: "record" };
  let allowed;
  let out = {};
  let checks = [];
  switch (resource) {
    case "shopKnowledge":
      allowed = new Set(["title", "recordType", "sku", "price", "stock", "tags", "content", "source"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      checks = [
        putResult(out, "title", text(input.title, { required: true, min: 1, max: 160, field: "title" })),
        putResult(out, "recordType", text(input.recordType, { required: true, min: 1, max: 20, field: "recordType" })),
        putResult(out, "sku", text(input.sku, { max: 64, field: "sku" })),
        putResult(out, "price", numberValue(input.price, { min: 0, max: 100_000_000, field: "price" })),
        putResult(out, "stock", numberValue(input.stock, { min: 0, max: 10_000_000, field: "stock" })),
        putResult(out, "tags", stringList(input.tags, { maxItems: 20, maxLength: 200, field: "tags" })),
        putResult(out, "content", text(input.content, { required: true, min: 1, max: 5000, field: "content" })),
        putResult(out, "source", text(input.source, { max: 200, field: "source" }))
      ];
      if (!["product", "service", "policy", "memory"].includes(out.recordType)) return { ok: false, field: "recordType" };
      break;
    case "studyNotes": {
      allowed = new Set(["url", "title", "topic", "summary", "keyPoints", "tags"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      const url = safeHttpsUrl(input.url);
      checks = [
        putResult(out, "url", url),
        putResult(out, "title", text(input.title, { required: true, min: 1, max: 200, field: "title" })),
        putResult(out, "topic", text(input.topic, { max: 80, field: "topic" })),
        putResult(out, "summary", text(input.summary, { required: true, min: 1, max: 3000, field: "summary" })),
        putResult(out, "keyPoints", stringList(input.keyPoints, { maxItems: 20, maxLength: 200, field: "keyPoints" })),
        putResult(out, "tags", stringList(input.tags, { maxItems: 20, maxLength: 200, field: "tags" }))
      ];
      break;
    }
    case "studySources": {
      allowed = new Set(["url", "title", "topic", "tags", "notes"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      checks = [
        putResult(out, "url", safeHttpsUrl(input.url)),
        putResult(out, "title", text(input.title, { max: 200, field: "title" })),
        putResult(out, "topic", text(input.topic, { max: 80, field: "topic" })),
        putResult(out, "tags", stringList(input.tags, { maxItems: 20, maxLength: 200, field: "tags" })),
        putResult(out, "notes", text(input.notes, { max: 3000, field: "notes" }))
      ];
      break;
    }
    case "workbenchProgress": {
      allowed = new Set(["completedSteps", "version"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      if (!Array.isArray(input.completedSteps) || input.completedSteps.length > 32 || input.completedSteps.some((step) => typeof step !== "string" || step.length > 120)) {
        return { ok: false, field: "completedSteps" };
      }
      const version = input.version === undefined ? 1 : input.version;
      if (!Number.isInteger(version) || version < 1 || version > 10) return { ok: false, field: "version" };
      out = { completedSteps: [...new Set(input.completedSteps.map((step) => step.trim()).filter(Boolean))], version };
      break;
    }
    case "commerceItems":
      allowed = new Set(["partName", "sku", "supplier", "costPrice", "sellPrice", "stockQty", "notes"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      checks = [
        putResult(out, "partName", text(input.partName, { required: true, min: 1, max: 160, field: "partName" })),
        putResult(out, "sku", text(input.sku, { max: 64, field: "sku" })),
        putResult(out, "supplier", text(input.supplier, { required: true, min: 1, max: 120, field: "supplier" })),
        putResult(out, "costPrice", numberValue(input.costPrice, { required: true, min: 0, max: 100_000_000, field: "costPrice" })),
        putResult(out, "sellPrice", numberValue(input.sellPrice, { required: true, min: 0, max: 100_000_000, field: "sellPrice" })),
        putResult(out, "stockQty", numberValue(input.stockQty, { integer: true, min: 0, max: 10_000_000, field: "stockQty" })),
        putResult(out, "notes", text(input.notes, { max: 400, field: "notes" }))
      ];
      break;
    case "creativeAssets":
      allowed = new Set(["headline", "subheadline", "aspectRatio", "theme", "prompt", "badgeText"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      checks = [
        putResult(out, "headline", text(input.headline, { required: true, min: 1, max: 140, field: "headline" })),
        putResult(out, "subheadline", text(input.subheadline, { max: 240, field: "subheadline" })),
        putResult(out, "aspectRatio", text(input.aspectRatio, { required: true, min: 1, max: 10, field: "aspectRatio" })),
        putResult(out, "theme", text(input.theme, { max: 60, field: "theme" })),
        putResult(out, "prompt", text(input.prompt, { required: true, min: 1, max: 1200, field: "prompt" })),
        putResult(out, "badgeText", text(input.badgeText, { max: 60, field: "badgeText" }))
      ];
      if (!["1:1", "4:5", "16:9"].includes(out.aspectRatio)) return { ok: false, field: "aspectRatio" };
      break;
    case "agentEvals":
      allowed = new Set(["skillName", "promptSample", "responseSample", "score", "passed", "rationale", "status"]);
      if (!allowedKeys(input, allowed)) return { ok: false, field: "record" };
      checks = [
        putResult(out, "skillName", text(input.skillName, { required: true, min: 1, max: 100, field: "skillName" })),
        putResult(out, "promptSample", text(input.promptSample, { required: true, min: 1, max: 1000, field: "promptSample" })),
        putResult(out, "responseSample", text(input.responseSample, { required: true, min: 1, max: 2000, field: "responseSample" })),
        putResult(out, "score", numberValue(input.score, { required: true, min: 0, max: 100, field: "score" })),
        putResult(out, "rationale", text(input.rationale, { max: 1000, field: "rationale" }))
      ];
      if (typeof input.passed !== "boolean") return { ok: false, field: "passed" };
      out.passed = input.passed;
      if (create) {
        if (input.status !== undefined && input.status !== "evaluated") return { ok: false, field: "status" };
        out.status = "evaluated";
      } else {
        if (!["approved", "archived"].includes(input.status)) return { ok: false, field: "status" };
        out.status = input.status;
      }
      break;
    default:
      return { ok: false, field: "resource" };
  }
  const failed = checks.find((check) => !check.ok);
  if (failed) return { ok: false, field: failed.field || "record" };
  return { ok: true, data: out };
}

function scopeForResource(resource, action, recordType) {
  const definition = RESOURCE_DEFINITIONS[resource];
  if (!definition) return [];
  if (resource === "agentEvals") {
    if (action === "read") return [definition.read];
    if (action === "create") return [definition.create];
    if (action === "delete") return [definition.archive];
    if (action === "update") return [recordType === "approved" ? definition.approve : definition.archive];
  }
  const base = action === "read" ? definition.read : definition.write;
  const scopes = [base];
  if (resource === "shopKnowledge" && recordType === "memory") {
    scopes.push(action === "read" ? "customer:read" : "customer:write");
  }
  return scopes;
}

function recordIsCustomerMemory(resource, data) {
  return resource === "shopKnowledge" && data?.recordType === "memory";
}

function formatFileRecord(row) {
  const record = publicRecord(row);
  if (!record) return null;
  return {
    id: record.id,
    name: record.name,
    contentType: record.contentType,
    sizeBytes: record.sizeBytes,
    status: record.state,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    revision: record.revision
  };
}

function formatRpcFileRecord(record) {
  return formatFileRecord({
    record_id: record?.id,
    data: record?.data,
    created_at: record?.createdAt,
    updated_at: record?.updatedAt,
    revision: record?.revision
  });
}

function isVerifiedStorageObject(row, metadata) {
  const data = row?.data;
  const custom = metadata?.metadata && typeof metadata.metadata === "object" ? metadata.metadata : {};
  return Boolean(
    data && metadata &&
    Number(metadata.size) === Number(data.sizeBytes) &&
    metadata.contentType === data.contentType &&
    custom["motorboy-project"] === data.projectHash &&
    custom["motorboy-file"] === row.record_id &&
    custom["motorboy-principal"] === data.principalHash &&
    custom["motorboy-version"] === "v1"
  );
}

function hasExpectedFileSignature(contentType, prefix) {
  if (!Buffer.isBuffer(prefix)) return false;
  if (contentType === "application/pdf") return prefix.subarray(0, 5).toString("ascii") === "%PDF-";
  if (contentType === "image/jpeg") return prefix.length >= 3 && prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff;
  if (contentType === "image/png") return prefix.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return prefix.length >= 12 && prefix.subarray(0, 4).toString("ascii") === "RIFF" && prefix.subarray(8, 12).toString("ascii") === "WEBP";
  if (contentType === "image/avif") return prefix.length >= 12 && prefix.subarray(4, 8).toString("ascii") === "ftyp" && ["avif", "avis"].includes(prefix.subarray(8, 12).toString("ascii"));
  return false;
}

function makeRateLimitHash(auth, env) {
  const hmacSecret = typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" ? env.SUPABASE_SERVICE_ROLE_KEY : "";
  return crypto.createHmac("sha256", hmacSecret)
    .update(`${auth.projectId}\0${auth.fingerprint}`)
    .digest("hex");
}

function createIntegrationApiHandler({
  env = process.env,
  store = createIntegrationStore({ env }),
  storage = createIntegrationStorage({ env }),
  authenticator = (req) => authenticateIntegrationRequest(req, { env }),
  logger = console
} = {}) {
  async function handler(req, res) {
    const requestId = crypto.randomUUID();
    const url = getRequestUrl(req);
    const path = getApiPath(url);
    const segments = decodeSegments(path);
    const method = String(req.method || "GET").toUpperCase();
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const cors = applyApiCors(req, res, env);
    if (!cors.ok) return sendError(res, cors.status, cors.reason, requestId);

    if (method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Content-Length", "0");
      res.end("");
      return;
    }
    if (!segments) return sendError(res, 400, "path_invalid", requestId);

    if ((path === "/" || path === "/health") && method === "GET") {
      return send(res, 200, {
        ok: true,
        service: "MotorBoy Studio Integration API",
        version: "v1",
        apiConfigured: Boolean(store.status?.configured),
        storageConfigured: Boolean(storage.status?.configured),
        documentation: `${API_PREFIX}/openapi.json`
      }, { requestId });
    }
    if (path === "/openapi.json" && method === "GET") {
      return send(res, 200, openApi, { requestId });
    }

    const resourceKnown = segments[0] === "resources" && (segments.length === 1 || RESOURCE_NAMES.has(segments[1]));
    const filesRoute = segments[0] === "files";
    const catalogRoute = segments[0] === "catalog" && segments.length === 1;
    if (!resourceKnown && !filesRoute && !catalogRoute) {
      return sendError(res, 404, "not_found", requestId);
    }

    const authResult = await authenticator(req);
    if (!authResult?.ok) {
      const failedAuth = applyIntegrationRateLimit(req, { fingerprint: "invalid", rateLimitPerMinute: 20 });
      if (!failedAuth.ok) {
        return sendError(res, 429, "rate_limited", requestId);
      }
      return sendError(res, authResult?.status || 401, authResult?.reason || "integration_auth_invalid", requestId);
    }
    const auth = authResult.auth;
    const ctx = { req, auth, requestId, method, path, url };
    if (!store.status?.configured) return sendError(res, 503, "integration_store_unavailable", requestId);
    const keyHash = makeRateLimitHash(auth, env);
    const rate = await store.consumeRateLimit(keyHash, auth.rateLimitPerMinute);
    if (!rate.ok) {
      logger.warn?.("[integration-api] rate-limit store unavailable", rate.reason || "unknown");
      return sendError(res, 503, "integration_store_unavailable", requestId);
    }
    const reset = Date.parse(rate.resetAt);
    const rateHeaders = {
      "RateLimit-Limit": rate.limit,
      "RateLimit-Remaining": rate.remaining,
      ...(Number.isFinite(reset) ? { "RateLimit-Reset": Math.ceil(reset / 1000) } : {})
    };
    Object.entries(rateHeaders).forEach(([name, value]) => res.setHeader(name, String(value)));
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter || 60));
      return sendError(res, 429, "rate_limited", requestId, undefined);
    }

    const finishAudit = async (status, payload, eventOptions) => {
      const event = auditEvent(ctx, { ...eventOptions, status });
      const result = await store.writeAudit(event);
      if (!result.ok) {
        logger.warn?.("[integration-api] audit persistence unavailable", result.reason || "unknown");
        return sendError(res, 503, "integration_audit_unavailable", requestId);
      }
      return send(res, status, payload, { requestId, headers: rateHeaders });
    };
    const scopeFailure = async (required, action, resource, recordId) => {
      const missing = missingScopes(auth, required);
      if (!missing.length) return false;
      await finishAudit(403, {
        ok: false,
        error: { code: "scope_required", details: { scopes: missing } },
        requestId
      }, { action, resource, recordId, outcome: "denied", details: { missingScopes: missing } });
      return true;
    };
    const badBody = async (result) => finishAudit(result.status, {
      ok: false,
      error: { code: result.reason, ...(result.field ? { details: { field: result.field } } : {}) },
      requestId
    }, { action: "request.reject", resource: segments[1] || segments[0], outcome: "denied" });

    if (catalogRoute) {
      if (method !== "GET") return finishAudit(405, { ok: false, error: { code: "method_not_allowed" }, requestId }, {
        action: "catalog.method_reject", resource: "catalog", outcome: "denied"
      });
      if (await scopeFailure(["catalog:read"], "catalog.read", "catalog")) return;
      const query = url.searchParams.get("q") || "";
      const category = (url.searchParams.get("category") || "").toLowerCase();
      const limit = queryInteger(url, "limit", { fallback: 20, min: 1, max: 100 });
      if (query.length > 200 || !limit.ok) {
        return finishAudit(400, { ok: false, error: { code: "query_invalid" }, requestId }, {
          action: "catalog.read", resource: "catalog", outcome: "denied"
        });
      }
      const result = atlas.searchAtlas(atlas.manifest, { query, category, limit: limit.value });
      return finishAudit(200, { ok: true, ...result }, {
        action: "catalog.read", resource: "catalog", outcome: "success", details: { queryLength: query.length, resultCount: result.results.length }
      });
    }

    if (segments[0] === "resources") {
      if (segments.length === 1) {
        if (method !== "GET") return finishAudit(405, { ok: false, error: { code: "method_not_allowed" }, requestId }, {
          action: "resource.index", resource: "resources", outcome: "denied"
        });
        const available = Object.entries(RESOURCE_DEFINITIONS).filter(([, definition]) => {
          const read = definition.read;
          const write = definition.write || definition.create;
          return auth.scopes.includes(read) || auth.scopes.includes(write) || auth.scopes.includes(definition.approve) || auth.scopes.includes(definition.archive);
        }).map(([name, definition]) => ({
          name,
          readScope: definition.read,
          writeScopes: [definition.write || definition.create, definition.approve, definition.archive].filter(Boolean).filter((scope) => auth.scopes.includes(scope))
        }));
        return finishAudit(200, { ok: true, resources: available }, {
          action: "resource.index", resource: "resources", outcome: "success", details: { count: available.length }
        });
      }
      const resource = segments[1];
      const definition = RESOURCE_DEFINITIONS[resource];
      if (!definition || segments.length > 3) return sendError(res, 404, "not_found", requestId);
      const recordId = segments[2] || "";
      if (segments.length === 3 && !ID_PATTERN.test(recordId)) return sendError(res, 400, "record_id_invalid", requestId);

      if (method === "GET" && !recordId) {
        if (await scopeFailure([definition.read], "resource.list", resource)) return;
        const allowedQueryKeys = new Set(["limit", "offset", ...(resource === "shopKnowledge" ? ["recordType"] : []), ...(resource === "agentEvals" ? ["status"] : [])]);
        if ([...url.searchParams.keys()].some((key) => !allowedQueryKeys.has(key))) {
          return finishAudit(400, { ok: false, error: { code: "query_invalid" }, requestId }, {
            action: "resource.list", resource, outcome: "denied"
          });
        }
        const limit = queryInteger(url, "limit", { fallback: 50, min: 1, max: 100 });
        const offset = queryInteger(url, "offset", { fallback: 0, min: 0, max: 100_000 });
        if (!limit.ok || !offset.ok) {
          return finishAudit(400, { ok: false, error: { code: "pagination_invalid" }, requestId }, {
            action: "resource.list", resource, outcome: "denied"
          });
        }
        const recordType = url.searchParams.get("recordType") || "";
        if (recordType && (resource !== "shopKnowledge" || !["product", "service", "policy", "memory"].includes(recordType))) {
          return finishAudit(400, { ok: false, error: { code: "record_type_invalid" }, requestId }, {
            action: "resource.list", resource, outcome: "denied"
          });
        }
        if (recordType === "memory" && await scopeFailure(["customer:read"], "resource.list", resource)) return;
        const status = url.searchParams.get("status") || "";
        if (status && (resource !== "agentEvals" || !["evaluated", "approved", "archived"].includes(status))) {
          return finishAudit(400, { ok: false, error: { code: "status_invalid" }, requestId }, {
            action: "resource.list", resource, outcome: "denied"
          });
        }
        const listed = await store.listResources(auth.projectId, resource, {
          limit: limit.value + 1,
          offset: offset.value,
          excludeRecordType: resource === "shopKnowledge" && !auth.scopes.includes("customer:read") && !recordType ? "memory" : undefined,
          recordType: recordType || undefined,
          status: status || undefined
        });
        if (!listed.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "resource.list", resource, outcome: "denied"
        });
        const hasMore = listed.rows.length > limit.value;
        const rows = listed.rows.slice(0, limit.value);
        return finishAudit(200, {
          ok: true,
          resource,
          records: rows.map(publicRecord),
          page: { limit: limit.value, offset: offset.value, hasMore, nextOffset: hasMore ? offset.value + rows.length : null }
        }, { action: "resource.list", resource, outcome: "success", details: { limit: limit.value, offset: offset.value, count: rows.length } });
      }

      if (method === "GET" && recordId) {
        if (await scopeFailure([definition.read], "resource.read", resource, recordId)) return;
        const fetched = await store.getResource(auth.projectId, resource, recordId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "resource.read", resource, recordId, outcome: "denied"
        });
        if (!fetched.row) return finishAudit(404, { ok: false, error: { code: "resource_not_found" }, requestId }, {
          action: "resource.read", resource, recordId, outcome: "denied"
        });
        const record = publicRecord(fetched.row);
        if (recordIsCustomerMemory(resource, record) && await scopeFailure(["customer:read"], "resource.read", resource, recordId)) return;
        return finishAudit(200, { ok: true, resource, record }, {
          action: "resource.read", resource, recordId, outcome: "success"
        });
      }

      if (method === "POST" && !recordId) {
        if (await scopeFailure([definition.write || definition.create], "resource.create", resource)) return;
        const parsed = await readJsonBody(req);
        if (!parsed.ok) return badBody(parsed);
        if (!allowedKeys(parsed.value, new Set(["id", "record"]))) return badBody({ status: 400, reason: "request_fields_invalid" });
        const id = parsed.value.id === undefined
          ? (resource === "workbenchProgress" ? "default" : crypto.randomUUID())
          : parsed.value.id;
        if (typeof id !== "string" || !ID_PATTERN.test(id)) return badBody({ status: 400, reason: "record_id_invalid" });
        const cleaned = sanitizeRecord(resource, parsed.value.record, { create: true });
        if (!cleaned.ok) return badBody({ status: 400, reason: "record_invalid", field: cleaned.field });
        if (recordIsCustomerMemory(resource, cleaned.data) && await scopeFailure(["customer:write"], "resource.create", resource, id)) return;
        const audit = auditEvent(ctx, { action: "resource.create", resource, recordId: id, outcome: "success", status: 201 });
        const written = await store.writeResource({
          projectId: auth.projectId,
          ownerUid: auth.ownerUid,
          resource,
          recordId: id,
          data: cleaned.data,
          mode: "create",
          audit
        });
        if (!written.ok) return sendError(res, 503, "integration_store_unavailable", requestId);
        if (written.result?.outcome === "conflict") return sendError(res, 409, "resource_already_exists", requestId);
        if (written.result?.outcome !== "success") return sendError(res, 503, "integration_store_unavailable", requestId);
        return send(res, 201, { ok: true, resource, record: publicRpcRecord(written.result.record) }, { requestId, headers: rateHeaders });
      }

      if (method === "PUT" && recordId) {
        const parsed = await readJsonBody(req);
        if (!parsed.ok) return badBody(parsed);
        if (!allowedKeys(parsed.value, new Set(["record"]))) return badBody({ status: 400, reason: "request_fields_invalid" });
        const cleaned = sanitizeRecord(resource, parsed.value.record, { create: false });
        if (!cleaned.ok) return badBody({ status: 400, reason: "record_invalid", field: cleaned.field });
        if (resource === "agentEvals") {
          if (await scopeFailure(scopeForResource(resource, "update", cleaned.data.status), "resource.update", resource, recordId)) return;
        } else if (await scopeFailure([definition.write], "resource.update", resource, recordId)) return;
        if (recordIsCustomerMemory(resource, cleaned.data) && await scopeFailure(["customer:write"], "resource.update", resource, recordId)) return;
        const fetched = await store.getResource(auth.projectId, resource, recordId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "resource.update", resource, recordId, outcome: "denied"
        });
        if (!fetched.row) return finishAudit(404, { ok: false, error: { code: "resource_not_found" }, requestId }, {
          action: "resource.update", resource, recordId, outcome: "denied"
        });
        const current = publicRecord(fetched.row);
        if (resource === "agentEvals") {
          const expectedStatus = cleaned.data.status;
          const allowedTransition = current.status !== "archived" &&
            ((expectedStatus === "approved" && current.status === "evaluated") ||
              (expectedStatus === "archived" && ["evaluated", "approved"].includes(current.status)));
          const immutableKeys = ["skillName", "promptSample", "responseSample", "score", "passed", "rationale"];
          const unchangedContent = immutableKeys.every((key) => (cleaned.data[key] ?? null) === (current[key] ?? null));
          if (!allowedTransition || !unchangedContent) {
            return finishAudit(409, { ok: false, error: { code: "eval_transition_invalid" }, requestId }, {
              action: "resource.update", resource, recordId, outcome: "denied"
            });
          }
        }
        if (recordIsCustomerMemory(resource, current) &&
          await scopeFailure(["customer:write"], "resource.update", resource, recordId)) return;

        const written = await store.writeResource({
          projectId: auth.projectId,
          ownerUid: auth.ownerUid,
          resource,
          recordId,
          data: cleaned.data,
          expectedRevision: Number(fetched.row.revision),
          mode: "update",
          audit: auditEvent(ctx, { action: "resource.update", resource, recordId, outcome: "success", status: 200 })
        });
        if (!written.ok) return sendError(res, 503, "integration_store_unavailable", requestId);
        if (written.result?.outcome === "conflict") return sendError(res, 409, "revision_conflict", requestId, { currentRevision: written.result.currentRevision });
        if (written.result?.outcome === "denied") return sendError(res, 404, "resource_not_found", requestId);
        if (written.result?.outcome !== "success") return sendError(res, 503, "integration_store_unavailable", requestId);
        return send(res, 200, { ok: true, resource, record: publicRpcRecord(written.result.record) }, { requestId, headers: rateHeaders });
      }

      if (method === "DELETE" && recordId) {
        if (resource === "agentEvals") {
          if (await scopeFailure(["eval:archive"], "resource.delete", resource, recordId)) return;
        } else if (await scopeFailure([definition.write], "resource.delete", resource, recordId)) return;
        const fetched = await store.getResource(auth.projectId, resource, recordId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "resource.delete", resource, recordId, outcome: "denied"
        });
        if (!fetched.row) return finishAudit(404, { ok: false, error: { code: "resource_not_found" }, requestId }, {
          action: "resource.delete", resource, recordId, outcome: "denied"
        });
        const current = publicRecord(fetched.row);
        if (resource === "agentEvals" && current.status === "archived") {
          return finishAudit(409, { ok: false, error: { code: "eval_archived" }, requestId }, {
            action: "resource.delete", resource, recordId, outcome: "denied"
          });
        }
        if (recordIsCustomerMemory(resource, current) && await scopeFailure(["customer:write"], "resource.delete", resource, recordId)) return;
        const written = await store.writeResource({
          projectId: auth.projectId,
          ownerUid: auth.ownerUid,
          resource,
          recordId,
          expectedRevision: Number(fetched.row.revision),
          mode: "delete",
          audit: auditEvent(ctx, { action: "resource.delete", resource, recordId, outcome: "success", status: 200 })
        });
        if (!written.ok) return sendError(res, 503, "integration_store_unavailable", requestId);
        if (written.result?.outcome === "conflict") return sendError(res, 409, "revision_conflict", requestId, { currentRevision: written.result.currentRevision });
        if (written.result?.outcome === "denied") return sendError(res, 404, "resource_not_found", requestId);
        if (written.result?.outcome !== "success") return sendError(res, 503, "integration_store_unavailable", requestId);
        return send(res, 200, { ok: true, resource, id: recordId, deleted: true }, { requestId, headers: rateHeaders });
      }

      const allow = resource === "agentEvals" ? "GET, POST, PUT, DELETE" : "GET, POST, PUT, DELETE";
      res.setHeader("Allow", allow);
      return finishAudit(405, { ok: false, error: { code: "method_not_allowed" }, requestId }, {
        action: "resource.method_reject", resource, recordId: recordId || null, outcome: "denied"
      });
    }

    if (filesRoute) {
      if (segments.length > 3) return sendError(res, 404, "not_found", requestId);
      const fileId = segments[1] || "";
      const action = segments[2] || "";
      if (fileId && !ID_PATTERN.test(fileId)) return sendError(res, 400, "file_id_invalid", requestId);
      const storageUnavailable = () => !storage.status?.configured;

      if (method === "GET" && !fileId) {
        if (await scopeFailure(["files:read"], "file.list", "files")) return;
        const allowed = new Set(["limit", "offset"]);
        if ([...url.searchParams.keys()].some((key) => !allowed.has(key))) {
          return finishAudit(400, { ok: false, error: { code: "query_invalid" }, requestId }, {
            action: "file.list", resource: "files", outcome: "denied"
          });
        }
        const limit = queryInteger(url, "limit", { fallback: 50, min: 1, max: 100 });
        const offset = queryInteger(url, "offset", { fallback: 0, min: 0, max: 100_000 });
        if (!limit.ok || !offset.ok) return finishAudit(400, { ok: false, error: { code: "pagination_invalid" }, requestId }, {
          action: "file.list", resource: "files", outcome: "denied"
        });
        const listed = await store.listResources(auth.projectId, "files", {
          limit: limit.value + 1,
          offset: offset.value,
          state: "uploaded"
        });
        if (!listed.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "file.list", resource: "files", outcome: "denied"
        });
        const hasMore = listed.rows.length > limit.value;
        const rows = listed.rows.slice(0, limit.value);
        return finishAudit(200, {
          ok: true,
          files: rows.map(formatFileRecord),
          page: { limit: limit.value, offset: offset.value, hasMore, nextOffset: hasMore ? offset.value + rows.length : null }
        }, { action: "file.list", resource: "files", outcome: "success", details: { limit: limit.value, offset: offset.value, count: rows.length } });
      }

      if (method === "POST" && !fileId) {
        if (await scopeFailure(["files:write"], "file.upload.issue", "files")) return;
        if (storageUnavailable()) return finishAudit(503, { ok: false, error: { code: "integration_storage_unavailable" }, requestId }, {
          action: "file.upload.issue", resource: "files", outcome: "denied"
        });
        const parsed = await readJsonBody(req);
        if (!parsed.ok) return badBody(parsed);
        if (!allowedKeys(parsed.value, new Set(["name", "contentType", "sizeBytes"]))) return badBody({ status: 400, reason: "request_fields_invalid" });
        const name = safeFileName(parsed.value.name);
        const contentType = typeof parsed.value.contentType === "string" ? parsed.value.contentType.trim().toLowerCase() : "";
        const sizeBytes = parsed.value.sizeBytes;
        if (!name || !ALLOWED_CONTENT_TYPES.has(contentType) || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
          return badBody({ status: 400, reason: "file_metadata_invalid" });
        }
        const id = crypto.randomUUID();
        const projectHash = sha256(auth.projectId).toString("hex").slice(0, 32);
        const objectPath = `integration-v1/${projectHash}/${id}`;
        const policy = await storage.createUploadPolicy({
          objectPath,
          contentType,
          sizeBytes,
          projectId: auth.projectId,
          fileId: id,
          principalFingerprint: auth.fingerprint
        });
        if (!policy.ok) return finishAudit(503, { ok: false, error: { code: "integration_storage_unavailable" }, requestId }, {
          action: "file.upload.issue", resource: "files", recordId: id, outcome: "denied"
        });
        const data = {
          state: "pending",
          name,
          contentType,
          sizeBytes,
          objectPath,
          projectHash: policy.verification.projectHash,
          principalHash: policy.verification.principalHash,
          uploadExpiresAt: policy.upload.expiresAt
        };
        const written = await store.writeResource({
          projectId: auth.projectId,
          ownerUid: auth.ownerUid,
          resource: "files",
          recordId: id,
          data,
          mode: "create",
          audit: auditEvent(ctx, { action: "file.upload.issue", resource: "files", recordId: id, outcome: "success", status: 201, details: { sizeBytes, contentType } })
        });
        if (!written.ok || written.result?.outcome !== "success") return sendError(res, 503, "integration_store_unavailable", requestId);
        return send(res, 201, {
          ok: true,
          file: formatFileRecord({
            record_id: id,
            data,
            created_at: written.result.record.createdAt,
            updated_at: written.result.record.updatedAt,
            revision: written.result.record.revision
          }),
          upload: policy.upload
        }, { requestId, headers: rateHeaders });
      }

      if (fileId && method === "GET" && !action) {
        if (await scopeFailure(["files:read"], "file.read", "files", fileId)) return;
        const fetched = await store.getResource(auth.projectId, "files", fileId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "file.read", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (!fetched.row) return finishAudit(404, { ok: false, error: { code: "file_not_found" }, requestId }, {
          action: "file.read", resource: "files", recordId: fileId, outcome: "denied"
        });
        return finishAudit(200, { ok: true, file: formatFileRecord(fetched.row) }, {
          action: "file.read", resource: "files", recordId: fileId, outcome: "success"
        });
      }

      if (fileId && method === "POST" && action === "complete") {
        if (await scopeFailure(["files:write"], "file.upload.complete", "files", fileId)) return;
        const parsed = await readJsonBody(req, { optional: true, maxBytes: 1024 });
        if (!parsed.ok) return badBody(parsed);
        if (Object.keys(parsed.value).length) return badBody({ status: 400, reason: "request_fields_invalid" });
        const fetched = await store.getResource(auth.projectId, "files", fileId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (!fetched.row) return finishAudit(404, { ok: false, error: { code: "file_not_found" }, requestId }, {
          action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (fetched.row.data.state === "uploaded") return finishAudit(200, { ok: true, file: formatFileRecord(fetched.row) }, {
          action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "success", details: { idempotent: true }
        });
        if (fetched.row.data.state !== "pending") return finishAudit(409, { ok: false, error: { code: "file_state_invalid" }, requestId }, {
          action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (Date.parse(fetched.row.data.uploadExpiresAt) < Date.now()) return finishAudit(410, { ok: false, error: { code: "upload_expired" }, requestId }, {
          action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "denied"
        });
        const checked = await storage.getObjectMetadata(fetched.row.data.objectPath);
        if (!checked.ok || !isVerifiedStorageObject(fetched.row, checked.metadata)) {
          return finishAudit(409, { ok: false, error: { code: "uploaded_object_not_verified" }, requestId }, {
            action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "denied"
          });
        }
        const prefix = await storage.readObjectPrefix(fetched.row.data.objectPath, 16);
        if (!prefix.ok || !hasExpectedFileSignature(fetched.row.data.contentType, prefix.prefix)) {
          return finishAudit(409, { ok: false, error: { code: "uploaded_file_type_mismatch" }, requestId }, {
            action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "denied"
          });
        }
        const nextData = {
          ...fetched.row.data,
          state: "uploaded",
          gcsGeneration: String(checked.metadata.generation || "").slice(0, 64),
          uploadedAt: new Date().toISOString()
        };
        const written = await store.writeResource({
          projectId: auth.projectId,
          ownerUid: auth.ownerUid,
          resource: "files",
          recordId: fileId,
          data: nextData,
          expectedRevision: Number(fetched.row.revision),
          mode: "update",
          audit: auditEvent(ctx, { action: "file.upload.complete", resource: "files", recordId: fileId, outcome: "success", status: 200, details: { sizeBytes: nextData.sizeBytes } })
        });
        if (!written.ok) return sendError(res, 503, "integration_store_unavailable", requestId);
        if (written.result?.outcome === "conflict") return sendError(res, 409, "revision_conflict", requestId);
        if (written.result?.outcome !== "success") return sendError(res, 503, "integration_store_unavailable", requestId);
        return send(res, 200, { ok: true, file: formatRpcFileRecord(written.result.record) }, { requestId, headers: rateHeaders });
      }

      if (fileId && method === "GET" && action === "download") {
        if (await scopeFailure(["files:read"], "file.download.url", "files", fileId)) return;
        const fetched = await store.getResource(auth.projectId, "files", fileId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "file.download.url", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (!fetched.row || fetched.row.data.state !== "uploaded") return finishAudit(404, { ok: false, error: { code: "file_not_found" }, requestId }, {
          action: "file.download.url", resource: "files", recordId: fileId, outcome: "denied"
        });
        const checked = await storage.getObjectMetadata(fetched.row.data.objectPath);
        if (!checked.ok || !isVerifiedStorageObject(fetched.row, checked.metadata) ||
          (fetched.row.data.gcsGeneration && String(checked.metadata.generation || "") !== fetched.row.data.gcsGeneration)) {
          return finishAudit(409, { ok: false, error: { code: "stored_object_not_verified" }, requestId }, {
            action: "file.download.url", resource: "files", recordId: fileId, outcome: "denied"
          });
        }
        const signed = await storage.signDownload(
          fetched.row.data.objectPath,
          fetched.row.data.contentType,
          fetched.row.data.gcsGeneration
        );
        if (!signed.ok) return finishAudit(503, { ok: false, error: { code: "integration_storage_unavailable" }, requestId }, {
          action: "file.download.url", resource: "files", recordId: fileId, outcome: "denied"
        });
        return finishAudit(200, { ok: true, file: formatFileRecord(fetched.row), download: { url: signed.url, expiresAt: signed.expiresAt } }, {
          action: "file.download.url", resource: "files", recordId: fileId, outcome: "success"
        });
      }

      if (fileId && method === "DELETE" && !action) {
        if (await scopeFailure(["files:delete"], "file.delete", "files", fileId)) return;
        const fetched = await store.getResource(auth.projectId, "files", fileId);
        if (!fetched.ok) return finishAudit(503, { ok: false, error: { code: "integration_store_unavailable" }, requestId }, {
          action: "file.delete", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (!fetched.row) return finishAudit(404, { ok: false, error: { code: "file_not_found" }, requestId }, {
          action: "file.delete", resource: "files", recordId: fileId, outcome: "denied"
        });
        if (fetched.row.data.objectPath) {
          if (!storage.status?.configured) return finishAudit(503, { ok: false, error: { code: "integration_storage_unavailable" }, requestId }, {
            action: "file.delete", resource: "files", recordId: fileId, outcome: "denied"
          });
          const removed = await storage.deleteObject(fetched.row.data.objectPath);
          if (!removed.ok) return finishAudit(503, { ok: false, error: { code: "integration_storage_unavailable" }, requestId }, {
            action: "file.delete", resource: "files", recordId: fileId, outcome: "denied"
          });
        }
        const written = await store.writeResource({
          projectId: auth.projectId,
          ownerUid: auth.ownerUid,
          resource: "files",
          recordId: fileId,
          expectedRevision: Number(fetched.row.revision),
          mode: "delete",
          audit: auditEvent(ctx, { action: "file.delete", resource: "files", recordId: fileId, outcome: "success", status: 200 })
        });
        if (!written.ok) return sendError(res, 503, "integration_store_unavailable", requestId);
        if (written.result?.outcome === "conflict") return sendError(res, 409, "revision_conflict", requestId);
        if (written.result?.outcome !== "success") return sendError(res, 503, "integration_store_unavailable", requestId);
        return send(res, 200, { ok: true, id: fileId, deleted: true }, { requestId, headers: rateHeaders });
      }

      res.setHeader("Allow", "GET, POST, DELETE");
      return finishAudit(405, { ok: false, error: { code: "method_not_allowed" }, requestId }, {
        action: "file.method_reject", resource: "files", recordId: fileId || null, outcome: "denied"
      });
    }
    return sendError(res, 404, "not_found", requestId);
  }

  return async function integrationApi(req, res) {
    try {
      await handler(req, res);
    } catch (error) {
      logger.error?.("[integration-api] request failed", error?.message || "unknown");
      if (!res.headersSent) sendError(res, 500, "internal_server_error", res.getHeader?.("X-Request-Id"));
    }
  };
}

const defaultHandler = createIntegrationApiHandler();
module.exports = defaultHandler;
module.exports.createIntegrationApiHandler = createIntegrationApiHandler;
module.exports.sanitizeRecord = sanitizeRecord;
module.exports.safeHttpsUrl = safeHttpsUrl;
module.exports.publicRecord = publicRecord;
module.exports.getApiPath = getApiPath;
module.exports.scopeForResource = scopeForResource;
module.exports.isVerifiedStorageObject = isVerifiedStorageObject;
module.exports.RESOURCE_DEFINITIONS = RESOURCE_DEFINITIONS;
module.exports.MAX_JSON_BODY_BYTES = MAX_JSON_BODY_BYTES;
