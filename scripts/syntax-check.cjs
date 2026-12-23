#!/usr/bin/env node
"use strict";

// Deterministic syntax gate: runs `node --check` on every handwritten JS/CJS/MJS
// file. Bundles, generated artifacts, vendor sources and third-party Pyodide
// assets are excluded so a missing or generated file can never break the gate.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");

const EXCLUDE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "vendor",
  "pyodide"
]);

// Files produced by build scripts; verifying them separately would mask or
// duplicate generator output rather than check handwritten source.
const EXCLUDE_FILES = new Set([
  path.join("assets", "firebase-cloud.js"),
  path.join("src", "firebase-cloud.js"),
  path.join("assets", "kline-client.js"),
  path.join("src", "kline-client.js"),
  path.join("core", "mascot", "chat-backend.cjs")
]);

const ENCODING_EXTENSIONS = new Set([".js", ".cjs", ".mjs"]);

function walk(directory, out) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(ROOT, absolute).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      walk(absolute, out);
      continue;
    }
    if (!ENCODING_EXTENSIONS.has(path.extname(entry.name))) continue;
    if (EXCLUDE_FILES.has(relative)) continue;
    out.push(absolute);
  }
}

const files = [];
walk(ROOT, files);
files.sort();

let failed = 0;
for (const file of files) {
  const relative = path.relative(ROOT, file);
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: ["ignore", "ignore", "pipe"] });
    process.stdout.write(`ok   ${relative}\n`);
  } catch (error) {
    failed += 1;
    process.stderr.write(`FAIL ${relative}\n`);
    process.stderr.write(`${String(error.stderr || error.message).trim()}\n\n`);
  }
}

process.stdout.write(`Syntax check: ${files.length - failed}/${files.length} files passed\n`);
process.exitCode = failed === 0 ? 0 : 1;
