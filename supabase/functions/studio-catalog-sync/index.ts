// Git -> Supabase catalog sync for MotorBoy Studio.
// Canonical sources:
//   skills: https://github.com/sirisakboy/love-u
//   ECU:    https://github.com/sirisakboy/file (binaries stay in Git)
//
// Deployed as a Supabase Edge Function so it can reach GitHub and PostgREST
// even when the browser/serverless sandbox cannot. No skill script or ECU
// binary is executed. Skill scripts are only counted.

const SKILLS_REPO = "sirisakboy/love-u";
const ECU_REPO = "sirisakboy/file";
const ALLOWED_REPOS = new Set([SKILLS_REPO, ECU_REPO]);
const REF_PATTERN = /^[A-Za-z0-9._/-]{1,200}$/;
const SKILL_BATCH = 10;
const ECU_BATCH = 50;

const COLLECTIONS = [
  { id: "anthropic-cybersecurity", relativeRoot: "Anthropic-Cybersecurity-Skills/skills", domain: "cybersecurity" },
  { id: "claude-code-cybersecurity", relativeRoot: "Claude-Code-CyberSecurity-Skill/skills", domain: "cybersecurity" },
  { id: "studio-skills", relativeRoot: "skills", domain: "general" }
];

const RESTRICTED_SUBDOMAINS = new Set(["red-teaming", "offensive-security", "penetration-testing", "red-team"]);
const DUAL_USE_SUBDOMAINS = new Set([
  "ai-security", "api-security", "blockchain-security", "cloud-security",
  "container-security", "cryptography", "firmware-analysis", "firmware-security",
  "hardware-firmware-security", "identity-access-management",
  "identity-and-access-management", "identity-security", "malware-analysis",
  "mobile-security", "network-security", "ot-ics-security", "ot-security",
  "purple-team", "web-application-security", "wireless-security", "zero-trust",
  "zero-trust-architecture"
]);
const CLAUDE_SUBDOMAINS = {
  "01-recon-osint": "reconnaissance",
  "02-vulnerability-scanner": "vulnerability-management",
  "03-exploit-development": "exploit-development",
  "04-reverse-engineering": "reverse-engineering",
  "05-malware-analysis": "malware-analysis",
  "06-threat-hunting": "threat-hunting",
  "07-incident-response": "incident-response",
  "08-network-security": "network-security",
  "09-web-security": "web-application-security",
  "10-cloud-security": "cloud-security",
  "11-csoc-automation": "security-operations",
  "12-log-analysis": "log-analysis",
  "13-crypto-analysis": "cryptography",
  "14-red-team-ops": "red-teaming",
  "15-blue-team-defense": "blue-team",
  "16-ai-llm-security": "ai-security",
  "17-mobile-security": "mobile-security",
  "18-ot-ics-security": "ot-ics-security",
  "19-grc-compliance": "compliance-governance",
  "20-supply-chain-security": "supply-chain-security",
  "21-threat-intelligence": "threat-intelligence",
  "22-purple-team": "purple-team"
};
const CLAUDE_RESTRICTED = new Set(["03-exploit-development", "14-red-team-ops"]);
const CLAUDE_DUAL_USE = new Set([
  "01-recon-osint", "02-vulnerability-scanner", "04-reverse-engineering",
  "05-malware-analysis", "08-network-security", "09-web-security",
  "10-cloud-security", "16-ai-llm-security", "17-mobile-security",
  "18-ot-ics-security", "20-supply-chain-security", "22-purple-team"
]);
const LOCAL_DUAL_USE = new Set(["motorboy-ecu", "codex"]);
const RESTRICTED_PATTERN = /credential[- ](?:theft|dumping|access)|\bsteal(?:ing)?\b|\bexfiltrat\w*|\bprivilege[- ]escalation\b|\bpersistence\b|\bdefense[- ]evasion\b|\bcommand[- ]and[- ]control\b|\bc2\b|\bphishing simulation\b|\bexploit(?:ing|ation)?\b|\blateral movement\b|\bpass-the-hash\b|\bgolden ticket\b|\brootkit\b|\bbootkit\b|\bkeylogger\b|\bpayload\b|\bbackdoor\b|\bbotnet\b|\bddos\b|\bbrute force\b|\bpassword spraying\b|\bcredential stuffing\b|\babusing\b|\brelaying\b|\breverse shell\b|\bweb shell\b|\bpoisoning\b/i;

