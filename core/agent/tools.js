"use strict";

const crypto = require("node:crypto");
const { executeSandboxedCode } = require("../sandbox/code-runtime");
const {
  manifest: atlasManifest,
  searchAtlas,
  categoryCounts,
  flattenAtlas
} = require("../../api/atlas");
const { createAgentStore } = require("./store");
const { searchKnowledge } = require("../study/summarize");

const MAX_TEXT = 100_000;
const MAX_JSON = 100_000;

const DTC_CODES = Object.freeze({
  P0101: { system: "Fuel & Air Metering", title: "Mass Air Flow circuit range/performance", note: "ตรวจกรองอากาศ ท่อไอดี และเซนเซอร์ MAF" },
  P0128: { system: "Cooling System", title: "Coolant thermostat below regulating temperature", note: "ตรวจเทอร์โมสตัท น้ำยาหล่อเย็น และเซนเซอร์อุณหภูมิ" },
  P0171: { system: "Fuel System", title: "System too lean — Bank 1", note: "ตรวจลมรั่ว ระดับเชื้อเพลิง และค่าเชื้อเพลิงระยะสั้น/ยาว" },
  P0172: { system: "Fuel System", title: "System too rich — Bank 1", note: "ตรวจแรงดันเชื้อเพลิง หัวฉีด และเซนเซอร์ออกซิเจน" },
  P0300: { system: "Ignition / Misfire", title: "Random or multiple cylinder misfire detected", note: "ตรวจหัวเทียน คอยล์ สายหัวเทียน และระบบเชื้อเพลิง" },
  P0301: { system: "Ignition / Misfire", title: "Cylinder 1 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 1" },
  P0302: { system: "Ignition / Misfire", title: "Cylinder 2 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 2" },
  P0303: { system: "Ignition / Misfire", title: "Cylinder 3 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 3" },
  P0304: { system: "Ignition / Misfire", title: "Cylinder 4 misfire detected", note: "ตรวจหัวเทียน คอยล์ และกำลังอัดกระบอกสูบที่ 4" },
  P0420: { system: "Emission Control", title: "Catalyst system efficiency below threshold — Bank 1", note: "ตรวจเซนเซอร์ O2 และตัวเร่งปฏิกิริยาหลังยืนยันว่าไม่มี misfire" },
  P0442: { system: "EVAP", title: "Evaporative emission system small leak", note: "เริ่มจากฝาถังน้ำมัน แล้วตรวจสายและวาล์ว EVAP" },
  P0455: { system: "EVAP", title: "Evaporative emission system large leak", note: "ตรวจฝาถัง สาย EVAP และซีลถังน้ำมัน" },
  P0500: { system: "Vehicle Speed", title: "Vehicle speed sensor malfunction", note: "ตรวจเซนเซอร์ความเร็ว สายไฟ และวงจรที่เกี่ยวข้อง" },
  P0700: { system: "Transmission", title: "Transmission control system malfunction", note: "อ่านรหัสเฉพาะระบบเกียร์เพิ่มจากโมดูล TCM" },
  U0100: { system: "Network Communication", title: "Lost communication with ECM/PCM", note: "ตรวจไฟเลี้ยง กราวด์ ฟิวส์ และเครือข่าย CAN" },
  U0121: { system: "Network Communication", title: "Lost communication with ABS control module", note: "ตรวจการสื่อสาร CAN และสถานะโมดูล ABS" }
});

