"use strict";

const { prepareRequest, authenticate, parseJsonBody } = require("../../../lib/api/security");
const { getPool } = require("../../../lib/api/db");

module.exports = async function reviewKnowledge(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!authenticate(req, res, "MOTORBOY_KNOWLEDGE_REVIEW_KEY")) return;

  let body;
  try {
    body = parseJsonBody(req, 4096);
  } catch (error) {
    return res.status(error.statusCode || 400).json({ error: error.message });
  }
  const id = typeof body.document_id === "string" ? body.document_id : "";
  const decision = body.decision;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: "invalid_document_id" });
  }
  if (decision !== "publish" && decision !== "reject") {
    return res.status(400).json({ error: "decision_must_be_publish_or_reject" });
  }

  let client;
  try {
    client = await getPool().connect();
    await client.query("BEGIN");
    const status = decision === "publish" ? "published" : "rejected";
    const result = await client.query(
      `UPDATE knowledge_documents
       SET status = $2, updated_at = NOW(), version = version + 1
       WHERE id = $1 AND status IN ('draft', 'in_review')
       RETURNING id, title, category, status, version, updated_at`,
      [id, status]
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "reviewable_document_not_found" });
    }
    await client.query(
      `INSERT INTO audit_logs (actor, action, resource_type, resource_id, metadata)
       VALUES ('knowledge-review-admin', $1, 'knowledge_document', $2, $3::jsonb)`,
      [decision === "publish" ? "knowledge.document.published" : "knowledge.document.rejected", id, JSON.stringify({ version: result.rows[0].version })]
    );
    await client.query("COMMIT");
    return res.status(200).json({ document: result.rows[0] });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* transaction may not have started */ }
    console.error("knowledge_review_failed", error.code || "unknown");
    return res.status(500).json({ error: "knowledge_review_failed" });
  } finally {
    if (client) client.release();
  }
};
