/* MotorBoy Studio API v1 browser/server client. Tokens are memory-only. */
(function attachMotorBoyApi(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MotorBoyApi = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createMotorBoyApiModule() {
  "use strict";

  const RESOURCE_NAMES = new Set([
    "shopKnowledge",
    "studyNotes",
    "studySources",
    "workbenchProgress",
    "commerceItems",
    "creativeAssets",
    "agentEvals"
  ]);

  class MotorBoyApiError extends Error {
    constructor(message, { status = 0, code = "request_failed", details = null, requestId = null } = {}) {
      super(message);
      this.name = "MotorBoyApiError";
      this.status = status;
      this.code = code;
      this.details = details;
      this.requestId = requestId;
    }
  }

  function normalizeBaseUrl(value) {
    const candidate = String(value || "").trim();
    if (!candidate) {
      const origin = typeof location !== "undefined" ? location.origin : "";
      if (!origin) throw new TypeError("baseUrl is required outside a browser");
      return `${origin}/api/v1`;
    }
    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new TypeError("baseUrl must be a valid API origin or /api/v1 URL");
    }
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
    if (
      (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) ||
      parsed.username || parsed.password || parsed.search || parsed.hash
    ) throw new TypeError("baseUrl must use HTTPS and must not include credentials, query, or fragment");
    const path = parsed.pathname.replace(/\/+$/, "");
    if (path && path !== "/api/v1") throw new TypeError("baseUrl path must be /api/v1 or empty");
    return `${parsed.origin}/api/v1`;
  }

  function resourceName(resource) {
    if (!RESOURCE_NAMES.has(resource)) throw new TypeError("Unsupported API resource");
    return resource;
  }

  function encodeId(id) {
    const value = String(id || "");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new TypeError("Invalid resource ID");
    return encodeURIComponent(value);
  }

  class MotorBoyApiClient {
    constructor({ baseUrl = "", getAccessToken, fetchImpl = globalThis.fetch } = {}) {
      if (typeof getAccessToken !== "function") throw new TypeError("getAccessToken function is required");
      if (typeof fetchImpl !== "function") throw new TypeError("fetch is not available");
      this.baseUrl = normalizeBaseUrl(baseUrl);
      this.getAccessToken = getAccessToken;
      this.fetchImpl = fetchImpl;
    }

    static fromFirebaseCloud({ cloud = globalThis.MotorBoyCloud, baseUrl = "" } = {}) {
      if (!cloud || typeof cloud.getState !== "function" || typeof cloud.getIdToken !== "function") {
        throw new TypeError("A signed-in MotorBoy Firebase Cloud module is required");
      }
      return new MotorBoyApiClient({
        baseUrl,
        getAccessToken: async () => {
          const state = cloud.getState();
          if (!state?.user?.isOwner) throw new MotorBoyApiError("Owner Google sign-in is required", { status: 403, code: "integration_owner_only" });
          return cloud.getIdToken();
        }
      });
    }

    async request(path, { method = "GET", body, signal } = {}) {
      const token = await this.getAccessToken();
      if (typeof token !== "string" || !token.trim()) throw new MotorBoyApiError("No access token is available", { status: 401, code: "integration_auth_required" });
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        ...(signal ? { signal } : {})
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.ok === false) {
        const error = payload?.error;
        throw new MotorBoyApiError(
          typeof error === "string" ? error : error?.code || `HTTP ${response.status}`,
          {
            status: response.status,
            code: error?.code || "request_failed",
            details: error?.details || null,
            requestId: payload?.requestId || response.headers?.get?.("X-Request-Id") || null
          }
        );
      }
      return payload;
    }

    health(options) {
      return this.request("/health", options);
    }

    listResources(options) {
      return this.request("/resources", options);
    }

    searchCatalog({ q = "", category = "", limit = 20, ...options } = {}) {
      const query = new URLSearchParams();
      if (q) query.set("q", q);
      if (category) query.set("category", category);
      if (limit !== undefined) query.set("limit", String(limit));
      return this.request(`/catalog?${query}`, options);
    }

    list(resource, { limit = 50, offset = 0, recordType, status, ...options } = {}) {
      const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (recordType) query.set("recordType", recordType);
      if (status) query.set("status", status);
      return this.request(`/resources/${encodeURIComponent(resourceName(resource))}?${query}`, options);
    }

    get(resource, id, options) {
      return this.request(`/resources/${encodeURIComponent(resourceName(resource))}/${encodeId(id)}`, options);
    }

    create(resource, record, { id, signal } = {}) {
      return this.request(`/resources/${encodeURIComponent(resourceName(resource))}`, {
        method: "POST",
        body: { ...(id === undefined ? {} : { id }), record },
        signal
      });
    }

    replace(resource, id, record, { signal } = {}) {
      return this.request(`/resources/${encodeURIComponent(resourceName(resource))}/${encodeId(id)}`, {
        method: "PUT",
        body: { record },
        signal
      });
    }

    remove(resource, id, { signal } = {}) {
      return this.request(`/resources/${encodeURIComponent(resourceName(resource))}/${encodeId(id)}`, {
        method: "DELETE",
        signal
      });
    }

    listFiles(options = {}) {
      const query = new URLSearchParams({
        limit: String(options.limit ?? 50),
        offset: String(options.offset ?? 0)
      });
      return this.request(`/files?${query}`, options);
    }

    getFile(id, options) {
      return this.request(`/files/${encodeId(id)}`, options);
    }

    async uploadFile(file, { name = file?.name || "upload", signal } = {}) {
      if (!file || !Number.isInteger(file.size) || file.size < 1) throw new TypeError("A non-empty File or Blob is required");
      const contentType = String(file.type || "").toLowerCase();
      const issued = await this.request("/files", {
        method: "POST",
        body: { name, contentType, sizeBytes: file.size },
        signal
      });
      const form = new FormData();
      Object.entries(issued.upload.fields).forEach(([key, value]) => form.append(key, value));
      form.append("file", file, name);
      const uploaded = await this.fetchImpl(issued.upload.url, {
        method: "POST",
        body: form,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        ...(signal ? { signal } : {})
      });
      if (!uploaded.ok) throw new MotorBoyApiError("Private file upload failed", { status: uploaded.status, code: "file_upload_failed" });
      const complete = await this.request(`/files/${encodeId(issued.file.id)}/complete`, {
        method: "POST",
        body: {},
        signal
      });
      return complete.file;
    }

    async getFileDownload(id, options) {
      const result = await this.request(`/files/${encodeId(id)}/download`, options);
      return result.download;
    }

    async downloadFile(id, { signal } = {}) {
      const result = await this.request(`/files/${encodeId(id)}/download`, { signal });
      const response = await this.fetchImpl(result.download.url, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        ...(signal ? { signal } : {})
      });
      if (!response.ok) throw new MotorBoyApiError("Private file download failed", { status: response.status, code: "file_download_failed" });
      return { file: result.file, blob: await response.blob() };
    }

    deleteFile(id, { signal } = {}) {
      return this.request(`/files/${encodeId(id)}`, { method: "DELETE", signal });
    }
  }

  return { MotorBoyApiClient, MotorBoyApiError, normalizeBaseUrl };
});