const TOOL_DEFINITIONS = Object.freeze([
  {
    type: "function",
    function: {
      name: "dtc_lookup",
      description: "Look up a diagnostic trouble code in MotorBoy's small built-in dictionary. Read-only; not an OEM database.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { code: { type: "string", description: "Five-character DTC such as P0300" } },
        required: ["code"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "vin_inspect",
      description: "Validate and structurally decode a 17-character VIN. Does not retrieve ownership or vehicle history.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { vin: { type: "string", description: "17-character VIN without I, O, or Q" } },
        required: ["vin"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "json_validate",
      description: "Validate JSON text without executing it or returning the parsed payload.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { source: { type: "string", description: "JSON text to validate" } },
        required: ["source"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "text_encode",
      description: "Encode or decode UTF-8 text using Base64 or URL encoding. Encoding is not encryption.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          text: { type: "string" },
          operation: { type: "string", enum: ["base64-encode", "base64-decode", "url-encode", "url-decode"] }
        },
        required: ["text", "operation"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "sha256_checksum",
      description: "Calculate a SHA-256 checksum for UTF-8 text.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { text: { type: "string" } },
        required: ["text"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "catalog_health",
      description: "Check repository metadata supplied by the client for duplicates and missing fields. Read-only.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          repositories: {
            type: "array",
            maxItems: 500,
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                category: { type: "string" },
                subcategory: { type: "string" },
                core: { type: "string" }
              },
              required: ["id", "name", "category", "subcategory", "core"]
            }
          }
        },
        required: ["repositories"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "javascript_execute",
      description: "Execute a bounded JavaScript computation in an isolated QuickJS WebAssembly runtime with no host, network, or filesystem access.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          source: { type: "string", description: "JavaScript source, at most 20000 UTF-8 bytes" }
        },
        required: ["source"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "typescript_execute",
      description: "Strip TypeScript types and execute a bounded computation in isolated QuickJS. Does not type-check or resolve modules.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          source: { type: "string", description: "TypeScript source, at most 20000 UTF-8 bytes" }
        },
        required: ["source"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "project_index",
      description: "Describe the curated project map, categories, model-facing entry points, and storage conventions. Read-only public metadata; no browser memory access.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {}
      }
    }
  },
  {
    type: "function",
    function: {
      name: "project_search",
      description: "Search curated project files, data locations, skills, tools, and memory locations. Read-only public metadata; no browser memory access.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "Keyword query, at most 200 characters" },
          category: { type: "string", enum: ["", "file", "data", "skill", "tool", "memory"] },
          limit: { type: "integer", minimum: 1, maximum: 50 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "study_knowledge_search",
      description: "Search durable knowledge compiled from owner-allowlisted, user-supplied web pages. Read-only; no web search, crawling, or arbitrary URL access.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "Keyword query, at most 200 characters" },
          limit: { type: "integer", minimum: 1, maximum: 20 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "study_source_list",
      description: "List allowlisted study sources, their study status, and last successful study time. Read-only.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          limit: { type: "integer", minimum: 1, maximum: 50 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "studio_skill_search",
      description: "Search imported skill metadata and instructions. Skills are reference material with execution disabled; no repository script is run. Read-only.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "Keyword query, at most 200 characters" },
          subdomain: { type: "string", description: "Optional exact subdomain filter" },
          category: { type: "string", enum: ["", "defensive", "dual-use", "restricted-reference"] },
          limit: { type: "integer", minimum: 1, maximum: 50 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "studio_skill_menu",
      description: "List skill collections, subdomains, categories, and counts imported from Git. Read-only.",
      parameters: { type: "object", additionalProperties: false, properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "studio_skill_get",
      description: "Get one imported skill by exact name or id. Returns provenance and metadata; instruction markdown is opt-in and bounded. Read-only.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string", description: "Exact skill name, at most 200 characters" },
          id: { type: "string", description: "Skill UUID from studio_skill_search or the MCP prompt menu" },
          contentLimit: { type: "integer", minimum: 0, maximum: 50000, description: "0 omits instruction markdown; otherwise maximum characters returned" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "studio_ecu_search",
      description: "Search the repository-backed Honda ECU file catalogue by ECU ID, model, category, or role. Returns metadata and source links only; binaries are not read or executed. Read-only.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "ECU ID, model, filename, or path query" },
          category: { type: "string", enum: ["", "rom", "definition", "datalog", "firmware", "software", "document", "archive", "image", "source", "other"] },
          make: { type: "string", description: "Optional exact make filter" },
          model: { type: "string", description: "Optional exact model filter" },
          fileRole: { type: "string", enum: ["", "stock-rom", "modified-rom", "definition", "datalog", "firmware", "installer", "document", "reference", "other"] },
          canonicalOnly: { type: "boolean", description: "Hide duplicate paths that share the same SHA-256" },
          limit: { type: "integer", minimum: 1, maximum: 100 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "studio_ecu_get",
      description: "Get one ECU file metadata record by UUID. No binary content is read or executed. Read-only.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "string", description: "ECU file UUID from studio_ecu_search" }
        },
        required: ["id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "studio_catalog_status",
      description: "Return imported skill/ECU catalogue counts and storage mode. Read-only.",
      parameters: { type: "object", additionalProperties: false, properties: {} }
    }
  }
]);

function boundedString(value, max = MAX_TEXT) {
  if (typeof value !== "string") return null;
  return Buffer.byteLength(value, "utf8") <= max ? value : null;
}

function dtcLookup(args) {
  const code = boundedString(args.code, 5);
  if (!code || !/^[PCBU][0-9A-F]{4}$/.test(code.toUpperCase())) {
    return { ok: false, error: "invalid_dtc_format" };
  }
  const normalized = code.toUpperCase();
  const groups = { P: "Powertrain", C: "Chassis", B: "Body", U: "Network / Communication" };
  const entry = DTC_CODES[normalized];
  return {
    ok: true,
    code: normalized,
    group: groups[normalized[0]],
    origin: Number(normalized[1]) % 2 === 0 ? "Generic / SAE" : "Manufacturer-specific",
    found: Boolean(entry),
    ...(entry || {}),
    disclaimer: "Preliminary dictionary lookup only; confirm with a scan tool and service manual."
  };
}

const VIN_VALUES = Object.freeze({
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9
});
const VIN_WEIGHTS = Object.freeze([8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2]);

function vinCountry(character) {
  if (["1", "4", "5"].includes(character)) return "United States";
  if (character === "2") return "Canada";
  if (character === "3") return "Mexico";
  if (character === "6") return "Australia";
  if (character === "7") return "New Zealand";
  if (character === "8") return "Argentina";
  if (character === "9") return "Brazil";
  if (character === "J") return "Japan";
  if (character === "K") return "South Korea";
  if (character === "L") return "China";
  if (character === "S") return "United Kingdom";
  if (character === "W") return "Germany";
  if (character === "V") return "France / Spain";
  if (character === "Y") return "Sweden / Finland";
  if (character === "Z") return "Italy";
  return "WMI database required";
}

function vinInspect(args) {
  const raw = boundedString(args.vin, 32);
  const vin = raw ? raw.trim().toUpperCase().replace(/\s+/g, "") : "";
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
    return { ok: false, error: "invalid_vin_format", length: vin.length };
  }
  const sum = vin.split("").reduce((total, character, index) => {
    const value = /\d/.test(character) ? Number(character) : VIN_VALUES[character];
    return total + value * VIN_WEIGHTS[index];
  }, 0);
  const remainder = sum % 11;
  const expected = remainder === 10 ? "X" : String(remainder);
  const yearCodes = "ABCDEFGHJKLMNPRSTVWXY123456789";
  const yearIndex = yearCodes.indexOf(vin[9]);
  const baseYear = yearIndex < 0 ? null : yearIndex <= 20 ? 1980 + yearIndex : 2001 + yearIndex - 21;
  const northAmerica = ["1", "2", "3", "4", "5"].includes(vin[0]);
  return {
    ok: true,
    vin,
    wmi: vin.slice(0, 3),
    vds: vin.slice(3, 9),
    vis: vin.slice(9),
    country: vinCountry(vin[0]),
    modelYearCandidates: baseYear ? [baseYear, baseYear + 30] : [],
    checkDigit: {
      applicable: northAmerica,
      expected,
      valid: northAmerica ? vin[8] === expected : null
    },
    disclaimer: "Structural decode only; no ownership, registration, or accident history was queried."
  };
}

function jsonValidate(args) {
  const source = boundedString(args.source, MAX_JSON);
  if (source === null) return { ok: false, error: "json_source_too_large_or_invalid" };
  try {
    JSON.parse(source);
    return { ok: true, valid: true };
  } catch (error) {
    return { ok: true, valid: false, error: String(error.message || "invalid_json").slice(0, 300) };
  }
}

function textEncode(args) {
  const text = boundedString(args.text, MAX_TEXT);
  const operation = args.operation;
  if (text === null || !["base64-encode", "base64-decode", "url-encode", "url-decode"].includes(operation)) {
    return { ok: false, error: "invalid_encoder_input" };
  }
  try {
    let result;
    if (operation === "base64-encode") result = Buffer.from(text, "utf8").toString("base64");
    else if (operation === "base64-decode") {
      const compact = text.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
        return { ok: false, error: "invalid_base64" };
      }
      result = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(compact, "base64"));
    } else if (operation === "url-encode") result = encodeURIComponent(text);
    else result = decodeURIComponent(text);
    if (Buffer.byteLength(result, "utf8") > MAX_TEXT) return { ok: false, error: "encoder_output_too_large" };
    return { ok: true, operation, result };
  } catch {
    return { ok: false, error: "decode_failed" };
  }
}

function sha256Checksum(args) {
  const text = boundedString(args.text, MAX_TEXT);
  if (text === null) return { ok: false, error: "text_too_large_or_invalid" };
  return {
    ok: true,
    algorithm: "SHA-256",
    digest: crypto.createHash("sha256").update(text, "utf8").digest("hex")
  };
}

function catalogHealth(args) {
  if (!Array.isArray(args.repositories) || args.repositories.length > 500) {
    return { ok: false, error: "invalid_repository_collection" };
  }
  const categories = { workshop: 0, developer: 0, ai: 0 };
  const names = new Map();
  let invalid = 0;
  for (const repo of args.repositories) {
    if (!repo || typeof repo !== "object") { invalid += 1; continue; }
    const validCategory = typeof repo.category === "string" && Object.hasOwn(categories, repo.category);
    if (!repo.id || !repo.name || !validCategory || !repo.subcategory || !repo.core) invalid += 1;
    if (validCategory) categories[repo.category] += 1;
    const key = String(repo.name || "").toLowerCase();
    if (key) names.set(key, (names.get(key) || 0) + 1);
  }
  return {
    ok: true,
    total: args.repositories.length,
    categories,
    duplicateNames: Array.from(names.values()).filter((count) => count > 1).length,
    invalid
  };
}


const TOOL_POLICIES = Object.freeze({
  dtc_lookup: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  vin_inspect: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  json_validate: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  text_encode: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  sha256_checksum: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  catalog_health: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  javascript_execute: Object.freeze({ dataChanging: false, execution: "serverless-isolated-code" }),
  typescript_execute: Object.freeze({ dataChanging: false, execution: "serverless-isolated-code" }),
  project_index: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  project_search: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  study_knowledge_search: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  study_source_list: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  studio_skill_menu: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  studio_skill_search: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  studio_skill_get: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  studio_ecu_search: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  studio_ecu_get: Object.freeze({ dataChanging: false, execution: "server-side-read-only" }),
  studio_catalog_status: Object.freeze({ dataChanging: false, execution: "server-side-read-only" })
});

function toolRequiresApproval(toolNames) {
  if (!Array.isArray(toolNames)) return true;
  return toolNames.some((name) => {
    const policy = TOOL_POLICIES[name];
    return !policy || policy.dataChanging === true;
  });
}

function javascriptExecute(args) {
  const source = boundedString(args.source, 20_000);
  if (source === null) return { ok: false, error: "source_invalid_or_too_large" };
  return executeSandboxedCode("javascript", source);
}

function typescriptExecute(args) {
  const source = boundedString(args.source, 20_000);
  if (source === null) return { ok: false, error: "source_invalid_or_too_large" };
  return executeSandboxedCode("typescript", source);
}

function projectIndex() {
  const resources = flattenAtlas()
    .filter((entry) => entry.source !== "file-index")
    .map((entry) => ({
      id: entry.id,
      category: entry.category,
      title: entry.title,
      runtime: entry.runtime || null,
      path: entry.path || null,
      endpoint: entry.endpoint || null,
      location: entry.location || null
    }));
  return {
    ok: true,
    project: atlasManifest.project,
    categories: atlasManifest.categories,
    counts: categoryCounts(),
    inventory: {
      files: atlasManifest.inventory?.files?.length || 0,
      browserStorageKeys: atlasManifest.inventory?.storageKeys?.length || 0,
      note: "project_search includes file path matches when a query is supplied."
    },
    resources,
    conventions: atlasManifest.conventions,
    browserMemoryAccess: false
  };
}

function projectSearch(args) {
  const query = args.query === undefined ? "" : boundedString(args.query, 200);
  const rawCategory = args.category === undefined ? "" : args.category;
  const rawLimit = args.limit === undefined ? 10 : args.limit;
  if (query === null || typeof rawCategory !== "string" || !Number.isInteger(rawLimit)) {
    return { ok: false, error: "project_search_arguments_invalid" };
  }
  const category = rawCategory.toLowerCase();
  if (category && !["file", "data", "skill", "tool", "memory"].includes(category)) {
    return { ok: false, error: "invalid_category" };
  }
  const limit = Math.max(1, Math.min(50, rawLimit));
  const result = searchAtlas(atlasManifest, { query, category, limit });
  return {
    ok: true,
    query: result.query,
    category: result.category,
    total: result.total,
    results: result.results,
    browserMemoryAccess: false
  };
}

async function studyKnowledgeSearch(args) {
  const query = args.query === undefined ? "" : boundedString(args.query, 200);
  const rawLimit = args.limit === undefined ? 10 : args.limit;
  if (query === null || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 20) {
    return { ok: false, error: "study_search_arguments_invalid" };
  }
  const store = createAgentStore();
  if (!store.status.configured) {
    return { ok: false, error: "study_store_not_configured", missing: store.status.missing };
  }
  const stored = await store.listStudyKnowledge(300);
  if (!stored.ok) return { ok: false, error: stored.reason };
  const records = stored.knowledge.map((record) => ({
    sourceId: record.source_id,
    url: record.url,
    title: record.title,
    summary: record.summary,
    keyPoints: record.key_points || [],
    facts: record.facts || [],
    glossary: record.glossary || [],
    reviewQuestions: record.review_questions || [],
    method: record.method,
    model: record.model,
    version: record.version,
    updatedAt: record.updated_at
  }));
  return {
    ok: true,
    durable: true,
    query,
    total: records.length,
    results: searchKnowledge(records, query, rawLimit),
    internetAccess: false
  };
}

async function studySourceList(args) {
  const rawLimit = args.limit === undefined ? 20 : args.limit;
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 50) {
    return { ok: false, error: "study_source_limit_invalid" };
  }
  const store = createAgentStore();
  if (!store.status.configured) {
    return { ok: false, error: "study_store_not_configured", missing: store.status.missing };
  }
  const result = await store.listStudySources(rawLimit);
  if (!result.ok) return { ok: false, error: result.reason };
  return {
    ok: true,
    durable: true,
    sources: result.sources.map((source) => ({
      id: source.id,
      url: source.url,
      title: source.title,
      status: source.status,
      refreshIntervalMinutes: source.refresh_interval_minutes,
      nextStudyAt: source.next_study_at,
      lastStudiedAt: source.last_studied_at,
      lastContentHash: source.last_content_hash,
      lastError: source.last_error
    })),
    internetAccess: false
  };
}

function catalogStore() {
  const store = createAgentStore();
  if (!store.status.configured) {
    return { store: null, error: { ok: false, error: "studio_catalog_store_not_configured", missing: store.status.missing } };
  }
  return { store, error: null };
}

async function studioSkillSearch(args) {
  const query = args.query === undefined ? "" : boundedString(args.query, 200);
  const subdomain = args.subdomain === undefined ? "" : boundedString(args.subdomain, 120);
  const category = args.category === undefined ? "" : args.category;
  const limit = args.limit === undefined ? 10 : args.limit;
  if (
    query === null || subdomain === null ||
    typeof category !== "string" ||
    !["", "defensive", "dual-use", "restricted-reference"].includes(category) ||
    !Number.isInteger(limit) || limit < 1 || limit > 50
  ) {
    return { ok: false, error: "studio_skill_search_arguments_invalid" };
  }
  const { store, error } = catalogStore();
  if (error) return error;
  const result = await store.searchStudioSkills({ query, subdomain, category, limit });
  if (!result.ok) return { ok: false, error: result.reason };
  return {
    ok: true,
    durable: true,
    query,
    total: result.skills.length,
    results: result.skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      collection: skill.collection,
      subdomain: skill.subdomain,
      category: skill.category,
      riskClass: skill.risk_class,
      tags: skill.tags || [],
      sourceUrl: skill.source_url,
      sourceCommit: skill.source_commit,
      contentSha256: skill.content_sha256,
      executionPolicy: skill.execution_policy,
      rank: skill.rank
    })),
    executionPolicy: "disabled",
    internetAccess: false
  };
}

