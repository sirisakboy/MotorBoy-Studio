"use strict";

const { createModelProvider } = require("../../core/agent/provider");
const { TOOL_DEFINITIONS, TOOL_POLICIES } = require("../../core/agent/tools");
const { authorizeAgentRequest, requestOidcToken, sendJson } = require("../../core/agent/http");

module.exports = function agentStatus(req, res) {
  const auth = authorizeAgentRequest(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.reason });
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "method_not_allowed" }, { Allow: "GET" });
    return;
  }
  const provider = createModelProvider({ oidcToken: requestOidcToken(req) });
  sendJson(res, 200, {
    ok: true,
    provider: provider.status,
    tools: TOOL_DEFINITIONS.map((tool) => ({
      name: tool.function.name,
      description: tool.function.description,
      execution: TOOL_POLICIES[tool.function.name]?.execution || "not-configured"
    })),
    execution: {
      mode: "synchronous-request",
      durableJobs: false,
      arbitraryShell: false,
      activeSandboxes: ["browser-local"],
      isolatedCodeRuntimes: ["quickjs-wasm"]
    }
  });
};
