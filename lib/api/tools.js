"use strict";

const { getPool } = require("./db");

const CATEGORIES = [
  "vehicle", "engine", "ecu", "sensor", "diagnostics", "repair",
  "maintenance", "wiring", "parts", "shop_policy"
];

const TOOL_DEFINITIONS = [
  {
    name: "search_mechanic_knowledge",
    permission: "knowledge:read",
    side_effect: false,
    approval_required: false,
    description: "ค้นหาความรู้ช่างจากเอกสารที่ผ่านการอนุมัติแล้ว รองรับคำค้นภาษาไทยและอังกฤษ",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 300 },
        limit: { type: ["integer", "null"], minimum: 1, maximum: 10 }
      },
      required: ["query", "limit"],
      additionalProperties: false
    }
  },
  {
    name: "submit_knowledge_draft",
    permission: "knowledge:write",
    side_effect: true,
    approval_required: true,
    description: "ส่งข้อมูลความรู้ช่างเข้าคิว Draft เพื่อให้มนุษย์ตรวจสอบก่อนเผยแพร่",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 180 },
        category: { type: "string", enum: CATEGORIES },
        content: { type: "string", minLength: 20, maxLength: 50000 },
        source_uri: { type: ["string", "null"], maxLength: 500 }
      },
      required: ["title", "category", "content", "source_uri"],
      additionalProperties: false
    }
  }
];

function invalid(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function validateArguments(name, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw invalid("invalid_tool_arguments");
  const allowed = {
    search_mechanic_knowledge: ["query", "limit"],
    submit_knowledge_draft: ["title", "category", "content", "source_uri"]
  }[name];
  if (!allowed) throw invalid("tool_not_allowed");
  if (Object.keys(args).some((key) => !allowed.includes(key))) throw invalid("unknown_tool_argument");

  if (name === "search_mechanic_knowledge") {
    if (typeof args.query !== "string" || args.query.trim().length < 2 || args.query.trim().length > 300) {
      throw invalid("invalid_query");
    }
    if (args.limit != null && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 10)) {
      throw invalid("invalid_limit");
    }
    return { query: args.query.trim(), limit: args.limit ?? 5 };
  }

  const title = typeof args.title === "string" ? args.title.trim() : "";
  const content = typeof args.content === "string" ? args.content.trim() : "";
  if (!title || title.length > 180) throw invalid("invalid_title");
  if (!CATEGORIES.includes(args.category)) throw invalid("invalid_category");
  if (content.length < 20 || content.length > 50000) throw invalid("invalid_content");
  const sourceUri = args.source_uri == null ? null : String(args.source_uri).trim();
  if (sourceUri && (sourceUri.length > 500 || !/^https:\/\//i.test(sourceUri))) {
    throw invalid("source_uri_must_be_https");
  }
  return { title, category: args.category, content, source_uri: sourceUri };
}

async function searchKnowledge(args) {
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
    [args.query, args.limit]
  );
  return {
    query: args.query,
    count: result.rowCount,
    results: result.rows.map((row) => ({
      document_id: row.document_id,
      title: row.title,
      category: row.category,
      chunk_id: row.chunk_id,
      excerpt: row.excerpt
    }))
  };
}

async function createKnowledgeDraft(args) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const document = await client.query(
      `INSERT INTO knowledge_documents (title, category, source_uri, status)
       VALUES ($1, $2, $3, 'draft') RETURNING id, title, category, status, created_at`,
      [args.title, args.category, args.source_uri]
    );
    await client.query(
      "INSERT INTO knowledge_chunks (document_id, chunk_index, content) VALUES ($1, 0, $2)",
      [document.rows[0].id, args.content]
    );
    await client.query(
      `INSERT INTO audit_logs (actor, action, resource_type, resource_id, metadata)
       VALUES ('service-api', 'knowledge.draft.created', 'knowledge_document', $1, $2::jsonb)`,
      [document.rows[0].id, JSON.stringify({ category: args.category, content_length: args.content.length })]
    );
    await client.query("COMMIT");
    return { document: document.rows[0], review_required: true };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* transaction may not have started */ }
    throw error;
  } finally {
    client.release();
  }
}

async function executeTool(name, rawArguments) {
  const args = validateArguments(name, rawArguments);
  if (name === "search_mechanic_knowledge") return searchKnowledge(args);
  if (name === "submit_knowledge_draft") return createKnowledgeDraft(args);
  throw invalid("tool_not_allowed");
}

module.exports = { TOOL_DEFINITIONS, validateArguments, executeTool };