async function studioSkillGet(args) {
  const hasId = args.id !== undefined;
  const name = args.name === undefined ? "" : boundedString(args.name, 200);
  const id = args.id === undefined ? "" : boundedString(args.id, 80);
  const contentLimit = args.contentLimit === undefined ? 0 : args.contentLimit;
  if (
    name === null || id === null ||
    (hasId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) ||
    (!hasId && !name) ||
    !Number.isInteger(contentLimit) || contentLimit < 0 || contentLimit > 50000
  ) {
    return { ok: false, error: "studio_skill_get_arguments_invalid" };
  }
  const { store, error } = catalogStore();
  if (error) return error;
  const result = hasId ? await store.getStudioSkillById(id) : await store.getStudioSkill(name);
  if (!result.ok) return { ok: false, error: result.reason };
  const skill = result.skill;
  const response = {
    ok: true,
    durable: true,
    skill: {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      collection: skill.collection,
      subdomain: skill.subdomain,
      category: skill.category,
      riskClass: skill.risk_class,
      classificationReason: skill.classification_reason,
      tags: skill.tags || [],
      version: skill.version,
      author: skill.author,
      license: skill.license,
      frameworks: skill.frameworks || {},
      sourceUrl: skill.source_url,
      sourceCommit: skill.source_commit,
      contentSha256: skill.content_sha256,
      contentAvailable: Boolean(skill.content_markdown),
      hasScripts: skill.has_scripts,
      scriptCount: skill.script_count,
      referenceCount: skill.reference_count,
      executionPolicy: skill.execution_policy
    },
    internetAccess: false
  };
  if (contentLimit > 0 && skill.content_markdown) {
    response.skill.contentMarkdown = skill.content_markdown.slice(0, contentLimit);
    response.skill.contentTruncated = skill.content_markdown.length > contentLimit;
  }
  return response;
}