const ECU_EXTENSIONS = new Set(["bin", "xdf", "fsd", "log", "rom", "hex", "txt"]);
const ECU_EXCLUDED_TOP_LEVEL = new Set(["TunePro RT", ".git"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function cleanString(value, max = 0) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return max > 0 ? trimmed.slice(0, max) : trimmed;
}

function stripQuotes(value) {
  const text = String(value ?? "").trim();
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return text.slice(1, -1);
  }
  return text;
}

function parseScalar(value) {
  const text = String(value ?? "").trim();
  if (text.startsWith("[") && text.endsWith("]")) {
    const inner = text.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((item) => stripQuotes(item)).filter(Boolean);
  }
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null" || text === "~") return null;
  return stripQuotes(text);
}

function tokenizeYaml(lines) {
  return lines.map((raw) => {
    const expanded = raw.replace(/\t/g, "  ");
    const indent = (expanded.match(/^ */) || [""])[0].length;
    const text = expanded.slice(indent);
    return { indent, text, blank: !text.trim(), comment: text.trimStart().startsWith("#") };
  });
}

function parseYamlSubset(source) {
  const lines = tokenizeYaml(String(source || "").split(/\r?\n/));
  let index = 0;
  function skipIgnorable() {
    while (index < lines.length && (lines[index].blank || lines[index].comment)) index += 1;
  }
  function parseBlock(indent) {
    skipIgnorable();
    if (index >= lines.length || lines[index].indent < indent) return {};
    const isList = lines[index].indent === indent && /^-\s*/.test(lines[index].text);
    const container = isList ? [] : {};
    while (index < lines.length) {
      skipIgnorable();
      if (index >= lines.length) break;
      const line = lines[index];
      if (line.indent < indent) break;
      if (line.indent > indent) { index += 1; continue; }
      if (isList) {
        if (!/^-\s*/.test(line.text)) break;
        container.push(parseScalar(line.text.replace(/^-\s*/, "")));
        index += 1;
        continue;
      }
      if (/^-\s*/.test(line.text)) break;
      const pair = /^([A-Za-z0-9_-]+):(?:\s*(.*))?$/.exec(line.text);
      if (!pair) { index += 1; continue; }
      const key = pair[1];
      const rawValue = pair[2] ?? "";
      index += 1;
      if (rawValue === ">" || rawValue === ">-" || rawValue === "|" || rawValue === "|-") {
        const folded = rawValue.startsWith(">");
        const parts = [];
        while (index < lines.length) {
          const continuation = lines[index];
          if (!continuation.blank && continuation.indent <= indent) break;
          if (!continuation.blank) parts.push(continuation.text.trim());
          else if (!folded) parts.push("");
          index += 1;
        }
        container[key] = folded ? parts.join(" ").replace(/\s+/g, " ").trim() : parts.join("\n").trim();
        continue;
      }
      if (rawValue) { container[key] = parseScalar(rawValue); continue; }
      let lookahead = index;
      while (lookahead < lines.length && (lines[lookahead].blank || lines[lookahead].comment)) lookahead += 1;
      if (lookahead < lines.length && lines[lookahead].indent > indent) {
        container[key] = parseBlock(lines[lookahead].indent);
        index = Math.max(index, lookahead === index ? index : index);
      } else if (
        lookahead < lines.length &&
        lines[lookahead].indent === indent &&
        /^-\s*/.test(lines[lookahead].text)
      ) {
        container[key] = parseBlock(indent);
      } else {
        container[key] = null;
      }
    }
    return container;
  }
  const parsed = parseBlock(0);
  return parsed && !Array.isArray(parsed) ? parsed : {};
}

