"use strict";

const { isIP } = require("node:net");
const DEFAULT_ALLOWLIST = require("../../study/allowlist.json");
const SENSITIVE_QUERY = /(?:^|[_-])(token|key|secret|password|auth|session|signature|sig|credential)(?:$|[_-])|(?:api[-_]?key|access[-_]?token|auth[-_]?token|credential|password|secret|signature|session)/i;

function cleanString(value, max = 0) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return max > 0 ? trimmed.slice(0, max) : trimmed;
}

function isPublicHostname(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || isIP(host) !== 0) return false;
  if (
    host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
    host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home") ||
    host.endsWith(".intranet") || host.endsWith(".corp")
  ) return false;
  return host.split(".").every((label) => label && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function normalizeOrigin(value) {
  try {
    const url = new URL(String(value || ""));
    if (
      url.protocol !== "https:" || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash || !isPublicHostname(url.hostname)
    ) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function normalizePathPrefix(value) {
  const raw = cleanString(value, 500);
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\?#\u0000-\u001f\u007f]/.test(raw) || /%(?:2f|5c|2e)/i.test(raw)) return null;
  try {
    const url = new URL(raw, "https://allowlist.invalid");
    if (url.origin !== "https://allowlist.invalid" || url.search || url.hash) return null;
    const decoded = decodeURIComponent(url.pathname);
    if (decoded.split("/").some((segment) => segment === "." || segment === "..")) return null;
    return url.pathname;
  } catch {
    return null;
  }
}

function normalizeAllowlist(raw = DEFAULT_ALLOWLIST) {
  const sources = Array.isArray(raw?.sources) ? raw.sources : [];
  return {
    schemaVersion: 1,
    mode: "allowlist-only",
    webSearch: false,
    crawling: false,
    linkFollowing: false,
    sources: sources.slice(0, 200).map((source) => {
      const origins = Array.isArray(source?.origins)
        ? [...new Set(source.origins.map(normalizeOrigin).filter(Boolean))].slice(0, 20)
        : [];
      const pathPrefixes = Array.isArray(source?.pathPrefixes)
        ? [...new Set(source.pathPrefixes.map(normalizePathPrefix).filter(Boolean))].slice(0, 50)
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
  if (Buffer.byteLength(raw, "utf8") > 65_536) return normalizeAllowlist({ sources: [] });
  try {
    return normalizeAllowlist(JSON.parse(raw));
  } catch {
    return normalizeAllowlist({ sources: [] });
  }
}

function matchesPath(pathname, prefix) {
  let decodedPath;
  let decodedPrefix;
  try {
    decodedPath = decodeURIComponent(pathname);
    decodedPrefix = decodeURIComponent(prefix);
  } catch {
    return false;
  }
  if (decodedPath.includes("\\") || /%(?:2f|5c|2e)/i.test(pathname)) return false;
  if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) return false;
  return prefix === "/" || decodedPath === decodedPrefix || decodedPath.startsWith(decodedPrefix.endsWith("/") ? decodedPrefix : `${decodedPrefix}/`);
}

function validateStudyUrl(rawUrl, allowlist = DEFAULT_ALLOWLIST) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length > 2048) return { ok: false, error: "url_invalid" };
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
  if (!isPublicHostname(url.hostname)) return { ok: false, error: "local_network_forbidden" };
  if (/[\\\u0000-\u001f\u007f]/.test(url.pathname) || /%(?:2f|5c|2e)/i.test(url.pathname)) {
    return { ok: false, error: "url_path_invalid" };
  }
  try {
    const decodedPath = decodeURIComponent(url.pathname);
    if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
      return { ok: false, error: "url_path_invalid" };
    }
  } catch {
    return { ok: false, error: "url_path_invalid" };
  }
  url.hash = "";

  const normalized = normalizeAllowlist(allowlist);
  for (const source of normalized.sources) {
    if (!source.enabled || !source.origins.includes(url.origin)) continue;
    if (!source.pathPrefixes.some((prefix) => matchesPath(url.pathname, prefix))) continue;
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
  normalizeOrigin,
  normalizePathPrefix,
  validateStudyUrl
};