async function studioEcuSearch(args) {
  const query = args.query === undefined ? "" : boundedString(args.query, 200);
  const category = args.category === undefined ? "" : args.category;
  const make = args.make === undefined ? "" : boundedString(args.make, 100);
  const model = args.model === undefined ? "" : boundedString(args.model, 200);
  const fileRole = args.fileRole === undefined ? "" : args.fileRole;
  const canonicalOnly = args.canonicalOnly === undefined ? false : args.canonicalOnly;
  const limit = args.limit === undefined ? 20 : args.limit;
  const categories = ["", "rom", "definition", "datalog", "firmware", "software", "document", "archive", "image", "source", "other"];
  const roles = ["", "stock-rom", "modified-rom", "definition", "datalog", "firmware", "installer", "document", "reference", "other"];
  if (
    query === null || make === null || model === null ||
    typeof category !== "string" || !categories.includes(category) ||
    typeof fileRole !== "string" || !roles.includes(fileRole) ||
    typeof canonicalOnly !== "boolean" ||
    !Number.isInteger(limit) || limit < 1 || limit > 100
  ) {
    return { ok: false, error: "studio_ecu_search_arguments_invalid" };
  }
  const { store, error } = catalogStore();
  if (error) return error;
  const result = await store.searchStudioEcuFiles({ query, category, make, model, fileRole, limit });
  if (!result.ok) return { ok: false, error: result.reason };
  const records = canonicalOnly ? result.files.filter((file) => file.is_canonical) : result.files;
  return {
    ok: true,
    durable: true,
    query,
    total: records.length,
    results: records.map((file) => ({
      id: file.id,
      fileName: file.file_name,
      sourcePath: file.source_path,
      extension: file.extension,
      sizeBytes: file.size_bytes,
      sha256: file.sha256,
      category: file.category,
      make: file.make,
      model: file.model,
      ecuId: file.ecu_id,
      fileRole: file.file_role,
      storageMode: file.storage_bucket ? "supabase-storage" : "github-only",
      storageBucket: file.storage_bucket,
      storageObject: file.storage_object,
      sourceUrl: file.source_url,
      downloadUrl: file.download_url,
      sourceCommit: file.source_commit,
      gitBlobSha: file.git_blob_sha,
      isCanonical: file.is_canonical,
      duplicateOfPath: file.duplicate_of_path,
      metadata: file.metadata || {}
    })),
    binaryCopiesCreated: 0,
    internetAccess: false
  };
}

