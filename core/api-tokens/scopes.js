"use strict";

const SCOPE_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: "ai.chat",
    group: "AI",
    label: "AI chat",
    method: "POST",
    path: "/api/v1/ai/chat",
    description: "Call the existing MotorBoy Mascot chat endpoint."
  }),
  Object.freeze({
    id: "ai.creative",
    group: "AI",
    label: "Creative generation",
    method: "POST",
    path: "/api/v1/ai/creative",
    description: "Generate poster copy and campaign text using the Studio Gemini key."
  }),
  Object.freeze({
    id: "study.knowledge.read",
    group: "Study",
    label: "Read Study knowledge",
    method: "GET",
    path: "/api/v1/study/knowledge",
    description: "Search the shared central Study knowledge library."
  }),
  Object.freeze({
    id: "study.status.read",
    group: "Study",
    label: "Read Study status",
    method: "GET",
    path: "/api/v1/study/status",
    description: "Read the current Study allowlist, capabilities, provider readiness, and durable-library status."
  }),
  Object.freeze({
    id: "study.sources.read",
    group: "Study",
    label: "Read Study sources",
    method: "GET",
    path: "/api/v1/study/sources",
    description: "List sources in the shared central Study library."
  }),
  Object.freeze({
    id: "study.sources.submit",
    group: "Study",
    label: "Submit a Study source",
    method: "POST",
    path: "/api/v1/study/sources",
    description: "Create or refresh a source entry; no source deletion endpoint exists."
  }),
  Object.freeze({
    id: "study.run",
    group: "Study",
    label: "Run Study on an allowlisted URL",
    method: "POST",
    path: "/api/v1/study/run",
    description: "Fetch an allowlisted page, use the configured model provider, and may save source/knowledge data to the shared Study library."
  })
]);

const SCOPE_BY_ID = new Map(SCOPE_DEFINITIONS.map((definition) => [definition.id, definition]));

function validateScopes(value, { allowEmpty = false } = {}) {
  if (!Array.isArray(value) || value.length > SCOPE_DEFINITIONS.length) {
    return { ok: false, error: "scopes_invalid" };
  }
  if (value.some((scope) => typeof scope !== "string" || !SCOPE_BY_ID.has(scope))) {
    return { ok: false, error: "scope_not_supported" };
  }
  if (new Set(value).size !== value.length) return { ok: false, error: "duplicate_scope" };
  if (!allowEmpty && value.length === 0) return { ok: false, error: "at_least_one_scope_required" };
  return { ok: true, scopes: [...value] };
}

function findScope(method, pathname) {
  const normalizedMethod = String(method || "GET").toUpperCase();
  const normalizedPath = String(pathname || "").replace(/\/+$/, "") || "/";
  return SCOPE_DEFINITIONS.find((definition) =>
    definition.method === normalizedMethod && definition.path === normalizedPath
  ) || null;
}

function findPathScopes(pathname) {
  const normalizedPath = String(pathname || "").replace(/\/+$/, "") || "/";
  return SCOPE_DEFINITIONS.filter((definition) => definition.path === normalizedPath);
}

module.exports = {
  SCOPE_DEFINITIONS,
  SCOPE_BY_ID,
  validateScopes,
  findScope,
  findPathScopes
};
