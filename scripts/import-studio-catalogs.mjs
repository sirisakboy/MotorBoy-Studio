#!/usr/bin/env node

/**
 * Import skill references and a repository-backed ECU catalogue into Studio.
 *
 * Safety/storage model:
 * - Skill scripts are inventoried but never copied or executed.
 * - ECU binaries remain in their canonical Git repository. Postgres receives
 *   metadata, SHA-256/Git blob hashes, provenance, and duplicate links only.
 * - Repository deletions are archived with is_present=false on the next sync.
 * - Use --dry-run to inspect counts before any Supabase write.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { readSkills, summarizeSkills } = require("../core/catalogs/skill-catalog.js");
const { buildEcuInventory } = require("../core/catalogs/ecu-catalog.js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SKILLS_REPO = "https://github.com/sirisakboy/love-u";
const DEFAULT_ECU_REPO = "https://github.com/sirisakboy/file";
const REQUEST_TIMEOUT_MS = 60_000;

function parseArgs(argv) {
  const args = {
    dryRun: false,
    metadataOnly: false,
    skipSkills: false,
    skipEcu: false,
    skillsSource: "",
    ecuSource: "",
    skillsRepo: DEFAULT_SKILLS_REPO,
    ecuRepo: DEFAULT_ECU_REPO,
    skillsRef: "main",
    ecuRef: "main",
    skillsCommit: "",
    ecuCommit: "",
    output: ""
  };
  const valueFor = (index, name) => {
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === "--dry-run") args.dryRun = true;
    else if (value === "--metadata-only") args.metadataOnly = true;
    else if (value === "--skip-skills") args.skipSkills = true;
    else if (value === "--skip-ecu") args.skipEcu = true;
    else if (value === "--source" || value === "--skills-source") args.skillsSource = valueFor(i, value) && argv[++i];
    else if (value === "--ecu-source") args.ecuSource = valueFor(i, value) && argv[++i];
    else if (value === "--skills-repo") args.skillsRepo = valueFor(i, value) && argv[++i];
    else if (value === "--ecu-repo") args.ecuRepo = valueFor(i, value) && argv[++i];
    else if (value === "--skills-ref") args.skillsRef = valueFor(i, value) && argv[++i];
    else if (value === "--ecu-ref") args.ecuRef = valueFor(i, value) && argv[++i];
    else if (value === "--skills-commit") args.skillsCommit = valueFor(i, value) && argv[++i];
    else if (value === "--ecu-commit") args.ecuCommit = valueFor(i, value) && argv[++i];
    else if (value === "--output") args.output = valueFor(i, value) && argv[++i];
    else if (value === "--help") args.help = true;
    else throw new Error(`Unknown argument: ${value}`);
  }
  return args;
}

function gitValue(sourceRoot, args) {
  try {
    return execFileSync("git", ["-C", sourceRoot, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return "";
  }
}

function sourceIdentity(sourceRoot, explicitCommit, fallbackRef) {
  return {
    commit: explicitCommit || gitValue(sourceRoot, ["rev-parse", "HEAD"]),
    ref: fallbackRef || gitValue(sourceRoot, ["rev-parse", "--abbrev-ref", "HEAD"]) || "main"
  };
}

function supabaseConfig() {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  if (!/^https:\/\//.test(url)) throw new Error("SUPABASE_URL must be an HTTPS URL");
  return { url, key };
}

async function supabaseRequest(config, requestPath, {
  method = "GET",
  body,
  headers = {},
  timeoutMs = REQUEST_TIMEOUT_MS
} = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("timeout"), timeoutMs);
  let response;
  try {
    response = await fetch(`${config.url}${requestPath}`, {
      method,
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  const text = await response.text();
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`Supabase redirect blocked (${response.status})`);
  }
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

async function createImportRun(config, { sourceKind, sourceRepo, sourceRef, stats }) {
  const rows = await supabaseRequest(config, "/rest/v1/studio_import_runs", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      source_kind: sourceKind,
      source_repo: sourceRepo,
      source_ref: sourceRef,
      status: "running",
      stats
    }
  });
  const runId = rows?.[0]?.id;
  if (!runId) throw new Error("Could not create import run");
  return runId;
}

async function finishImportRun(config, runId, { status, stats, error = "" }) {
  await supabaseRequest(config, `/rest/v1/studio_import_runs?id=eq.${encodeURIComponent(runId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: {
      status,
      stats,
      error: error ? String(error).slice(0, 1000) : null,
      finished_at: new Date().toISOString()
    }
  });
}

async function upsertBatches(config, table, rows, { batchSize, onConflict }) {
  for (let index = 0; index < rows.length; index += batchSize) {
    const batch = rows.slice(index, index + batchSize);
    await supabaseRequest(
      config,
      `/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`,
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: batch
      }
    );
    process.stdout.write(`\r${table}: ${Math.min(index + batch.length, rows.length)}/${rows.length}`);
  }
  if (rows.length) process.stdout.write("\n");
}

async function archiveMissing(config, rpcName, sourceRepo, sourcePaths) {
  const result = await supabaseRequest(config, `/rest/v1/rpc/${rpcName}`, {
    method: "POST",
    body: {
      p_source_repo: sourceRepo,
      p_source_paths: sourcePaths
    }
  });
  return Number(result) || 0;
}

async function importSkillRows(config, rows, summary, { metadataOnly }) {
  const runId = await createImportRun(config, {
    sourceKind: "skills",
    sourceRepo: rows[0]?.source_repo || DEFAULT_SKILLS_REPO,
    sourceRef: rows[0]?.source_commit || "main",
    stats: { discovered: rows.length, summary }
  });
  try {
    const now = new Date().toISOString();
    const payload = rows.map((row) => ({
      ...row,
      content_markdown: metadataOnly ? "" : row.content_markdown,
      last_seen_at: now,
      updated_at: now
    }));
    await upsertBatches(config, "studio_skills", payload, {
      batchSize: 10,
      onConflict: "source_repo,source_path"
    });
    const archived = await archiveMissing(
      config,
      "mark_missing_studio_skills",
      rows[0].source_repo,
      rows.map((row) => row.source_path)
    );
    const stats = { ...summary, metadataOnly, archived };
    await finishImportRun(config, runId, { status: "succeeded", stats });
    return { runId, stats };
  } catch (error) {
    await finishImportRun(config, runId, {
      status: "failed",
      stats: { discovered: rows.length },
      error: error.message || error
    }).catch(() => {});
    throw error;
  }
}

async function importEcuRows(config, rows, summary) {
  const runId = await createImportRun(config, {
    sourceKind: "ecu-files",
    sourceRepo: rows[0]?.source_repo || DEFAULT_ECU_REPO,
    sourceRef: rows[0]?.source_commit || "main",
    stats: { discovered: rows.length, summary }
  });
  try {
    const now = new Date().toISOString();
    const payload = rows.map((row) => ({ ...row, last_seen_at: now, updated_at: now }));
    await upsertBatches(config, "studio_ecu_files", payload, {
      batchSize: 50,
      onConflict: "source_repo,source_path"
    });
    const archived = await archiveMissing(
      config,
      "mark_missing_studio_ecu_files",
      rows[0].source_repo,
      rows.map((row) => row.source_path)
    );
    const stats = { ...summary, archived };
    await finishImportRun(config, runId, { status: "succeeded", stats });
    return { runId, stats };
  } catch (error) {
    await finishImportRun(config, runId, {
      status: "failed",
      stats: { discovered: rows.length },
      error: error.message || error
    }).catch(() => {});
    throw error;
  }
}

function usage() {
  return [
    "Usage:",
    "  node scripts/import-studio-catalogs.mjs --skills-source /path/to/love-u [options]",
    "  node scripts/import-studio-catalogs.mjs --ecu-source /path/to/file [options]",
    "",
    "Options:",
    "  --dry-run                 inspect without writing to Supabase",
    "  --metadata-only           omit skill markdown bodies (hashes are retained)",
    "  --skills-repo URL         canonical skill Git repository",
    "  --ecu-repo URL            canonical ECU Git repository",
    "  --skills-ref REF          skill branch/ref label",
    "  --ecu-ref REF             ECU branch/ref label",
    "  --skills-commit SHA       immutable skill commit",
    "  --ecu-commit SHA          immutable ECU commit",
    "  --output FILE             write the dry-run inventory as JSON",
    "  --skip-skills / --skip-ecu"
  ].join("\n");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log(usage());
      process.exit(0);
    }
    if (!args.skillsSource && !args.ecuSource) {
      console.log(usage());
      process.exit(1);
    }
    if (args.skillsSource && args.skipSkills) throw new Error("Use either --skills-source or --skip-skills");
    if (args.ecuSource && args.skipEcu) throw new Error("Use either --ecu-source or --skip-ecu");

    const output = { generatedAt: new Date().toISOString(), dryRun: args.dryRun };
    let skillRows = [];
    let ecuRows = [];

    if (args.skillsSource && !args.skipSkills) {
      const sourceRoot = path.resolve(args.skillsSource);
      const identity = sourceIdentity(sourceRoot, args.skillsCommit, args.skillsRef);
      skillRows = readSkills(sourceRoot, {
        sourceRepo: args.skillsRepo,
        sourceCommit: identity.commit
      });
      if (!skillRows.length) throw new Error("No SKILL.md files found in the skill source");
      output.skills = {
        sourceRepo: args.skillsRepo,
        sourceRef: identity.ref,
        sourceCommit: identity.commit,
        summary: summarizeSkills(skillRows)
      };
      console.log(`Skills: ${JSON.stringify(output.skills.summary, null, 2)}`);
    }

    if (args.ecuSource && !args.skipEcu) {
      const sourceRoot = path.resolve(args.ecuSource);
      const identity = sourceIdentity(sourceRoot, args.ecuCommit, args.ecuRef);
      const inventory = buildEcuInventory(sourceRoot, {
        sourceRepo: args.ecuRepo,
        sourceRef: identity.ref,
        sourceCommit: identity.commit
      });
      ecuRows = inventory.rows;
      if (!ecuRows.length) throw new Error("No supported ECU files found in the ECU source");
      output.ecu = {
        sourceRepo: args.ecuRepo,
        sourceRef: identity.ref,
        sourceCommit: identity.commit,
        summary: inventory.summary,
        skipped: inventory.skipped,
        duplicateGroups: inventory.duplicateGroups
      };
      console.log(`ECU: ${JSON.stringify(inventory.summary, null, 2)}`);
    }

    if (args.output) {
      const outputPath = path.resolve(args.output);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`);
      console.log(`Inventory written to ${outputPath}`);
    }

    if (!args.dryRun) {
      const config = supabaseConfig();
      if (skillRows.length) {
        const result = await importSkillRows(config, skillRows, output.skills.summary, {
          metadataOnly: args.metadataOnly
        });
        console.log(`Skill import run ${result.runId} succeeded`);
      }
      if (ecuRows.length) {
        const result = await importEcuRows(config, ecuRows, output.ecu.summary);
        console.log(`ECU import run ${result.runId} succeeded`);
      }
    }
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
}

export {
  parseArgs,
  readSkills,
  summarizeSkills,
  buildEcuInventory,
  importSkillRows,
  importEcuRows
};

// Keep the repository root referenced in stack traces and source maps.
void ROOT;