async function studioSkillMenu() {
  const { store, error } = catalogStore();
  if (error) return error;
  const result = await store.studioSkillMenu();
  if (!result.ok) return { ok: false, error: result.reason };
  return {
    ok: true,
    durable: true,
    menu: result.menu,
    promptAccess: "MCP prompts/list and prompts/get expose each skill as a reference prompt",
    executionPolicy: "disabled",
    internetAccess: false
  };
}

async function studioEcuGet(args) {
  const id = boundedString(args.id, 80);
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return { ok: false, error: "studio_ecu_get_arguments_invalid" };
  }
  const { store, error } = catalogStore();
  if (error) return error;
  const result = await store.getStudioEcuById(id);
  if (!result.ok) return { ok: false, error: result.reason };
  const file = result.file;
  return {
    ok: true,
    durable: true,
    file: {
      id: file.id,
      fileName: file.file_name,
      sourceRepo: file.source_repo,
      sourcePath: file.source_path,
      extension: file.extension,
      sizeBytes: file.size_bytes,
      sha256: file.sha256,
      category: file.category,
      make: file.make,
      model: file.model,
      ecuId: file.ecu_id,
      fileRole: file.file_role,
      storageMode: file.storage_bucket ? "supabase-storage" : "github-only",
      storageBucket: file.storage_bucket,
      storageObject: file.storage_object,
      sourceUrl: file.source_url,
      downloadUrl: file.download_url,
      sourceRef: file.source_ref,
      sourceCommit: file.source_commit,
      gitBlobSha: file.git_blob_sha,
      isCanonical: file.is_canonical,
      duplicateOfPath: file.duplicate_of_path,
      metadata: file.metadata || {}
    },
    binaryContentReturned: false,
    internetAccess: false
  };
}