function parseFrontmatter(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  if (!source.startsWith("---")) return {};
  const end = source.indexOf("\n---", 3);
  if (end < 0) return {};
  return parseYamlSubset(source.slice(3, end));
}

function normalizeTags(value) {
  const values = Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
  const tags = [];
  const seen = new Set();
  for (const item of values) {
    const tag = cleanString(String(item), 100);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 100) break;
  }
  return tags;
}

function metadataFor(frontmatter) {
  return frontmatter.metadata && typeof frontmatter.metadata === "object" && !Array.isArray(frontmatter.metadata)
    ? frontmatter.metadata
    : {};
}

function classifySkill({ collection, slug = "", subdomain = "", name = "", description = "" }) {
  const reasons = [];
  let category = "defensive";
  if (collection === "claude-code-cybersecurity") {
    if (CLAUDE_RESTRICTED.has(slug)) { category = "restricted-reference"; reasons.push(`collection-policy:${slug}`); }
    else if (CLAUDE_DUAL_USE.has(slug)) { category = "dual-use"; reasons.push(`collection-policy:${slug}`); }
    else reasons.push(`collection-policy:${slug || "defensive-default"}`);
  } else if (collection === "studio-skills") {
    if (LOCAL_DUAL_USE.has(String(name).toLowerCase())) { category = "dual-use"; reasons.push("local-skill-policy"); }
    else reasons.push("general-skill-default");
  } else if (RESTRICTED_SUBDOMAINS.has(subdomain) || RESTRICTED_PATTERN.test(`${name} ${description}`)) {
    category = "restricted-reference";
    reasons.push(RESTRICTED_SUBDOMAINS.has(subdomain) ? "restricted-subdomain" : "restricted-keyword");
  } else if (DUAL_USE_SUBDOMAINS.has(subdomain)) {
    category = "dual-use";
    reasons.push("dual-use-subdomain");
  } else {
    reasons.push("defensive-subdomain-default");
  }
  return {
    category,
    riskClass: category === "restricted-reference" ? "restricted_reference" : category === "dual-use" ? "dual_use" : "defensive",
    reason: reasons.join(",").slice(0, 500)
  };
}

function sourceUrl(sourceRepo, sourceCommit, relativePath, raw = false) {
  const repo = String(sourceRepo || "").replace(/\.git$/, "").replace(/\/$/, "");
  const ref = sourceCommit || "main";
  const encoded = String(relativePath).split("/").map((segment) => encodeURIComponent(segment)).join("/");
  return raw
    ? `${repo.replace("github.com", "raw.githubusercontent.com")}/${ref}/${encoded}`
    : `${repo}/blob/${ref}/${encoded}`;
}

