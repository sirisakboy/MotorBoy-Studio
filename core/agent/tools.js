"use strict";

const crypto = require("node:crypto");
const { executeSandboxedCode } = require("../sandbox/code-runtime");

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
  typescript_execute: Object.freeze({ dataChanging: false, execution: "serverless-isolated-code" })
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

const EXECUTORS = Object.freeze({
  dtc_lookup: dtcLookup,
  vin_inspect: vinInspect,
  json_validate: jsonValidate,
  text_encode: textEncode,
  sha256_checksum: sha256Checksum,
  catalog_health: catalogHealth,
  javascript_execute: javascriptExecute,
  typescript_execute: typescriptExecute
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