async function studioCatalogStatus() {
  const { store, error } = catalogStore();
  if (error) return error;
  const result = await store.studioCatalogStats();
  if (!result.ok) return { ok: false, error: result.reason };
  return {
    ok: true,
    durable: true,
    stats: result.stats,
    readOnly: true,
    binaryStorage: "github-only",
    internetAccess: false
  };
}

const EXECUTORS = Object.freeze({
  dtc_lookup: dtcLookup,
  vin_inspect: vinInspect,
  json_validate: jsonValidate,
  text_encode: textEncode,
  sha256_checksum: sha256Checksum,
  catalog_health: catalogHealth,
  javascript_execute: javascriptExecute,
  typescript_execute: typescriptExecute,
  project_index: projectIndex,
  project_search: projectSearch,
  study_knowledge_search: studyKnowledgeSearch,
  study_source_list: studySourceList,
  studio_skill_menu: studioSkillMenu,
  studio_skill_search: studioSkillSearch,
  studio_skill_get: studioSkillGet,
  studio_ecu_search: studioEcuSearch,
  studio_ecu_get: studioEcuGet,
  studio_catalog_status: studioCatalogStatus
});

function executeTool(name, args) {
  const executor = EXECUTORS[name];
  if (!executor) return { ok: false, error: "tool_not_allowlisted" };
  if (!args || typeof args !== "object" || Array.isArray(args)) return { ok: false, error: "tool_arguments_invalid" };
  try {
    const result = executor(args);
    if (result && typeof result.then === "function") {
      return result.catch(() => ({ ok: false, error: "tool_execution_failed" }));
    }
    return result;
  } catch {
    return { ok: false, error: "tool_execution_failed" };
  }
}

module.exports = {
  TOOL_DEFINITIONS,
  TOOL_POLICIES,
  DTC_CODES,
  toolRequiresApproval,
  executeTool
};
