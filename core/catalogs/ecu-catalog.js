"use strict";

// Repository-backed ECU file inventory. The Git repository remains the binary
// source of truth; Studio stores only metadata, hashes and provenance.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { sourceUrl } = require("./skill-catalog");

const IMPORTABLE_EXTENSIONS = new Set(["bin", "xdf", "fsd", "log", "rom", "hex", "txt"]);
const EXCLUDED_TOP_LEVEL = new Set(["TunePro RT", ".git"]);

function normalizeExtension(fileName) {
  const lower = String(fileName || "").toLowerCase();
  if (/\.bin(?:\s|$)/.test(lower) || (lower.endsWith("bin") && !path.extname(lower))) return "bin";
  const extension = path.extname(lower).replace(/^\./, "");
  return extension.slice(0, 30);
}

function inferEcuId(relativePath) {
  const match = /\b(?:38770|38700)-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)?\b/i.exec(relativePath);
  return match ? match[0].toUpperCase() : "";
}

function inferModel(relativePath) {
  const text = String(relativePath || "").toLowerCase();
  const models = [
    [/cbr\s*1000\s*rr|cbr1000rr/, "CBR1000RR"],
    [/cbr\s*500\s*r|cbr500r|mgz|mjw/, "CBR500R"],
    [/cbr\s*300\s*r|cbr300|k33/, "CBR300R"],
    [/cbr\s*250\s*r|cbr250|kyj/, "CBR250R"],
    [/cbr\s*150\s*r|cbr150|k45|k94|kpp/, "CBR150R"],
    [/cb\s*150\s*r|cb150r/, "CB150R"],
    [/ct\s*125|ct125|k2e/, "CT125"],
    [/monkey|มั้งกี้|k0f-t01/, "Monkey125"],
    [/z125m|z125/, "Z125M"],
    [/crf\s*110|crf110|kyk/, "CRF110F"],
    [/crf\s*450|crf450|mke|men|ekcj/, "CRF450R"],
    [/msx\s*125|msx125|k26|grom/, "MSX125"],
    [/scoopy|สกูปปี้|k16/, "Scoopy i"],
    [/click\s*110|click110|kvb/, "Click110"],
    [/spacy|kzl/, "Spacy i"],
    [/zoomer|k20-t01/, "Zoomer-X"],
    [/forza\s*300|forza300/, "Forza300"],
    [/super\s*cub|supercup|super cup|kzv-a61/, "Super Cub"],
    [/dream|ดรีม|k1m|kzv-t03/, "Dream110i"],
    [/wave\s*125|wave125|k73|kyz/, "Wave125i"],
    [/wave\s*110|wave110|k03|k58|kww|kyj/, "Wave110i"],
    [/110i|110 led/, "Wave110i"]
  ];
  for (const [pattern, model] of models) {
    if (pattern.test(text)) return model;
  }
  return "";
}

function inferRole(relativePath, extension) {
  if (["xdf", "fsd", "hex"].includes(extension)) return "definition";
  if (extension === "log") return "datalog";
  if (extension === "txt") return "document";
  if (extension !== "bin" && extension !== "rom") return "reference";

  const text = String(relativePath || "").toLowerCase();
  if (/remap|modified|ไฟล์ โม|tune|ปรับ|แต่ง/.test(text)) return "modified-rom";
  if (/ไฟล์เดิมโรงงาน|original|\bstock\b|\bori\b|\bstd\b|โรงงาน/.test(text)) return "stock-rom";
  if (text.startsWith("2021 s6/")) return "stock-rom";
  return "reference";
}

function categoryFor(extension, role) {
  if (extension === "xdf" || extension === "fsd" || extension === "hex") return "definition";
  if (extension === "log") return "datalog";
  if (extension === "txt") return "document";
  if (extension === "bin" || extension === "rom") return "rom";
  return role === "definition" ? "definition" : "other";
}

function isImportable(relativePath) {
  const parts = String(relativePath || "").split("/");
  if (!parts.length || EXCLUDED_TOP_LEVEL.has(parts[0])) return false;
  if (parts.some((part) => part === ".git" || part === "node_modules")) return false;
  const fileName = parts[parts.length - 1] || "";
  const extension = normalizeExtension(fileName);
  if (IMPORTABLE_EXTENSIONS.has(extension)) return true;
  return false;
}

function walkFiles(directory, relative = "") {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(absolute, childRelative));
    else if (entry.isFile()) files.push({ absolute, relativePath: childRelative });
  }
  return files;
}

