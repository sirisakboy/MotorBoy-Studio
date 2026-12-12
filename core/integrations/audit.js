"use strict";

const REDACTED_KEYS = /token|secret|password|authorization|cookie|api.?key|prompt|content|summary|notes|private.?key|signature/i;

function redact(value, depth = 0) {
  if (depth > 5) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, item] of Object.entries(value).slice(0, 100)) {
    if (REDACTED_KEYS.test(key)) {
      result[key] = "[redacted]";
    } else if (typeof item === "string" && item.length > 500) {
      result[key] = `${item.slice(0, 500)}…`;
    } else {
      result[key] = redact(item, depth + 1);
    }
  }
  return result;
}

function createAuditEvent({ requestId, auth, operation, action, resource, recordId, outcome, status, request, details }) {
  return {
    request_id: requestId,
    project_id: auth?.projectId || null,
    principal_id: String(auth?.principalId || "unknown").slice(0, 160),
    auth_type: auth?.type || "unknown",
    operation: String(operation || "unknown").slice(0, 120),
    action: String(action || "unknown").slice(0, 80),
    resource: String(resource || "-").slice(0, 180),
    record_id: recordId ? String(recordId).slice(0, 128) : null,
    outcome: outcome === "success" ? "success" : outcome === "conflict" ? "conflict" : "denied",
    status: Number.isInteger(status) ? status : 500,
    ip: request?.ip ? String(request.ip).slice(0, 64) : null,
    details: redact(details || {})
  };
}

module.exports = { redact, createAuditEvent };
