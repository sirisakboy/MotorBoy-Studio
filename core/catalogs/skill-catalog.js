"use strict";

// Read-only skill catalogue importer. It parses SKILL.md metadata/content and
// never loads, copies, or executes skill scripts.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const COLLECTIONS = Object.freeze([
  Object.freeze({
    id: "anthropic-cybersecurity",
    relativeRoot: "Anthropic-Cybersecurity-Skills/skills",
    domain: "cybersecurity"
  }),
  Object.freeze({
    id: "claude-code-cybersecurity",
    relativeRoot: "Claude-Code-CyberSecurity-Skill/skills",
    domain: "cybersecurity"
  }),
  Object.freeze({
    id: "studio-skills",
    relativeRoot: "skills",
    domain: "general"
  })
]);

const RESTRICTED_SUBDOMAINS = new Set([
  "red-teaming",
  "offensive-security",
  "penetration-testing",
  "red-team"
]);

const DUAL_USE_SUBDOMAINS = new Set([
  "ai-security",
  "api-security",
  "blockchain-security",
  "cloud-security",
  "container-security",
  "cryptography",
  "firmware-analysis",
  "firmware-security",
  "hardware-firmware-security",
  "identity-access-management",
  "identity-and-access-management",
  "identity-security",
  "malware-analysis",
  "mobile-security",
  "network-security",
  "ot-ics-security",
  "ot-security",
  "purple-team",
  "web-application-security",
  "wireless-security",
  "zero-trust",
  "zero-trust-architecture"
]);

const CLAUDE_SUBDOMAINS = Object.freeze({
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
});

const CLAUDE_RESTRICTED = new Set(["03-exploit-development", "14-red-team-ops"]);
const CLAUDE_DUAL_USE = new Set([
  "01-recon-osint",
  "02-vulnerability-scanner",
  "04-reverse-engineering",
  "05-malware-analysis",
  "08-network-security",
  "09-web-security",
  "10-cloud-security",
  "16-ai-llm-security",
  "17-mobile-security",
  "18-ot-ics-security",
  "20-supply-chain-security",
  "22-purple-team"
]);

const LOCAL_DUAL_USE = new Set(["motorboy-ecu", "codex"]);

const RESTRICTED_PATTERN = /credential[- ](?:theft|dumping|access)|\bsteal(?:ing)?\b|\bexfiltrat\w*|\bprivilege[- ]escalation\b|\bpersistence\b|\bdefense[- ]evasion\b|\bcommand[- ]and[- ]control\b|\bc2\b|\bphishing simulation\b|\bexploit(?:ing|ation)?\b|\blateral movement\b|\bpass-the-hash\b|\bgolden ticket\b|\brootkit\b|\bbootkit\b|\bkeylogger\b|\bpayload\b|\bbackdoor\b|\bbotnet\b|\bddos\b|\bbrute force\b|\bpassword spraying\b|\bcredential stuffing\b|\babusing\b|\brelaying\b|\breverse shell\b|\bweb shell\b|\bpoisoning\b/i;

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
    if ((first === "\"" && last === "\"") || (first === "'" && last === "'")) {
      return text.slice(1, -1);
    }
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
    return {
      indent,
      text,
      blank: !text.trim(),
      comment: text.trimStart().startsWith("#")
    };
  });
}

// Small YAML subset parser for skill frontmatter: mappings, lists, quoted
// scalars, inline lists, and folded/literal blocks. It intentionally does not
// evaluate tags, aliases, or any other executable YAML feature.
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
      if (line.indent > indent) {
        index += 1;
        continue;
      }
      if (isList) {
        if (!/^-\s*/.test(line.text)) break;
        container.push(parseScalar(line.text.replace(/^-\s*/, "")));
        index += 1;
        continue;
      }
      if (/^-\s*/.test(line.text)) break;
      const pair = /^([A-Za-z0-9_-]+):(?:\s*(.*))?$/.exec(line.text);
      if (!pair) {
        index += 1;
        continue;
      }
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
      if (rawValue) {
        container[key] = parseScalar(rawValue);
        continue;
      }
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
    if (CLAUDE_RESTRICTED.has(slug)) {
      category = "restricted-reference";
      reasons.push(`collection-policy:${slug}`);
    } else if (CLAUDE_DUAL_USE.has(slug)) {
      category = "dual-use";
      reasons.push(`collection-policy:${slug}`);
    } else {
      reasons.push(`collection-policy:${slug || "defensive-default"}`);
    }
  } else if (collection === "studio-skills") {
    if (LOCAL_DUAL_USE.has(String(name).toLowerCase())) {
      category = "dual-use";
      reasons.push("local-skill-policy");
    } else {
      reasons.push("general-skill-default");
    }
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
    riskClass: category === "restricted-reference"
      ? "restricted_reference"
      : category === "dual-use"
        ? "dual_use"
        : "defensive",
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

function detectLicense(skillDirectory, frontmatter) {
  const explicit = cleanString(frontmatter.license, 100);
  if (explicit) return explicit;
  const licensePath = path.join(skillDirectory, "LICENSE.txt");
  if (!fs.existsSync(licensePath)) return "";
  try {
    const text = fs.readFileSync(licensePath, "utf8");
    if (/Apache License/i.test(text) && /Version 2\.0/i.test(text)) return "Apache-2.0";
    return cleanString(text.split(/\r?\n/).find(Boolean), 100);
  } catch {
    return "";
  }
}

function walkFiles(directory) {
  const files = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile()) files.push(absolute);
    }
  };
  walk(directory);
  return files;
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

