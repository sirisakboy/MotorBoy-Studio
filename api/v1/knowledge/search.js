"use strict";

const { prepareRequest, authenticate, parseJsonBody } = require("../../../lib/api/security");
const { executeTool } = require("../../../lib/api/tools");

module.exports = async function searchKnowledge(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!authenticate(req, res)) return;

  let body;
  try {
    body = parseJsonBody(req, 8192);
  } catch (error) {
    return res.status(error.statusCode || 400).json({ error: error.message });
  }

  try {
    const output = await executeTool("search_mechanic_knowledge", {
      query: body.query,
      limit: body.limit ?? null
    });
    return res.status(200).json(output);
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ error: error.message });
    console.error("knowledge_search_failed", error.code || "unknown");
    return res.status(500).json({ error: "knowledge_search_failed" });
  }
};
