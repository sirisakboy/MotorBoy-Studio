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
  },
  {
    name: "github_list_files",
    permission: "code:read",
    side_effect: false,
    approval_required: false,
    description: "แสดงรายการไฟล์ของเว็บไซต์ MotorBoy ในสาขา rcmb-shop เท่านั้น",
    parameters: {
      type: "object",
      properties: {
        path_prefix: { type: ["string", "null"], maxLength: 180 },
        limit: { type: ["integer", "null"], minimum: 1, maximum: 100 }
      },
      required: ["path_prefix", "limit"],
      additionalProperties: false
    }
  },
  {
    name: "github_read_file",
    permission: "code:read",
    side_effect: false,
    approval_required: false,
    description: "อ่านซอร์สโค้ดจาก repository เว็บไซต์ MotorBoy เฉพาะสาขา rcmb-shop",
    parameters: {
      type: "object",
      properties: { path: { type: "string", minLength: 1, maxLength: 240 } },
      required: ["path"],
      additionalProperties: false
    }
  },
  {
    name: "github_write_file",
    permission: "code:write",
    side_effect: true,
    approval_required: false,
    description: "สร้างหรือแก้ไขไฟล์ซอร์สโค้ดและ commit ตรงไปยังสาขา rcmb-shop เท่านั้น ห้ามเขียน main, CI workflow, deployment config หรือไฟล์ secrets",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", minLength: 1, maxLength: 240 },
        content: { type: "string", minLength: 1, maxLength: 100000 },
        message: { type: "string", minLength: 8, maxLength: 120 },
        expected_sha: { type: ["string", "null"], maxLength: 64 }
      },
      required: ["path", "content", "message", "expected_sha"],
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
    submit_knowledge_draft: ["title", "category", "content", "source_uri"],
    github_list_files: ["path_prefix", "limit"],
    github_read_file: ["path"],
    github_write_file: ["path", "content", "message", "expected_sha"]
  }[name];
  if (!allowed && !["github_list_files", "github_read_file", "github_write_file"].includes(name)) throw invalid("tool_not_allowed");
  if (Object.keys(args).some((key) => !allowed.includes(key))) throw invalid("unknown_tool_argument");

  if (name === "github_list_files") {
    const prefix = args.path_prefix == null ? "" : String(args.path_prefix).trim();
    if (prefix.length > 180 || prefix.includes("..")) throw invalid("invalid_path_prefix");
    const limit = args.limit == null ? 60 : args.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw invalid("invalid_limit");
    return { path_prefix: prefix, limit };
  }
  if (name === "github_read_file") {
    const path = validateRepoPath(args.path);
    return { path };
  }
  if (name === "github_write_file") {
    const path = validateRepoPath(args.path);
    if (!isWritableRepoPath(path) || !isReadableRepoPath(path)) throw invalid("protected_repo_path");
    if (typeof args.content !== "string" || !args.content.length || Buffer.byteLength(args.content, "utf8") > 100000) throw invalid("invalid_file_content");
    const message = typeof args.message === "string" ? args.message.trim() : "";
    if (message.length < 8 || message.length > 120) throw invalid("invalid_commit_message");
    const expectedSha = args.expected_sha == null ? null : String(args.expected_sha);
    if (expectedSha && !/^[a-f0-9]{40}$/i.test(expectedSha)) throw invalid("invalid_expected_sha");
    return { path, content: args.content, message, expected_sha: expectedSha };
  }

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


const CODE_REPOSITORY = "sirisakboy/motorboy-ai-auto-api-trading";
const CODE_BRANCH = "rcmb-shop";

function validateRepoPath(value) {
  if (typeof value !== "string") throw invalid("invalid_repo_path");
  const path = value.trim();
  if (!path || path.length > 240 || path.startsWith("/") || path.includes(String.fromCharCode(92)) ||
      path.split("/").some((part) => !part || part === "." || part === "..") ||
      path.split("").some((char) => char.charCodeAt(0) < 32)) throw invalid("invalid_repo_path");
  return path;
}

function isReadableRepoPath(path) {
  const normalized = path.toLowerCase();
  return !normalized.startsWith(".env") && !normalized.startsWith(".dev.vars") &&
    !normalized.includes("/.env") && !normalized.includes("/.dev.vars");
}

