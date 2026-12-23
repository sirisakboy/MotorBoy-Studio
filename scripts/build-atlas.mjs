#!/usr/bin/env node

// Build the non-sensitive file/storage-key portion of Project Atlas.
// Only paths, sizes, and public browser storage keys are recorded.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ATLAS_PATH = path.join(ROOT, "atlas", "project-index.json");
const SKIP_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".nuxt",
  ".output",
  ".parcel-cache",
  ".svelte-kit",
  ".turbo",
  ".venv",
  ".vercel",
  ".arena",
  ".cache",
  ".tmp",
  ".local",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  ".tox",
  "__pycache__",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "target"
]);
const SKIP_FILES = new Set([".env", ".env.local", ".env.production", ".env.development", ".git"]);

function shouldSkipFile(name) {
  return SKIP_FILES.has(name) || (/^\.env\..+/.test(name) && name !== ".env.example");
}

function walk(directory, output = []) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) walk(absolute, output);
      continue;
    }
    if (!entry.isFile() || shouldSkipFile(entry.name)) continue;
    const relative = path.relative(ROOT, absolute).split(path.sep).join("/");
    const stat = fs.statSync(absolute);
    output.push({
      path: relative,
      bytes: stat.size,
      extension: path.extname(entry.name).replace(/^\./, "").toLowerCase() || "none"
    });
  }
  return output;
}

function discoverStorageKeys(files) {
  const found = new Map();
  for (const file of files) {
    if (!/^assets\/.*\.js$/.test(file.path)) continue;
    const source = fs.readFileSync(path.join(ROOT, file.path), "utf8");
    for (const match of source.matchAll(/motorboy\.studio\.[A-Za-z0-9_.-]+/g)) {
      const key = match[0];
      if (!found.has(key)) found.set(key, new Set());
      found.get(key).add(file.path);
    }
  }
  return [...found.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, owners]) => ({ key, owners: [...owners].sort() }));
}

const manifest = JSON.parse(fs.readFileSync(ATLAS_PATH, "utf8"));
const files = walk(ROOT).sort((left, right) => left.path.localeCompare(right.path));
const storageKeys = discoverStorageKeys(files);
manifest.inventory = {
  generatedBy: "scripts/build-atlas.mjs",
  mode: "curated-metadata-plus-file-and-storage-inventory",
  privacy: "Paths, byte sizes, and public browser storage keys only; no file contents, browser memory contents, environment values, or credentials.",
  files,
  storageKeys
};
fs.writeFileSync(ATLAS_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Project Atlas inventory: ${files.length} files, ${storageKeys.length} browser storage keys`);
