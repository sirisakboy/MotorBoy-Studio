"use strict";

const { prepareRequest, authenticate, parseJsonBody } = require("../../../lib/api/security");
const { getPool } = require("../../../lib/api/db");

const CATEGORIES = new Set([
  "vehicle", "engine", "ecu", "sensor", "diagnostics", "repair",
  "maintenance", "wiring", "parts", "shop_policy"
]);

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

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category = typeof body.category === "string" ? body.category : "";
  const content = typeof body.content === "string" ? body.content.trim() : "";
  const sourceUri = typeof body.source_uri === "string" ? body.source_uri.trim() : null;
  if (!title || title.length > 180) return res.status(400).json({ error: "invalid_title" });
  if (!CATEGORIES.has(category)) return res.status(400).json({ error: "invalid_category" });
  if (content.length < 20 || content.length > 50000) {
    return res.status(400).json({ error: "content_must_be_20_to_50000_characters" });
  }
  if (sourceUri && (sourceUri.length > 500 || !/^https:\/\//i.test(sourceUri))) {
    return res.status(400).json({ error: "source_uri_must_be_https" });
  }

  let client;
  try {
    client = await getPool().connect();
    await client.query("BEGIN");
    const document = await client.query(
      `INSERT INTO knowledge_documents (title, category, source_uri, status)
       VALUES ($1, $2, $3, 'draft') RETURNING id, title, category, status, created_at`,
      [title, category, sourceUri]
    );
    await client.query(
      "INSERT INTO knowledge_chunks (document_id, chunk_index, content) VALUES ($1, 0, $2)",
      [document.rows[0].id, content]
    );
    await client.query(
      `INSERT INTO audit_logs (actor, action, resource_type, resource_id, metadata)
       VALUES ('service-api', 'knowledge.draft.created', 'knowledge_document', $1, $2::jsonb)`,
      [document.rows[0].id, JSON.stringify({ category, content_length: content.length })]
    );
    await client.query("COMMIT");
    return res.status(201).json({ document: document.rows[0], review_required: true });
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch { /* transaction may not have started */ }
    }
    console.error("knowledge_document_create_failed", error.code || "unknown");
    return res.status(500).json({ error: "knowledge_document_create_failed" });
  } finally {
    if (client) client.release();
  }
};
