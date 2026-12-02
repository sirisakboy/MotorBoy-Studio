"use strict";

const { prepareRequest, authenticate, parseJsonBody } = require("../../../lib/api/security");
const { executeTool } = require("../../../lib/api/tools");

module.exports = async function documents(req, res) {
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

  try {
    const output = await executeTool("submit_knowledge_draft", {
      title: body.title,
      category: body.category,
      content: body.content,
      source_uri: body.source_uri ?? null
    });
    return res.status(201).json(output);
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ error: error.message });
    console.error("knowledge_document_create_failed", error.code || "unknown");
    return res.status(500).json({ error: "knowledge_document_create_failed" });
  }
};
