"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

const ROOT_DIR = path.resolve(__dirname, "..", "..");
const LOCAL_BUNDLE_DIR = path.resolve(ROOT_DIR, "brand", "hf-character");

const DEFAULT_REPO_ID = "sirisakboy/motorboy-studio-character";
const DEFAULT_REF = "main";
const HF_ORIGIN = "https://huggingface.co";
const REPO_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,79}$/;
const WEIGHT_EXT_PATTERN = /\.(safetensors|ckpt|bin|pt|pth|onnx|gguf)$/i;
const TEXT_EXT_PATTERN = /\.(md|txt|json|yaml|yml|toml|cfg|ini)$/i;

const LOCAL_BUNDLE_FILES = Object.freeze([
  "README.md",
  "GUIDE.md",
  "prompts/master/character-identity-MASTER.md",
  "prompts/extracted/TEMPLATE.md",
  "prompts/video-garage.md",
  "prompts/logo-thai-flag.md",
  "training/README.md",
  "training/dataset/boy/caption-template.txt"
]);

const MAX_PACK_FILES = 10;
const MAX_PACK_FILE_BYTES = 64 * 1024;
const MAX_SINGLE_FILE_BYTES = 128 * 1024;
const FETCH_TIMEOUT_MS = 12000;
const PUBLIC_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 30;
const MAX_REDIRECTS = 3;

function isAllowedRedirectHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return (
    host === "huggingface.co" ||
    host.endsWith(".huggingface.co") ||
    host.endsWith(".hf.co")
  );
}

function normalizeRepoId(value) {
  let raw = String(value || DEFAULT_REPO_ID).trim();
  raw = raw.replace(/^git\s+clone\s+/i, "").trim();
  raw = raw.replace(/^https?:\/\/(?:www\.)?huggingface\.co\//i, "").trim();
  raw = raw.replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!REPO_ID_PATTERN.test(raw)) return "";
  return raw;
}

function normalizeRef(value) {
  const raw = String(value || DEFAULT_REF).trim();
  if (!raw || raw.includes("..") || raw.startsWith("/") || raw.endsWith("/") || raw.includes("//")) {
    return "";
  }
  return REF_PATTERN.test(raw) ? raw : "";
}

function isSafeRepoPath(filePath) {
  const raw = String(filePath || "").trim();
  if (!raw || raw.length > 260) return false;
  if (raw.startsWith("/") || raw.includes("\\") || raw.includes("\0") || raw.includes("?") || raw.includes("#")) {
    return false;
  }
  const parts = raw.split("/");
  return parts.every((part) => part && part !== "." && part !== "..");
}

function encodeRepoPath(filePath) {
  return filePath.split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

function resolveServerToken(env) {
  const envToken = String(env?.HF_TOKEN || "").trim();
  if (envToken) {
    return { token: envToken, source: "env" };
  }
  return { token: "", source: "none" };
}

async function safeHfFetch(fetchImpl, initialUrl, { token = "", accept = "application/json", maxBytes = MAX_SINGLE_FILE_BYTES } = {}) {
  let currentUrl = new URL(initialUrl);
  if (currentUrl.protocol !== "https:" || !isAllowedRedirectHost(currentUrl.hostname)) {
    throw new Error("blocked_hf_host");
  }

  let sendAuth = Boolean(token) && currentUrl.hostname.toLowerCase() === "huggingface.co";
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const headers = { Accept: accept, "User-Agent": "MotorBoy-Studio-HF-Connector/1.0" };
    if (sendAuth && token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetchImpl(currentUrl.href, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        return { ok: false, status: 502, error: "hf_redirect_failed" };
      }
      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.protocol !== "https:" || !isAllowedRedirectHost(nextUrl.hostname)) {
        return { ok: false, status: 502, error: "hf_redirect_blocked" };
      }
      // Never forward HF bearer token to cross-origin CDN redirects.
      if (nextUrl.origin !== currentUrl.origin) {
        sendAuth = false;
      }
      currentUrl = nextUrl;
      continue;
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          response.status === 401
            ? "hf_unauthorized"
            : response.status === 403
              ? "hf_forbidden_or_gated"
              : response.status === 404
                ? "hf_not_found"
                : `hf_http_${response.status}`
      };
    }

    const declaredLen = Number(response.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return { ok: false, status: 413, error: "hf_file_too_large" };
    }

    const rawBuffer = Buffer.from(await response.arrayBuffer());
    if (rawBuffer.byteLength > maxBytes) {
      return { ok: false, status: 413, error: "hf_file_too_large" };
    }
    return {
      ok: true,
      status: response.status,
      text: rawBuffer.toString("utf8"),
      bytes: rawBuffer.byteLength
    };
  }

  return { ok: false, status: 502, error: "hf_redirect_failed" };
}

