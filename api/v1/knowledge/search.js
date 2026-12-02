"use strict";

const { prepareRequest, authenticate, parseJsonBody } = require("../../../lib/api/security");
const { getPool } = require("../../../lib/api/db");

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
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const limit = Number.isInteger(body.limit) ? Math.min(Math.max(body.limit, 1), 10) : 5;
  if (query.length < 2 || query.length > 300) {
    return res.status(400).json({ error: "query_must_be_2_to_300_characters" });
  }
  try {
    const result = await getPool().query(
      `SELECT d.id AS document_id, d.title, d.category, c.id AS chunk_id,
              c.content AS excerpt, ts_rank(c.search_vector, plainto_tsquery('simple', $1)) AS rank
       FROM knowledge_chunks c
       JOIN knowledge_documents d ON d.id = c.document_id
       WHERE d.status = 'published'
         AND (
           c.search_vector @@ plainto_tsquery('simple', $1)
           OR position(lower($1) in lower(c.content)) > 0
         )
       ORDER BY rank DESC, d.updated_at DESC
       LIMIT $2`,
      [query, limit]
    );
    return res.status(200).json({
      query,
      count: result.rowCount,
      results: result.rows.map((row) => ({
        document_id: row.document_id,
        title: row.title,
        category: row.category,
        chunk_id: row.chunk_id,
        excerpt: row.excerpt
      }))
    });
  } catch (error) {
    console.error("knowledge_search_failed", error.code || "unknown");
    return res.status(error.statusCode || 500).json({ error: "knowledge_search_failed" });
  }
};
