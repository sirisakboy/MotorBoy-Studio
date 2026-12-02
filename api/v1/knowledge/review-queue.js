"use strict";

const { prepareRequest, authenticate } = require("../../../lib/api/security");
const { getPool } = require("../../../lib/api/db");

module.exports = async function reviewQueue(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!authenticate(req, res, "MOTORBOY_KNOWLEDGE_REVIEW_KEY")) return;
  try {
    const result = await getPool().query(
      `SELECT d.id, d.title, d.category, d.source_uri, d.status, d.created_at,
              COALESCE(
                json_agg(json_build_object('chunk_index', c.chunk_index, 'content', c.content)
                         ORDER BY c.chunk_index) FILTER (WHERE c.id IS NOT NULL),
                '[]'::json
              ) AS chunks
       FROM knowledge_documents d
       LEFT JOIN knowledge_chunks c ON c.document_id = d.id
       WHERE d.status IN ('draft', 'in_review')
       GROUP BY d.id
       ORDER BY d.created_at ASC
       LIMIT 20`
    );
    return res.status(200).json({ count: result.rowCount, documents: result.rows });
  } catch (error) {
    console.error("knowledge_review_queue_failed", error.code || "unknown");
    return res.status(500).json({ error: "knowledge_review_queue_failed" });
  }
};
