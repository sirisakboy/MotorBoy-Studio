const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "..");
const EDGE_SOURCE = path.join(ROOT, "supabase/functions/studio-catalog-sync/index.ts");

const edgeModule = (async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "motorboy-edge-parser-"));
  const target = path.join(directory, "index.mjs");
  fs.copyFileSync(EDGE_SOURCE, target);
  return import(pathToFileURL(target).href);
})();

function tarEntry(entryPath, data, { prefix = "", type = "0" } = {}) {
  const content = Buffer.isBuffer(data) ? data : Buffer.from(data || "", "utf8");
  const header = Buffer.alloc(512);
  header.write(entryPath, 0, 100, "utf8");
  header.write("0000644\0", 100, 8, "ascii");
  header.write("0000000\0", 108, 8, "ascii");
  header.write("0000000\0", 116, 8, "ascii");
  header.write(`${content.length.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
  header.write("00000000000\0", 136, 12, "ascii");
  header.fill(0x20, 148, 156);
  header.write(type, 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  if (prefix) header.write(prefix, 345, 155, "utf8");
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  const padding = Buffer.alloc((512 - (content.length % 512)) % 512);
  return Buffer.concat([header, content, padding]);
}

function tarArchive(entries) {
  return Buffer.concat([...entries, Buffer.alloc(1024)]);
}

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function gitBlobSha(data) {
  return crypto.createHash("sha1")
    .update(Buffer.from(`blob ${data.length}\0`, "utf8"))
    .update(data)
    .digest("hex");
}

test("edge tar reader handles files, directories, and ustar prefixes", async () => {
  const { readTar } = await edgeModule;
  const longPrefix = "a".repeat(80);
  const longName = `${"b".repeat(80)}.txt`;
  const archive = tarArchive([
    tarEntry("plain.txt", "hello"),
    tarEntry("folder", "", { type: "5" }),
    tarEntry(longName, "long", { prefix: longPrefix })
  ]);
  const entries = readTar(new Uint8Array(archive));
  assert.deepEqual(entries.map((entry) => entry.path), [
    "plain.txt",
    `${longPrefix}/${longName}`
  ]);
  assert.equal(Buffer.from(entries[0].data).toString("utf8"), "hello");
  assert.equal(Buffer.from(entries[1].data).toString("utf8"), "long");
});

test("edge skill parser preserves classification, hashes, and script/reference inventory", async () => {
  const { readSkills, classifySkill } = await edgeModule;
  const skill = [
    "---",
    "name: test-skill",
    "description: Analyze malware safely in a lab.",
    "subdomain: malware-analysis",
    "version: 1.2.0",
    "tags: [lab, defensive]",
    "---",
    "",
    "# Test skill",
    "",
    "Reference only."
  ].join("\n");
  const files = new Map([
    ["Anthropic-Cybersecurity-Skills/skills/test-skill/SKILL.md", new TextEncoder().encode(skill)],
    ["Anthropic-Cybersecurity-Skills/skills/test-skill/scripts/run.sh", new TextEncoder().encode("echo no")],
    ["Anthropic-Cybersecurity-Skills/skills/test-skill/references/guide.md", new TextEncoder().encode("guide")]
  ]);
  const rows = await readSkills(files, {
    sourceRepo: "https://github.com/sirisakboy/love-u",
    sourceCommit: "a".repeat(40)
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "test-skill");
  assert.equal(rows[0].category, "dual-use");
  assert.equal(rows[0].risk_class, "dual_use");
  assert.equal(rows[0].script_count, 1);
  assert.equal(rows[0].reference_count, 1);
  assert.equal(rows[0].content_sha256, sha256(Buffer.from(skill, "utf8")));
  assert.equal(rows[0].execution_policy, "disabled");
  assert.match(rows[0].source_url, /Anthropic-Cybersecurity-Skills\/skills\/test-skill\/SKILL\.md$/);
  assert.deepEqual(classifySkill({
    collection: "anthropic-cybersecurity",
    subdomain: "malware-analysis",
    name: "test-skill",
    description: "Analyze malware"
  }).category, "dual-use");
});

test("edge ECU inventory deduplicates by SHA-256 and keeps Git-only provenance", async () => {
  const { buildEcuInventory } = await edgeModule;
  const rom = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
  const xdf = new TextEncoder().encode("<XDFFORMAT>");
  const files = new Map([
    ["2021 S6/38770-K0F-T01.bin", rom],
    ["copy/38770-K0F-T01-copy.bin", rom],
    ["2021 S6/38770-K0F-T01.xdf", xdf]
  ]);
  const inventory = await buildEcuInventory(files, {
    sourceRepo: "https://github.com/sirisakboy/file",
    sourceCommit: "b".repeat(40),
    sourceRef: "main"
  });
  assert.equal(inventory.summary.discovered, 3);
  assert.equal(inventory.summary.imported, 3);
  assert.equal(inventory.summary.uniqueContent, 2);
  assert.equal(inventory.summary.duplicateGroups, 1);
  assert.equal(inventory.summary.duplicateFiles, 2);
  assert.equal(inventory.summary.binaryCopiesCreated, 0);
  const canonical = inventory.rows.find((row) => row.source_path === "2021 S6/38770-K0F-T01.bin");
  const duplicate = inventory.rows.find((row) => row.source_path === "copy/38770-K0F-T01-copy.bin");
  const definition = inventory.rows.find((row) => row.extension === "xdf");
  assert.equal(canonical.is_canonical, true);
  assert.equal(canonical.file_role, "stock-rom");
  assert.equal(canonical.ecu_id, "38770-K0F-T01");
  assert.equal(canonical.sha256, sha256(rom));
  assert.equal(canonical.git_blob_sha, gitBlobSha(rom));
  assert.equal(duplicate.is_canonical, false);
  assert.equal(duplicate.duplicate_of_path, "2021 S6/38770-K0F-T01.bin");
  assert.equal(definition.category, "definition");
  assert.equal(definition.file_role, "definition");
  assert.equal(definition.make, "Honda");
  assert.equal(definition.model, "Monkey125");
  assert.equal(definition.storage_bucket, null);
  assert.match(definition.download_url, /^https:\/\/raw\.githubusercontent\.com\//);
});