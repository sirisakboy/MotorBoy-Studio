"use strict";

// Verified token context is attached in-process only; request headers and JSON
// cannot populate this WeakMap. Downstream routes use it to accept a scoped
// integration credential without weakening their existing master-token gate.
const verifiedTokens = new WeakMap();

function attachVerifiedToken(req, token) {
  if (!req || (typeof req !== "object" && typeof req !== "function")) return false;
  const scopes = Array.isArray(token?.scopes) ? [...token.scopes] : [];
  verifiedTokens.set(req, Object.freeze({
    id: String(token?.id || ""),
    label: String(token?.label || ""),
    scopes: Object.freeze(scopes)
  }));
  return true;
}

function getVerifiedToken(req) {
  return req && (typeof req === "object" || typeof req === "function")
    ? verifiedTokens.get(req) || null
    : null;
}

function hasVerifiedTokenScope(req, scope) {
  const token = getVerifiedToken(req);
  return Boolean(token && typeof scope === "string" && token.scopes.includes(scope));
}

module.exports = { attachVerifiedToken, getVerifiedToken, hasVerifiedTokenScope };
