"use strict";

const { prepareRequest, authenticate, parseJsonBody } = require("../../../lib/api/security");
const { executeTool } = require("../../../lib/api/tools");

module.exports = async function execute(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!authenticate(req, res)) return;

  let body;
  try {
    body = parseJsonBody(req, 65536);
  } catch (error) {
    return res.status(error.statusCode || 400).json({ error: error.message });
  }
  if (typeof body.tool_name !== "string") {
    return res.status(400).json({ error: "tool_name_required" });
  }

  try {
    const output = await executeTool(body.tool_name, body.arguments);
    return res.status(200).json({ tool_name: body.tool_name, output });
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ error: error.message });
    console.error("tool_execution_failed", body.tool_name);
    return res.status(500).json({ error: "tool_execution_failed" });
  }
};