function gitBlobSha(content) {
  return crypto.createHash("sha1")
    .update(Buffer.from(`blob ${content.length}\0`, "utf8"))
    .update(content)
    .digest("hex");
}

function canonicalSort(a, b) {
  const roleRank = { "stock-rom": 0, definition: 1, datalog: 2, document: 3, "modified-rom": 4, reference: 5, other: 6 };
  return (roleRank[a.file_role] ?? 9) - (roleRank[b.file_role] ?? 9)
    || a.source_path.length - b.source_path.length
    || a.source_path.localeCompare(b.source_path);
}

function buildEcuInventory(sourceRoot, {
  sourceRepo = "https://github.com/sirisakboy/file",
  sourceCommit = "",
  sourceRef = "main"
} = {}) {
  const root = path.resolve(sourceRoot);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`ECU source directory not found: ${sourceRoot}`);
  }
  const discovered = walkFiles(root);
  const rows = [];
  const skipped = [];

  for (const file of discovered) {
    if (!isImportable(file.relativePath)) {
      skipped.push(file.relativePath);
      continue;
    }
    const content = fs.readFileSync(file.absolute);
    const fileName = path.basename(file.relativePath);
    const extension = normalizeExtension(fileName);
    const role = inferRole(file.relativePath, extension);
    const ecuId = inferEcuId(file.relativePath);
    const model = inferModel(file.relativePath);
    const sha256 = crypto.createHash("sha256").update(content).digest("hex");
    const topLevel = file.relativePath.split("/")[0];
    rows.push({
      source_repo: sourceRepo,
      source_path: file.relativePath,
      source_ref: sourceRef,
      source_commit: sourceCommit,
      file_name: fileName.slice(0, 500),
      extension,
      size_bytes: content.length,
      sha256,
      git_blob_sha: gitBlobSha(content),
      category: categoryFor(extension, role),
      make: "Honda",
      model,
      ecu_id: ecuId,
      file_role: role,
      storage_bucket: null,
      storage_object: null,
      download_url: sourceUrl(sourceRepo, sourceCommit || sourceRef, file.relativePath, true),
      source_url: sourceUrl(sourceRepo, sourceCommit || sourceRef, file.relativePath),
      is_present: true,
      metadata: {
        binaryStorage: "github-only",
        binaryCopied: false,
        topLevel,
        sourceRelativePath: file.relativePath,
        roleInference: role === "reference" ? "unclassified" : "path-rule",
        modelInference: model ? "path-rule" : "unknown"
      }
    });
  }

  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.sha256)) groups.set(row.sha256, []);
    groups.get(row.sha256).push(row);
  }
  let duplicateGroups = 0;
  let duplicateFiles = 0;
  let redundantBytes = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    duplicateGroups += 1;
    duplicateFiles += group.length;
    group.sort(canonicalSort);
    const canonical = group[0];
    redundantBytes += group.slice(1).reduce((sum, row) => sum + row.size_bytes, 0);
    for (const row of group) {
      row.metadata.duplicateGroupSize = group.length;
      row.metadata.canonicalSourcePath = canonical.source_path;
      row.is_canonical = row === canonical;
      row.duplicate_of_path = row === canonical ? "" : canonical.source_path;
    }
  }
  for (const row of rows) {
    if (!Object.hasOwn(row, "is_canonical")) row.is_canonical = true;
    if (!Object.hasOwn(row, "duplicate_of_path")) row.duplicate_of_path = "";
  }

  rows.sort((a, b) => a.source_path.localeCompare(b.source_path));
  return {
    rows,
    skipped,
    duplicateGroups: [...groups.values()].filter((group) => group.length > 1).map((group) => group.map((row) => row.source_path)),
    summary: {
      discovered: discovered.length,
      imported: rows.length,
      skipped: skipped.length,
      bytes: rows.reduce((sum, row) => sum + row.size_bytes, 0),
      uniqueContent: groups.size,
      duplicateGroups,
      duplicateFiles,
      redundantBytes,
      uniqueBytes: rows.reduce((sum, row) => sum + row.size_bytes, 0) - redundantBytes,
      categories: rows.reduce((counts, row) => {
        counts[row.category] = (counts[row.category] || 0) + 1;
        return counts;
      }, {}),
      roles: rows.reduce((counts, row) => {
        counts[row.file_role] = (counts[row.file_role] || 0) + 1;
        return counts;
      }, {}),
      storageMode: "github-only",
      binaryCopiesCreated: 0
    }
  };
}

module.exports = {
  normalizeExtension,
  inferEcuId,
  inferModel,
  inferRole,
  isImportable,
  buildEcuInventory
};