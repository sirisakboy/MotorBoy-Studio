"use strict";

const DEFAULT_ALLOWLIST = require("../../study/allowlist.json");
const SENSITIVE_QUERY = /(?:^|[_-])(token|key|secret|password|auth|session|signature|sig|credential)(?:$|[_-])|(?:api[-_]?key|access[-_]?token|auth[-_]?token|credential|password|secret|signature|session)/i;

function cleanString(value, max = 0) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return max > 0 ? trimmed.slice(0, max) : trimmed;
}

function normalizeAllowlist(raw = DEFAULT_ALLOWLIST) {
  const sources = Array.isArray(raw?.sources) ? raw.sources : [];
  const mode = raw?.mode === "allowlist-only" ? "allowlist-only" : "open";
  return {
    schemaVersion: 1,
    mode,
    webSearch: true,
    crawling: false,
    linkFollowing: false,
    sources: sources.slice(0, 200).map((source) => {
      const origins = Array.isArray(source?.origins)
        ? [...new Set(source.origins.map((origin) => {
            try {
              const url = new URL(String(origin));
              return url.protocol === "https:" && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash
                ? url.origin
                : null;
            } catch {
              return null;
            }
          }).filter(Boolean))].slice(0, 20)
        : [];
      const pathPrefixes = Array.isArray(source?.pathPrefixes)
        ? [...new Set(source.pathPrefixes.map((prefix) => cleanString(prefix, 500)).filter((prefix) => prefix.startsWith("/")))].slice(0, 50)
        : ["/"];
      return {
        id: cleanString(source?.id, 80).replace(/[^a-z0-9._-]/gi, "-") || "source",
        name: cleanString(source?.name, 160) || "Allowed website",
        origins,
        pathPrefixes: pathPrefixes.length ? pathPrefixes : ["/"],
        enabled: source?.enabled !== false
      };
    }).filter((source) => source.origins.length > 0)
  };
}

function loadAllowlist(env = process.env) {
  const raw = typeof env.MOTORBOY_STUDY_ALLOWLIST_JSON === "string"
    ? env.MOTORBOY_STUDY_ALLOWLIST_JSON.trim()
    : "";
  if (!raw) return normalizeAllowlist(DEFAULT_ALLOWLIST);
  try {
    return normalizeAllowlist(JSON.parse(raw));
  } catch {
    return normalizeAllowlist({ sources: [] });
  }
}

function validateStudyUrl(rawUrl, allowlist = DEFAULT_ALLOWLIST) {
  const raw = cleanString(rawUrl, 2048);
  if (!raw) return { ok: false, error: "url_required" };
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "url_invalid" };
  }
  if (url.protocol !== "https:") return { ok: false, error: "https_required" };
  if (url.username || url.password) return { ok: false, error: "url_credentials_forbidden" };
  if ([...url.searchParams.keys()].some((key) => SENSITIVE_QUERY.test(key))) {
    return { ok: false, error: "url_query_credentials_forbidden" };
  }
  const hostname = url.hostname.toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname === "127.0.0.1" || hostname === "::1") {
    return { ok: false, error: "local_network_forbidden" };
  }
  url.hash = "";

  const normalized = normalizeAllowlist(allowlist);
  // In open mode, any valid HTTPS URL is allowed
  if (normalized.mode === "open") {
    return {
      ok: true,
      url: url.href,
      origin: url.origin,
      path: `${url.pathname}${url.search}`,
      source: { id: "open-web", name: url.hostname, origins: [url.origin], pathPrefixes: ["/"], enabled: true }
    };
  }

  for (const source of normalized.sources) {
    if (!source.enabled || !source.origins.includes(url.origin)) continue;
    if (!source.pathPrefixes.some((prefix) => url.pathname === prefix || url.pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`) || (prefix === "/" && url.pathname.startsWith("/")))) {
      continue;
    }
    return {
      ok: true,
      url: url.href,
      origin: url.origin,
      path: `${url.pathname}${url.search}`,
      source
    };
  }
  return { ok: false, error: "url_not_allowlisted" };
}

module.exports = {
  DEFAULT_ALLOWLIST,
  loadAllowlist,
  normalizeAllowlist,
  validateStudyUrl
};
