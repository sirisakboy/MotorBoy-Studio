"use strict";

const { prepareRequest, authenticate } = require("../../lib/api/security");
const { TOOL_DEFINITIONS } = require("../../lib/api/tools");

module.exports = function tools(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!authenticate(req, res)) return;
  return res.status(200).json({
    tools: TOOL_DEFINITIONS.map((tool) => ({
      type: "function",
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      strict: true
    })),
    policies: TOOL_DEFINITIONS.map(({ name, permission, side_effect, approval_required }) => ({
      name, permission, side_effect, approval_required
    })),
    execution_endpoint: "/api/v1/tools/execute"
  });
};