function skillDomain(collection, name, frontmatter) {
  const explicit = cleanString(frontmatter.domain, 100);
  if (explicit) return explicit;
  if (collection !== "studio-skills") return "cybersecurity";
  const normalized = String(name).toLowerCase();
  if (normalized === "motorboy-ecu" || normalized === "codex") return "automotive";
  if (normalized === "design-critique") return "design";
  if (normalized === "skill-creator") return "ai-skills";
  if (normalized === "configure-sandbox") return "developer-tools";
  if (normalized === "pool-product-reference") return "developer-tools";
  if (normalized === "system-edition") return "system-administration";
  return "software-engineering";
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(data) {
  return hex(await crypto.subtle.digest("SHA-256", data));
}

async function gitBlobSha(content) {
  const header = new TextEncoder().encode(`blob ${content.length}\0`);
  const combined = new Uint8Array(header.length + content.length);
  combined.set(header, 0);
  combined.set(content, header.length);
  return hex(await crypto.subtle.digest("SHA-1", combined));
}

function readTar(buffer) {
  const entries = [];
  const decoder = new TextDecoder("utf-8");
  let offset = 0;
  function text(start, length) {
    let end = start;
    const limit = Math.min(start + length, buffer.length);
    while (end < limit && buffer[end] !== 0) end += 1;
    return decoder.decode(buffer.subarray(start, end));
  }
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    let empty = true;
    for (const byte of header) if (byte !== 0) { empty = false; break; }
    if (empty) break;
    const name = text(offset, 100);
    const prefix = text(offset + 345, 155);
    const sizeText = text(offset + 124, 12).trim();
    const size = sizeText ? Number.parseInt(sizeText, 8) : 0;
    if (!Number.isFinite(size) || size < 0) throw new Error("Invalid tar entry size");
    const type = String.fromCharCode(header[156] || 48);
    const dataStart = offset + 512;
    if (type === "0" || type === "\0") {
      entries.push({
        path: prefix ? `${prefix}/${name}` : name,
        data: buffer.subarray(dataStart, dataStart + size)
      });
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

async function fetchArchive(repo, ref) {
  if (!ALLOWED_REPOS.has(repo)) throw new Error("repository_not_allowed");
  if (!REF_PATTERN.test(ref)) throw new Error("invalid_ref");
  const headers = { "User-Agent": "motorboy-studio-catalog-sync" };
  const githubToken = Deno.env.get("GITHUB_TOKEN") || "";
  let commit = "";
  try {
    const commitResponse = await fetch(
      `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`,
      {
        headers: {
          ...headers,
          Accept: "application/vnd.github+json",
          ...(githubToken ? { Authorization: `Bearer ${githubToken}` } : {})
        }
      }
    );
    if (commitResponse.ok) {
      const payload = await commitResponse.json();
      if (typeof payload.sha === "string" && /^[0-9a-f]{40}$/i.test(payload.sha)) commit = payload.sha.toLowerCase();
    }
  } catch {
    // The archive remains authoritative if the optional commit lookup fails.
  }
  const response = await fetch(`https://codeload.github.com/${repo}/tar.gz/${ref}`, { headers });
  if (!response.ok) throw new Error(`github_archive_${response.status}`);
  const tarBuffer = new Uint8Array(
    await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
  );
  const rawEntries = readTar(tarBuffer);
  const files = new Map();
  for (const entry of rawEntries) {
    const slash = entry.path.indexOf("/");
    const relative = slash >= 0 ? entry.path.slice(slash + 1) : "";
    if (relative) files.set(relative, entry.data);
  }
  return { commit, files };
}

function directorySet(files) {
  const directories = new Set();
  for (const filePath of files.keys()) {
    const parts = filePath.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      directories.add(parts.slice(0, index).join("/"));
    }
  }
  return directories;
}

function directChildren(root, directories) {
  const prefix = `${root}/`;
  const children = [];
  for (const directory of directories) {
    if (!directory.startsWith(prefix)) continue;
    const remainder = directory.slice(prefix.length);
    if (remainder && !remainder.includes("/")) children.push(directory);
  }
  return children.sort();
}

function detectLicense(directory, frontmatter, files, decoder) {
  const explicit = cleanString(frontmatter.license, 100);
  if (explicit) return explicit;
  const data = files.get(`${directory}/LICENSE.txt`);
  if (!data) return "";
  const text = decoder.decode(data);
  if (/Apache License/i.test(text) && /Version 2\.0/i.test(text)) return "Apache-2.0";
  return cleanString(text.split(/\r?\n/).find(Boolean), 100);
}

async function readSkills(files, { sourceRepo, sourceCommit }) {
  const directories = directorySet(files);
  const decoder = new TextDecoder("utf-8");
  const skills = [];
  for (const collection of COLLECTIONS) {
    const root = collection.relativeRoot;
    if (!directories.has(root)) continue;
    for (const directory of directChildren(root, directories)) {
      const relativePath = `${directory}/SKILL.md`;
      const data = files.get(relativePath);
      if (!data) continue;
      const content = decoder.decode(data).replace(/\u0000/g, "");
      const frontmatter = parseFrontmatter(content);
      const metadata = metadataFor(frontmatter);
      const slug = directory.split("/").pop();
      const name = cleanString(frontmatter.name, 200) || slug;
      const description = cleanString(frontmatter.description, 12000);
      const subdomain = cleanString(
        frontmatter.subdomain || CLAUDE_SUBDOMAINS[slug] || (collection.id === "studio-skills" ? "general" : ""),
        120
      );
      const tags = normalizeTags([
        ...(Array.isArray(frontmatter.tags) ? frontmatter.tags : []),
        ...(Array.isArray(metadata.tags) ? metadata.tags : []),
        collection.id
      ]);
      const classification = classifySkill({ collection: collection.id, slug, subdomain, name, description });
      let scriptCount = 0;
      let referenceCount = 0;
      const prefix = `${directory}/`;
      for (const filePath of files.keys()) {
        if (!filePath.startsWith(prefix)) continue;
        const parts = filePath.split("/");
        if (parts.includes("scripts")) scriptCount += 1;
        if (parts.includes("references") || parts.includes("resources") || parts.includes("examples")) {
          referenceCount += 1;
        }
      }
      const frameworks = {};
      for (const source of [frontmatter, metadata]) {
        for (const [key, value] of Object.entries(source)) {
          if (key === "metadata") continue;
          if (/^(?:mitre|nist|owasp|cis|pci|iso)/i.test(key)) frameworks[key] = value;
        }
      }
      skills.push({
        source_repo: sourceRepo,
        source_path: relativePath,
        source_commit: sourceCommit,
        source_url: sourceUrl(sourceRepo, sourceCommit, relativePath),
        collection: collection.id,
        name,
        description,
        domain: skillDomain(collection.id, name, frontmatter),
        subdomain,
        category: classification.category,
        risk_class: classification.riskClass,
        classification_reason: classification.reason,
        tags,
        version: cleanString(frontmatter.version || metadata.version, 50),
        author: cleanString(frontmatter.author || metadata.author, 200),
        license: detectLicense(directory, frontmatter, files, decoder),
        frameworks,
        content_markdown: content.slice(0, 200000),
        content_sha256: await sha256(new TextEncoder().encode(content)),
        has_scripts: scriptCount > 0,
        script_count: scriptCount,
        reference_count: referenceCount,
        execution_policy: "disabled"
      });
    }
  }
  return skills.sort((a, b) => a.collection.localeCompare(b.collection) || a.name.localeCompare(b.name));
}

function normalizeExtension(fileName) {
  const lower = String(fileName || "").toLowerCase();
  if (/\.bin(?:\s|$)/.test(lower) || (lower.endsWith("bin") && !lower.includes("."))) return "bin";
  const dot = lower.lastIndexOf(".");
  return (dot >= 0 ? lower.slice(dot + 1) : "").slice(0, 30);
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
  for (const [pattern, model] of models) if (pattern.test(text)) return model;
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
  if (!parts.length || ECU_EXCLUDED_TOP_LEVEL.has(parts[0])) return false;
  if (parts.some((part) => part === ".git" || part === "node_modules")) return false;
  const fileName = parts[parts.length - 1] || "";
  return ECU_EXTENSIONS.has(normalizeExtension(fileName));
}

function canonicalSort(a, b) {
  const roleRank = { "stock-rom": 0, definition: 1, datalog: 2, document: 3, "modified-rom": 4, reference: 5, other: 6 };
  return (roleRank[a.file_role] ?? 9) - (roleRank[b.file_role] ?? 9)
    || a.source_path.length - b.source_path.length
    || a.source_path.localeCompare(b.source_path);
}

async function buildEcuInventory(files, { sourceRepo, sourceCommit, sourceRef }) {
  const rows = [];
  const skipped = [];
  const discovered = files.size;
  for (const [relativePath, content] of files) {
    if (!isImportable(relativePath)) { skipped.push(relativePath); continue; }
    const fileName = relativePath.split("/").pop();
    const extension = normalizeExtension(fileName);
    const role = inferRole(relativePath, extension);
    const ecuId = inferEcuId(relativePath);
    const model = inferModel(relativePath);
    const topLevel = relativePath.split("/")[0];
    rows.push({
      source_repo: sourceRepo,
      source_path: relativePath,
      source_ref: sourceRef,
      source_commit: sourceCommit,
      file_name: fileName.slice(0, 500),
      extension,
      size_bytes: content.length,
      sha256: await sha256(content),
      git_blob_sha: await gitBlobSha(content),
      category: categoryFor(extension, role),
      make: "Honda",
      model,
      ecu_id: ecuId,
      file_role: role,
      storage_bucket: null,
      storage_object: null,
      download_url: sourceUrl(sourceRepo, sourceCommit || sourceRef, relativePath, true),
      source_url: sourceUrl(sourceRepo, sourceCommit || sourceRef, relativePath),
      is_present: true,
      metadata: {
        binaryStorage: "github-only",
        binaryCopied: false,
        topLevel,
        sourceRelativePath: relativePath,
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
    summary: {
      discovered,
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

function supabaseConfig() {
  const url = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const key = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  if (!url || !key) throw new Error("supabase_environment_missing");
  return { url, key };
}

async function supabaseRequest(config, path, { method = "GET", body, headers = {} } = {}) {
  const response = await fetch(`${config.url}${path}`, {
    method,
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`supabase_${response.status}:${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function createRun(config, { sourceKind, sourceRepo, sourceRef, stats }) {
  const rows = await supabaseRequest(config, "/rest/v1/studio_import_runs", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: { source_kind: sourceKind, source_repo: sourceRepo, source_ref: sourceRef, status: "running", stats }
  });
  const runId = rows?.[0]?.id;
  if (!runId) throw new Error("import_run_create_failed");
  return runId;
}

async function finishRun(config, runId, { status, stats, error = "" }) {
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
    await supabaseRequest(config, `/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: batch
    });
  }
}

async function archiveMissing(config, rpcName, sourceRepo, sourcePaths) {
  const result = await supabaseRequest(config, `/rest/v1/rpc/${rpcName}`, {
    method: "POST",
    body: { p_source_repo: sourceRepo, p_source_paths: sourcePaths }
  });
  return Number(result) || 0;
}

async function syncSkills({ repo, ref, dryRun, config }) {
  const sourceRepo = `https://github.com/${repo}`;
  const { commit, files } = await fetchArchive(repo, ref);
  const rows = await readSkills(files, { sourceRepo, sourceCommit: commit });
  if (!rows.length) throw new Error("no_skills_found");
  const summary = {
    total: rows.length,
    collections: rows.reduce((counts, row) => {
      counts[row.collection] = (counts[row.collection] || 0) + 1;
      return counts;
    }, {}),
    categories: rows.reduce((counts, row) => {
      counts[row.category] = (counts[row.category] || 0) + 1;
      return counts;
    }, {}),
    contentBytes: rows.reduce((sum, row) => sum + new TextEncoder().encode(row.content_markdown).length, 0),
    executionPolicy: "disabled"
  };
  if (dryRun) return { sourceRepo, sourceRef: ref, sourceCommit: commit, summary, rows: rows.length };
  const runId = await createRun(config, { sourceKind: "skills", sourceRepo, sourceRef: commit || ref, stats: summary });
  try {
    const now = new Date().toISOString();
    await upsertBatches(config, "studio_skills", rows.map((row) => ({
      ...row,
      last_seen_at: now,
      updated_at: now
    })), { batchSize: SKILL_BATCH, onConflict: "source_repo,source_path" });
    const archived = await archiveMissing(config, "mark_missing_studio_skills", sourceRepo, rows.map((row) => row.source_path));
    const stats = { ...summary, archived };
    await finishRun(config, runId, { status: "succeeded", stats });
    return { runId, sourceRepo, sourceRef: ref, sourceCommit: commit, stats };
  } catch (error) {
    await finishRun(config, runId, {
      status: "failed",
      stats: { discovered: rows.length },
      error: error.message || error
    }).catch(() => {});
    throw error;
  }
}

async function syncEcu({ repo, ref, dryRun, config }) {
  const sourceRepo = `https://github.com/${repo}`;
  const { commit, files } = await fetchArchive(repo, ref);
  const inventory = await buildEcuInventory(files, { sourceRepo, sourceCommit: commit, sourceRef: ref });
  if (!inventory.rows.length) throw new Error("no_ecu_files_found");
  if (dryRun) {
    return {
      sourceRepo,
      sourceRef: ref,
      sourceCommit: commit,
      summary: inventory.summary,
      skipped: inventory.skipped
    };
  }
  const runId = await createRun(config, {
    sourceKind: "ecu-files",
    sourceRepo,
    sourceRef: commit || ref,
    stats: inventory.summary
  });
  try {
    const now = new Date().toISOString();
    await upsertBatches(config, "studio_ecu_files", inventory.rows.map((row) => ({
      ...row,
      last_seen_at: now,
      updated_at: now
    })), { batchSize: ECU_BATCH, onConflict: "source_repo,source_path" });
    const archived = await archiveMissing(
      config,
      "mark_missing_studio_ecu_files",
      sourceRepo,
      inventory.rows.map((row) => row.source_path)
    );
    const stats = { ...inventory.summary, archived };
    await finishRun(config, runId, { status: "succeeded", stats });
    return { runId, sourceRepo, sourceRef: ref, sourceCommit: commit, stats, skipped: inventory.skipped };
  } catch (error) {
    await finishRun(config, runId, {
      status: "failed",
      stats: { discovered: inventory.rows.length },
      error: error.message || error
    }).catch(() => {});
    throw error;
  }
}

function tokenMatches(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string" || !expected) return false;
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
}

export async function handle(request) {
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const expectedToken = Deno.env.get("STUDIO_SYNC_TOKEN") || "";
  if (!expectedToken) return json({ ok: false, error: "sync_token_not_configured" }, 503);
  let body;
  try {
    const text = await request.text();
    if (text.length > 32_000) return json({ ok: false, error: "request_too_large" }, 413);
    body = text ? JSON.parse(text) : {};
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  const suppliedToken = request.headers.get("x-sync-token") || body.token;
  if (!tokenMatches(suppliedToken, expectedToken)) return json({ ok: false, error: "unauthorized" }, 401);
  const action = typeof body.action === "string" ? body.action : "sync";
  if (!["sync", "skills", "ecu", "status"].includes(action)) {
    return json({ ok: false, error: "invalid_action" }, 400);
  }
  const dryRun = body.dryRun === true;
  const skillsRepo = typeof body.skillsRepo === "string" ? body.skillsRepo : SKILLS_REPO;
  const ecuRepo = typeof body.ecuRepo === "string" ? body.ecuRepo : ECU_REPO;
  const skillsRef = typeof body.skillsRef === "string" ? body.skillsRef : "main";
  const ecuRef = typeof body.ecuRef === "string" ? body.ecuRef : "main";
  if (!ALLOWED_REPOS.has(skillsRepo) || !ALLOWED_REPOS.has(ecuRepo)) {
    return json({ ok: false, error: "repository_not_allowed" }, 403);
  }
  if (!REF_PATTERN.test(skillsRef) || !REF_PATTERN.test(ecuRef)) {
    return json({ ok: false, error: "invalid_ref" }, 400);
  }
  try {
    const config = supabaseConfig();
    if (action === "status") {
      const stats = await supabaseRequest(config, "/rest/v1/rpc/studio_catalog_stats", {
        method: "POST",
        body: {}
      });
      return json({ ok: true, action, stats });
    }
    const result = { ok: true, action, dryRun };
    if (action === "skills" || action === "sync") {
      result.skills = await syncSkills({ repo: skillsRepo, ref: skillsRef, dryRun, config });
    }
    if (action === "ecu" || action === "sync") {
      result.ecu = await syncEcu({ repo: ecuRepo, ref: ecuRef, dryRun, config });
    }
    return json(result);
  } catch (error) {
    return json({ ok: false, action, error: String(error.message || error).slice(0, 800) }, 500);
  }
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve(handle);
}

export {
  parseFrontmatter,
  classifySkill,
  readTar,
  readSkills,
  buildEcuInventory,
  sourceUrl
};