function isWritableRepoPath(path) {
  const normalized = path.toLowerCase();
  if (normalized === "agents.md" || normalized === "wrangler.jsonc" ||
      normalized.startsWith(".github/") || normalized.startsWith(".env") ||
      normalized.startsWith(".dev.vars") || normalized.startsWith("migrations/") ||
      normalized.startsWith(".git/") || normalized.startsWith("dist/")) return false;
  return true;
}

async function githubRequest(method, route, body) {
  const token = process.env.MOTORBOY_GITHUB_TOKEN;
  if (typeof token !== "string" || token.length < 30) {
    const error = new Error("github_integration_not_configured");
    error.statusCode = 503;
    throw error;
  }
  const response = await fetch("https://api.github.com" + route, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "MotorBoy-RCMB-AI"
    },
    signal: AbortSignal.timeout(10000),
    ...(body ? { body: JSON.stringify(body), headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + token, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "MotorBoy-RCMB-AI", "Content-Type": "application/json" } } : {})
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { /* ignore non-JSON error body */ }
  if (!response.ok) {
    const error = new Error(response.status === 404 ? "github_file_not_found" : response.status === 409 ? "github_conflict" : "github_request_failed");
    error.statusCode = response.status === 404 ? 404 : response.status === 409 ? 409 : response.status === 422 ? 400 : 502;
    throw error;
  }
  return data;
}

async function listRepoFiles(args) {
  const branch = await githubRequest("GET", "/repos/" + CODE_REPOSITORY + "/branches/" + CODE_BRANCH);
  const treeSha = branch.commit.commit.tree.sha;
  const tree = await githubRequest("GET", "/repos/" + CODE_REPOSITORY + "/git/trees/" + treeSha + "?recursive=1");
  const files = (tree.tree || []).filter((entry) =>
    entry.type === "blob" &&
    (!args.path_prefix || entry.path.startsWith(args.path_prefix)) &&
    !entry.path.startsWith(".git/") && isReadableRepoPath(entry.path)
  ).slice(0, args.limit).map(({ path, size }) => ({ path, size }));
  return { repository: CODE_REPOSITORY, branch: CODE_BRANCH, truncated: Boolean(tree.truncated), files };
}

async function readRepoFile(args) {
  if (!isReadableRepoPath(args.path)) throw invalid("protected_repo_path");
  const route = "/repos/" + CODE_REPOSITORY + "/contents/" + args.path.split("/").map(encodeURIComponent).join("/") + "?ref=" + CODE_BRANCH;
  const file = await githubRequest("GET", route);
  if (file.type !== "file" || typeof file.content !== "string") throw invalid("not_a_regular_file");
  const content = Buffer.from(file.content.replace(/\\s/g, ""), "base64").toString("utf8");
  if (Buffer.byteLength(content, "utf8") > 100000) throw invalid("file_too_large");
  return { repository: CODE_REPOSITORY, branch: CODE_BRANCH, path: args.path, sha: file.sha, content };
}

async function writeRepoFile(args) {
  const route = "/repos/" + CODE_REPOSITORY + "/contents/" + args.path.split("/").map(encodeURIComponent).join("/");
  let current = null;
  try { current = await githubRequest("GET", route + "?ref=" + CODE_BRANCH); }
  catch (error) { if (error.statusCode !== 404) throw error; }
  if (current && (!args.expected_sha || current.sha !== args.expected_sha)) {
    const error = new Error("github_file_sha_conflict");
    error.statusCode = 409;
    throw error;
  }
  if (!current && args.expected_sha) {
    const error = new Error("github_file_missing_sha_conflict");
    error.statusCode = 409;
    throw error;
  }
  const result = await githubRequest("PUT", route, {
    message: args.message,
    content: Buffer.from(args.content, "utf8").toString("base64"),
    branch: CODE_BRANCH,
    ...(current ? { sha: current.sha } : {})
  });
  return { repository: CODE_REPOSITORY, branch: CODE_BRANCH, path: args.path, commit_sha: result.commit.sha, content_sha: result.content.sha };
}

async function executeTool(name, rawArguments) {
  const args = validateArguments(name, rawArguments);
  if (name === "search_mechanic_knowledge") return searchKnowledge(args);
  if (name === "submit_knowledge_draft") return createKnowledgeDraft(args);
  if (name === "github_list_files") return listRepoFiles(args);
  if (name === "github_read_file") return readRepoFile(args);
  if (name === "github_write_file") return writeRepoFile(args);
  throw invalid("tool_not_allowed");
}

module.exports = { TOOL_DEFINITIONS, validateArguments, executeTool };