function readSkills(sourceRoot, {
  sourceRepo = "https://github.com/sirisakboy/love-u",
  sourceCommit = ""
} = {}) {
  const root = path.resolve(sourceRoot);
  const skills = [];

  for (const collection of COLLECTIONS) {
    let collectionRoot = path.join(root, collection.relativeRoot);
    if (
      collection.id === "studio-skills" &&
      !fs.existsSync(collectionRoot) &&
      path.basename(root) === "skills"
    ) {
      collectionRoot = root;
    }
    if (!fs.existsSync(collectionRoot) || !fs.statSync(collectionRoot).isDirectory()) continue;

    for (const entry of fs.readdirSync(collectionRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDirectory = path.join(collectionRoot, entry.name);
      const skillPath = path.join(skillDirectory, "SKILL.md");
      if (!fs.existsSync(skillPath)) continue;
      const content = fs.readFileSync(skillPath, "utf8").replace(/\u0000/g, "");
      const frontmatter = parseFrontmatter(content);
      const metadata = metadataFor(frontmatter);
      const slug = entry.name;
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
      const classification = classifySkill({
        collection: collection.id,
        slug,
        subdomain,
        name,
        description
      });
      const relativePath = path.relative(root, skillPath).split(path.sep).join("/");
      const files = walkFiles(skillDirectory);
      const scriptCount = files.filter((file) => file.split(path.sep).includes("scripts")).length;
      const referenceCount = files.filter((file) => {
        const parts = file.split(path.sep);
        return parts.includes("references") || parts.includes("resources") || parts.includes("examples");
      }).length;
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
        license: detectLicense(skillDirectory, frontmatter),
        frameworks,
        content_markdown: content.slice(0, 200000),
        content_sha256: crypto.createHash("sha256").update(content, "utf8").digest("hex"),
        has_scripts: scriptCount > 0,
        script_count: scriptCount,
        reference_count: referenceCount,
        execution_policy: "disabled"
      });
    }
  }

  return skills.sort((a, b) => a.collection.localeCompare(b.collection) || a.name.localeCompare(b.name));
}

function countBy(records, field) {
  return records.reduce((counts, record) => {
    const key = String(record[field] || "");
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function duplicateGroups(records, field) {
  const groups = new Map();
  for (const record of records) {
    const key = record[field];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record.source_path);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

function summarizeSkills(skills) {
  const contentDuplicates = duplicateGroups(skills, "content_sha256");
  const nameDuplicates = duplicateGroups(skills, "name");
  return {
    total: skills.length,
    collections: countBy(skills, "collection"),
    categories: countBy(skills, "category"),
    domains: countBy(skills, "domain"),
    subdomains: countBy(skills, "subdomain"),
    withScripts: skills.filter((skill) => skill.has_scripts).length,
    scriptCount: skills.reduce((sum, skill) => sum + skill.script_count, 0),
    referenceCount: skills.reduce((sum, skill) => sum + skill.reference_count, 0),
    contentBytes: skills.reduce((sum, skill) => sum + Buffer.byteLength(skill.content_markdown, "utf8"), 0),
    duplicateContentGroups: contentDuplicates.length,
    duplicateNames: nameDuplicates.length,
    executionPolicy: "disabled"
  };
}

module.exports = {
  COLLECTIONS,
  parseFrontmatter,
  classifySkill,
  readSkills,
  summarizeSkills,
  sourceUrl
};