function extractMarkdownSection(markdown, headingPattern) {
  const lines = String(markdown || "").split(/\r?\n/);
  let capturing = false;
  const collected = [];
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      if (capturing) break;
      if (headingPattern.test(line)) {
        capturing = true;
      }
      continue;
    }
    if (capturing) collected.push(line);
  }
  return collected.join("\n").trim();
}

function extractCharacterPack(files = {}) {
  const masterMd = String(files["prompts/master/character-identity-MASTER.md"] || "");
  const videoMd = String(files["prompts/video-garage.md"] || "");
  const trainingMd = String(files["training/README.md"] || "");
  const captionTxt = String(files["training/dataset/boy/caption-template.txt"] || "").trim();
  const guideMd = String(files["GUIDE.md"] || "");
  const templateMd = String(files["prompts/extracted/TEMPLATE.md"] || "");

  const characterLock = extractMarkdownSection(masterMd, /CHARACTER LOCK/i);
  const logoLock = extractMarkdownSection(masterMd, /LOGO LOCK/i);
  const videoRules = extractMarkdownSection(masterMd, /VIDEO RULES/i);
  const negativePrompt = extractMarkdownSection(masterMd, /NEGATIVE PROMPT/i);
  const universalRaw = extractMarkdownSection(masterMd, /UNIVERSAL PROMPT/i);
  const universalPrompt = universalRaw.replace(/^"+|"+$/g, "").trim();

  const triggerMatch = trainingMd.match(/Trigger Word:\s*([^\n]+)/i);
  const triggerWords = triggerMatch
    ? triggerMatch[1]
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  const hexMatches = [...new Set((masterMd.match(/#[0-9A-Fa-f]{6}\b/g) || []).map((c) => c.toUpperCase()))];

  return {
    characterLock,
    logoLock,
    videoRules,
    negativePrompt,
    universalPrompt,
    triggerWords,
    captionTemplate: captionTxt,
    videoTemplate: videoMd.trim(),
    extractionTemplate: templateMd.trim(),
    guideSummary: guideMd.slice(0, 600).trim(),
    brandColors: hexMatches
  };
}

function loadLocalBundle() {
  const manifestPath = path.resolve(LOCAL_BUNDLE_DIR, "manifest.json");
  if (!manifestPath.startsWith(LOCAL_BUNDLE_DIR + path.sep) || !fs.existsSync(manifestPath)) {
    return null;
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const files = {};
  for (const rel of LOCAL_BUNDLE_FILES) {
    const resolved = path.resolve(LOCAL_BUNDLE_DIR, rel);
    if (!resolved.startsWith(LOCAL_BUNDLE_DIR + path.sep)) continue;
    if (fs.existsSync(resolved)) {
      files[rel] = fs.readFileSync(resolved, "utf8");
    }
  }
  return {
    mode: "local-import",
    repoId: manifest.repoId || DEFAULT_REPO_ID,
    repoUrl: manifest.source || `${HF_ORIGIN}/${DEFAULT_REPO_ID}`,
    author: manifest.author || "sirisakboy",
    sha: manifest.sha || "main",
    lastModified: manifest.lastModified || null,
    pipelineTag: manifest.pipelineTag || null,
    license: manifest.license || null,
    languages: Array.isArray(manifest.languages) ? manifest.languages : [],
    private: Boolean(manifest.private),
    gated: Boolean(manifest.gated),
    usedStorage: Number(manifest.usedStorage || 0),
    weightFiles: Array.isArray(manifest.weightFiles) ? manifest.weightFiles : [],
    siblings: Object.keys(manifest.files || files).map((rfilename) => ({ rfilename })),
    characterPack: extractCharacterPack(files),
    files: Object.keys(files)
  };
}

function selectPackFiles(siblings) {
  const candidates = [];
  for (const sib of Array.isArray(siblings) ? siblings : []) {
    const name = String(sib?.rfilename || "");
    if (!isSafeRepoPath(name) || !TEXT_EXT_PATTERN.test(name)) continue;
    if (name === ".gitattributes") continue;
    if (
      LOCAL_BUNDLE_FILES.includes(name) ||
      name.startsWith("prompts/") ||
      name.startsWith("training/") ||
      name === "README.md" ||
      name === "GUIDE.md"
    ) {
      candidates.push(name);
    }
  }
  return [...new Set(candidates)].slice(0, MAX_PACK_FILES);
}

function createHuggingFaceRouter(options = {}) {
  const router = express.Router();
  const envProvider = typeof options.envProvider === "function" ? options.envProvider : () => process.env;
  const fetchImpl = typeof options.fetchImpl === "function" ? options.fetchImpl : (...args) => fetch(...args);
  const publicCache = new Map();

  function getCached(key) {
    const hit = publicCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      publicCache.delete(key);
      return null;
    }
    return hit.value;
  }

  function setCached(key, value) {
    if (publicCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = publicCache.keys().next().value;
      if (oldest) publicCache.delete(oldest);
    }
    publicCache.set(key, { value, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS });
  }

  router.use(express.json({ limit: "16kb" }));
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });

  // GET /api/huggingface/status — never leaks HF_TOKEN value.
  router.get("/status", (_req, res) => {
    const env = envProvider() || {};
    const tokenConfigured = Boolean(String(env.HF_TOKEN || "").trim());
    let localBundle = null;
    try {
      const loaded = loadLocalBundle();
      if (loaded) {
        localBundle = {
          repoId: loaded.repoId,
          sha: loaded.sha,
          lastModified: loaded.lastModified,
          fileCount: loaded.files.length,
          weightCount: loaded.weightFiles.length,
          triggerWords: loaded.characterPack.triggerWords
        };
      }
    } catch {
      localBundle = null;
    }
    return res.json({
      ok: true,
      defaultRepo: DEFAULT_REPO_ID,
      repoUrl: `${HF_ORIGIN}/${DEFAULT_REPO_ID}`,
      gitCloneCommand: `git clone ${HF_ORIGIN}/${DEFAULT_REPO_ID}`,
      tokenConfigured,
      tokenEnvName: "HF_TOKEN",
      localImported: Boolean(localBundle),
      localBundle
    });
  });

  // GET /api/huggingface/local — serves the imported offline bundle from brand/hf-character/.
  router.get("/local", (_req, res) => {
    try {
      const bundle = loadLocalBundle();
      if (!bundle) {
        return res.status(404).json({ ok: false, error: "local_bundle_missing" });
      }
      return res.json({ ok: true, bundle });
    } catch {
      return res.status(500).json({ ok: false, error: "local_bundle_read_failed" });
    }
  });

  // POST /api/huggingface/sync — fetches live model metadata + character pack files from Hugging Face Hub.
  router.post("/sync", async (req, res) => {
    const env = envProvider() || {};
    const repoId = normalizeRepoId(req.body?.repoId);
    const ref = normalizeRef(req.body?.ref || DEFAULT_REF);
    if (!repoId) {
      return res.status(400).json({ ok: false, error: "invalid_repo_id", message: "ระบุชื่อ repo แบบ owner/name หรือ URL ของ Hugging Face" });
    }
    if (!ref) {
      return res.status(400).json({ ok: false, error: "invalid_ref", message: "ชื่อ branch หรือ commit ref ไม่ถูกต้อง" });
    }

    const tokenInfo = resolveServerToken(env);

    const cacheKey = `${repoId}@${ref}`;
    if (!tokenInfo.token) {
      const cached = getCached(cacheKey);
      if (cached) {
        return res.json({ ok: true, cached: true, tokenSource: "none", bundle: cached });
      }
    }

    const [owner, repoName] = repoId.split("/");
    const metaUrl = `${HF_ORIGIN}/api/models/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}?revision=${encodeURIComponent(ref)}`;

    try {
      const metaRes = await safeHfFetch(fetchImpl, metaUrl, {
        token: tokenInfo.token,
        accept: "application/json",
        maxBytes: 256 * 1024
      });
      if (!metaRes.ok) {
        const message =
          metaRes.error === "hf_unauthorized" || metaRes.error === "hf_forbidden_or_gated"
            ? "Repo นี้ต้องใช้ HF_TOKEN ที่มีสิทธิ์อ่าน (ตั้งค่า HF_TOKEN ใน Secrets บนเซิร์ฟเวอร์)"
            : metaRes.error === "hf_not_found"
              ? `ไม่พบโมเดล ${repoId} บน Hugging Face`
              : `เชื่อมต่อ Hugging Face ไม่สำเร็จ (${metaRes.error})`;
        return res.status(metaRes.status >= 400 && metaRes.status < 600 ? metaRes.status : 502).json({
          ok: false,
          error: metaRes.error,
          message
        });
      }

      const meta = JSON.parse(metaRes.text);
      const siblings = Array.isArray(meta.siblings) ? meta.siblings : [];
      const weightFiles = siblings
        .map((s) => String(s?.rfilename || ""))
        .filter((name) => WEIGHT_EXT_PATTERN.test(name));

      const packFileNames = selectPackFiles(siblings);
      const targetRevision = normalizeRef(meta.sha || ref) || ref;
      const fetchedFiles = {};
      const fileErrors = [];

      await Promise.all(
        packFileNames.map(async (relPath) => {
          const fileUrl = `${HF_ORIGIN}/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/resolve/${encodeURIComponent(targetRevision)}/${encodeRepoPath(relPath)}`;
          try {
            const fileRes = await safeHfFetch(fetchImpl, fileUrl, {
              token: tokenInfo.token,
              accept: "text/plain, text/markdown, application/json",
              maxBytes: MAX_PACK_FILE_BYTES
            });
            if (fileRes.ok) {
              fetchedFiles[relPath] = fileRes.text;
            } else {
              fileErrors.push({ path: relPath, error: fileRes.error });
            }
          } catch {
            fileErrors.push({ path: relPath, error: "fetch_failed" });
          }
        })
      );

      const bundle = {
        mode: "hf-live",
        repoId: String(meta.id || repoId),
        repoUrl: `${HF_ORIGIN}/${repoId}`,
        author: String(meta.author || owner),
        sha: String(meta.sha || ref),
        lastModified: meta.lastModified || null,
        pipelineTag: meta.pipeline_tag || meta.cardData?.pipeline_tag || null,
        license: meta.cardData?.license || null,
        languages: Array.isArray(meta.cardData?.language) ? meta.cardData.language : [],
        private: Boolean(meta.private),
        gated: Boolean(meta.gated),
        usedStorage: Number(meta.usedStorage || 0),
        weightFiles,
        siblings: siblings.slice(0, 100).map((s) => ({ rfilename: String(s?.rfilename || "") })).filter((s) => s.rfilename),
        characterPack: extractCharacterPack(fetchedFiles),
        files: Object.keys(fetchedFiles),
        fileErrors
      };

      if (!tokenInfo.token && !bundle.private) {
        setCached(cacheKey, bundle);
      }

      return res.json({
        ok: true,
        cached: false,
        tokenSource: tokenInfo.source,
        bundle
      });
    } catch {
      return res.status(502).json({
        ok: false,
        error: "hf_network_error",
        message: "ไม่สามารถเชื่อมต่อ huggingface.co ได้ในขณะนี้ (ใช้ชุดข้อมูลที่นำเข้าไว้ในเครื่องแทนได้)"
      });
    }
  });

  // POST /api/huggingface/file — safely inspects one text/markdown/json file from HF or local bundle.
  router.post("/file", async (req, res) => {
    const env = envProvider() || {};
    const repoId = normalizeRepoId(req.body?.repoId);
    const ref = normalizeRef(req.body?.ref || DEFAULT_REF);
    const filePath = String(req.body?.filePath || "").trim();
    const preferLocal = req.body?.source === "local";

    if (!isSafeRepoPath(filePath) || !TEXT_EXT_PATTERN.test(filePath)) {
      return res.status(400).json({ ok: false, error: "invalid_file_path", message: "รองรับเฉพาะไฟล์ข้อความ (.md, .txt, .json, .yaml) ที่พาธปลอดภัย" });
    }

    if (preferLocal) {
      if (!LOCAL_BUNDLE_FILES.includes(filePath)) {
        return res.status(404).json({ ok: false, error: "local_file_not_found" });
      }
      const resolved = path.resolve(LOCAL_BUNDLE_DIR, filePath);
      if (!resolved.startsWith(LOCAL_BUNDLE_DIR + path.sep) || !fs.existsSync(resolved)) {
        return res.status(404).json({ ok: false, error: "local_file_not_found" });
      }
      const content = fs.readFileSync(resolved, "utf8");
      return res.json({ ok: true, source: "local", repoId: DEFAULT_REPO_ID, filePath, content });
    }

    if (!repoId || !ref) {
      return res.status(400).json({ ok: false, error: "invalid_repo_or_ref" });
    }
    const tokenInfo = resolveServerToken(env);

    const [owner, repoName] = repoId.split("/");
    const fileUrl = `${HF_ORIGIN}/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/resolve/${encodeURIComponent(ref)}/${encodeRepoPath(filePath)}`;
    try {
      const result = await safeHfFetch(fetchImpl, fileUrl, {
        token: tokenInfo.token,
        accept: "text/plain, text/markdown, application/json",
        maxBytes: MAX_SINGLE_FILE_BYTES
      });
      if (!result.ok) {
        return res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({
          ok: false,
          error: result.error
        });
      }
      return res.json({ ok: true, source: "hf-live", repoId, ref, filePath, content: result.text });
    } catch {
      return res.status(502).json({ ok: false, error: "hf_network_error" });
    }
  });

  return router;
}

module.exports = {
  createHuggingFaceRouter,
  DEFAULT_REPO_ID,
  normalizeRepoId,
  normalizeRef,
  isSafeRepoPath,
  extractCharacterPack,
  loadLocalBundle
};
