"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DEFAULT_VAULT_PATH = path.resolve(ROOT_DIR, ".local", "owner-vault.json");

const PIN_PATTERN = /^\d{6}$/;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const VALID_KB_TYPES = new Set(["product", "service", "policy", "memory", "faq"]);
const VALID_RATIOS = new Set(["1:1", "4:5", "16:9"]);
const VALID_EVAL_STATUS = new Set(["evaluated", "approved", "archived"]);
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function isValidPin(value) {
  return typeof value === "string" && PIN_PATTERN.test(value);
}

function clampString(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function clampNonNegativeNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function clampTimestamp(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : Date.now();
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPinHash(pin, salt, expectedHashHex) {
  if (!isValidPin(pin) || typeof salt !== "string" || typeof expectedHashHex !== "string") {
    return false;
  }
  try {
    const derived = crypto.scryptSync(pin, salt, 64);
    const expected = Buffer.from(expectedHashHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyEnvPin(pin, envPin, hmacKey) {
  if (!isValidPin(pin) || !isValidPin(envPin)) return false;
  const a = crypto.createHmac("sha256", hmacKey).update(pin).digest();
  const b = crypto.createHmac("sha256", hmacKey).update(envPin).digest();
  return crypto.timingSafeEqual(a, b);
}

function createEmptyVault() {
  return {
    version: 1,
    pinSalt: null,
    pinHash: null,
    claimedAt: null,
    revision: 0,
    updatedAt: null,
    data: {
      shopKnowledge: [],
      workbenchProgress: [],
      commerceItems: [],
      creativeAssets: [],
      agentEvals: []
    }
  };
}

function sanitizeShopKnowledge(items) {
  if (!Array.isArray(items)) return null;
  const out = [];
  for (const raw of items.slice(0, 200)) {
    if (!raw || typeof raw !== "object") continue;
    const id = clampString(raw.id, 80);
    const title = clampString(raw.title, 200);
    const content = clampString(raw.content, 4000);
    if (!id || !title || !content) continue;
    const type = VALID_KB_TYPES.has(raw.type) ? raw.type : "memory";
    const price = raw.price === null || raw.price === undefined || raw.price === ""
      ? null
      : clampNonNegativeNumber(raw.price, 0);
    const stock = raw.stock === null || raw.stock === undefined || raw.stock === ""
      ? null
      : Math.floor(clampNonNegativeNumber(raw.stock, 0));
    const tags = Array.isArray(raw.tags)
      ? raw.tags.map((t) => clampString(String(t ?? ""), 40)).filter(Boolean).slice(0, 12)
      : [];
    out.push({
      id,
      title,
      type,
      sku: clampString(raw.sku, 80),
      price,
      stock,
      tags,
      content,
      source: clampString(raw.source, 240),
      createdAt: clampTimestamp(raw.createdAt),
      updatedAt: clampTimestamp(raw.updatedAt)
    });
  }
  return out;
}

function sanitizeWorkbenchProgress(steps) {
  if (!Array.isArray(steps)) return null;
  const set = new Set();
  for (const step of steps.slice(0, 200)) {
    const clean = clampString(String(step ?? ""), 120);
    if (clean) set.add(clean);
  }
  return [...set].sort();
}

function sanitizeCommerceItems(items) {
  if (!Array.isArray(items)) return null;
  const out = [];
  for (const raw of items.slice(0, 200)) {
    if (!raw || typeof raw !== "object") continue;
    const id = clampString(raw.id, 80);
    const partName = clampString(raw.partName, 200);
    if (!id || !partName) continue;
    out.push({
      id,
      partName,
      sku: clampString(raw.sku, 80),
      supplier: clampString(raw.supplier, 120) || "ทั่วไป",
      costPrice: clampNonNegativeNumber(raw.costPrice, 0),
      sellPrice: clampNonNegativeNumber(raw.sellPrice, 0),
      stockQty: Math.floor(clampNonNegativeNumber(raw.stockQty, 0)),
      notes: clampString(raw.notes, 1000),
      updatedAt: clampTimestamp(raw.updatedAt)
    });
  }
  return out;
}

function sanitizeCreativeAssets(items) {
  if (!Array.isArray(items)) return null;
  const out = [];
  for (const raw of items.slice(0, 50)) {
    if (!raw || typeof raw !== "object") continue;
    const id = clampString(raw.id, 80);
    const headline = clampString(raw.headline, 200);
    if (!id || !headline) continue;
    const hashtags = Array.isArray(raw.hashtags)
      ? raw.hashtags.map((h) => clampString(String(h ?? ""), 40)).filter(Boolean).slice(0, 12)
      : [];
    out.push({
      id,
      headline,
      subheadline: clampString(raw.subheadline, 400),
      aspectRatio: VALID_RATIOS.has(raw.aspectRatio) ? raw.aspectRatio : "1:1",
      theme: clampString(raw.theme, 60) || "neon-garage",
      prompt: clampString(raw.prompt, 600),
      badgeText: clampString(raw.badgeText, 100),
      ctaText: clampString(raw.ctaText, 120),
      accentPrimary: HEX_COLOR_PATTERN.test(String(raw.accentPrimary || "")) ? raw.accentPrimary : "#ff2e93",
      accentSecondary: HEX_COLOR_PATTERN.test(String(raw.accentSecondary || "")) ? raw.accentSecondary : "#38f3ff",
      socialCaption: clampString(raw.socialCaption, 1200),
      hashtags,
      updatedAt: clampTimestamp(raw.updatedAt)
    });
  }
  return out;
}

function sanitizeAgentEvals(items) {
  if (!Array.isArray(items)) return null;
  const out = [];
  for (const raw of items.slice(0, 60)) {
    if (!raw || typeof raw !== "object") continue;
    const id = clampString(raw.id, 80);
    const skillName = clampString(raw.skillName, 160);
    if (!id || !skillName) continue;
    const rawScore = Number(raw.score);
    const score = Number.isFinite(rawScore) ? Math.min(100, Math.max(0, Math.round(rawScore))) : 0;
    out.push({
      id,
      skillName,
      score,
      passed: Boolean(raw.passed),
      status: VALID_EVAL_STATUS.has(raw.status) ? raw.status : "evaluated",
      rationale: clampString(raw.rationale, 2000),
      updatedAt: clampTimestamp(raw.updatedAt)
    });
  }
  return out;
}

function sanitizeIdList(list) {
  if (!Array.isArray(list)) return new Set();
  return new Set(list.map((id) => clampString(String(id ?? ""), 80)).filter(Boolean).slice(0, 200));
}

function mergeById(existingList, incomingList, deletedIds, maxItems) {
  const merged = new Map();
  for (const item of existingList || []) {
    if (item?.id && !deletedIds.has(item.id)) {
      merged.set(item.id, item);
    }
  }
  for (const item of incomingList || []) {
    if (!item?.id || deletedIds.has(item.id)) continue;
    const prev = merged.get(item.id);
    if (!prev || (Number(item.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
      merged.set(item.id, item);
    }
  }
  return [...merged.values()]
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    .slice(0, maxItems);
}

function vaultCounts(vault) {
  const d = vault?.data || {};
  return {
    shopKnowledge: Array.isArray(d.shopKnowledge) ? d.shopKnowledge.length : 0,
    workbenchProgress: Array.isArray(d.workbenchProgress) ? d.workbenchProgress.length : 0,
    commerceItems: Array.isArray(d.commerceItems) ? d.commerceItems.length : 0,
    creativeAssets: Array.isArray(d.creativeAssets) ? d.creativeAssets.length : 0,
    agentEvals: Array.isArray(d.agentEvals) ? d.agentEvals.length : 0
  };
}

function getClientIp(req) {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return String(ip).slice(0, 100);
}

function createOwnerPinSyncRouter(options = {}) {
  const router = express.Router();
  const vaultPath = path.resolve(options.dataFilePath || DEFAULT_VAULT_PATH);
  const envProvider = typeof options.envProvider === "function" ? options.envProvider : () => process.env;
  const sessionSecret = options.sessionSecret || process.env.OWNER_SESSION_SECRET || crypto.randomBytes(32).toString("hex");
  const envPinHmacKey = crypto.randomBytes(32);

  // Per-IP brute-force tracker and revoked token JTIs (in-memory)
  const failedAttempts = new Map();
  const revokedJtis = new Map(); // jti -> exp timestamp

  function getConfiguredEnvPin() {
    const raw = String(envProvider()?.OWNER_PIN || "").trim();
    return isValidPin(raw) ? raw : null;
  }

  function loadVault() {
    try {
      if (!fs.existsSync(vaultPath)) return createEmptyVault();
      const raw = fs.readFileSync(vaultPath, "utf8");
      const parsed = JSON.parse(raw);
      const base = createEmptyVault();
      if (!parsed || typeof parsed !== "object") return base;
      return {
        version: 1,
        pinSalt: typeof parsed.pinSalt === "string" ? parsed.pinSalt : null,
        pinHash: typeof parsed.pinHash === "string" ? parsed.pinHash : null,
        claimedAt: typeof parsed.claimedAt === "string" ? parsed.claimedAt : null,
        revision: Number.isInteger(parsed.revision) && parsed.revision >= 0 ? parsed.revision : 0,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
        data: {
          shopKnowledge: sanitizeShopKnowledge(parsed.data?.shopKnowledge) || [],
          workbenchProgress: sanitizeWorkbenchProgress(parsed.data?.workbenchProgress) || [],
          commerceItems: sanitizeCommerceItems(parsed.data?.commerceItems) || [],
          creativeAssets: sanitizeCreativeAssets(parsed.data?.creativeAssets) || [],
          agentEvals: sanitizeAgentEvals(parsed.data?.agentEvals) || []
        }
      };
    } catch {
      return createEmptyVault();
    }
  }

  function saveVault(vault) {
    const dir = path.dirname(vaultPath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${vaultPath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(vault, null, 2), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, vaultPath);
  }

  function signSessionToken() {
    const now = Date.now();
    const payload = {
      sub: "owner",
      jti: crypto.randomBytes(12).toString("hex"),
      iat: now,
      exp: now + TOKEN_TTL_MS
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sigB64 = crypto.createHmac("sha256", sessionSecret).update(payloadB64).digest("base64url");
    return {
      token: `${payloadB64}.${sigB64}`,
      expiresAt: new Date(payload.exp).toISOString(),
      payload
    };
  }

  function pruneRevoked() {
    const now = Date.now();
    for (const [jti, exp] of revokedJtis.entries()) {
      if (exp <= now) revokedJtis.delete(jti);
    }
  }

  function verifyBearerToken(req) {
    const auth = String(req.headers?.authorization || "");
    if (!auth.startsWith("Bearer ")) return null;
    const token = auth.slice(7).trim();
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    const expectedSig = crypto.createHmac("sha256", sessionSecret).update(payloadB64).digest("base64url");
    const a = Buffer.from(sigB64, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    try {
      const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
      if (!payload || payload.sub !== "owner" || typeof payload.jti !== "string") return null;
      if (typeof payload.exp !== "number" || payload.exp <= Date.now()) return null;
      pruneRevoked();
      if (revokedJtis.has(payload.jti)) return null;
      return payload;
    } catch {
      return null;
    }
  }

  function checkIpLockout(ip) {
    const entry = failedAttempts.get(ip);
    if (!entry) return { locked: false, retryAfterSeconds: 0 };
    const now = Date.now();
    if (entry.lockedUntil && entry.lockedUntil > now) {
      return {
        locked: true,
        retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000)
      };
    }
    if (entry.lockedUntil && entry.lockedUntil <= now) {
      failedAttempts.delete(ip);
    }
    return { locked: false, retryAfterSeconds: 0 };
  }

  function recordFailedAttempt(ip) {
    const now = Date.now();
    if (failedAttempts.size > 500) {
      for (const [key, val] of failedAttempts.entries()) {
        if ((val.lockedUntil || 0) <= now && now - (val.lastAttemptAt || 0) > LOCKOUT_MS) {
          failedAttempts.delete(key);
        }
      }
    }
    const prev = failedAttempts.get(ip) || { count: 0, lockedUntil: 0, lastAttemptAt: now };
    const count = prev.count + 1;
    const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0;
    failedAttempts.set(ip, { count, lockedUntil, lastAttemptAt: now });
    return {
      count,
      locked: lockedUntil > now,
      attemptsRemaining: Math.max(0, MAX_FAILED_ATTEMPTS - count),
      retryAfterSeconds: lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0
    };
  }

  function clearFailedAttempts(ip) {
    failedAttempts.delete(ip);
  }

  function pinStatusInfo(vault) {
    const envPin = getConfiguredEnvPin();
    if (envPin) return { pinConfigured: true, pinSource: "env" };
    if (vault.pinSalt && vault.pinHash) return { pinConfigured: true, pinSource: "claimed" };
    return { pinConfigured: false, pinSource: "none" };
  }

  router.use(express.json({ limit: "1mb" }));
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    next();
  });

  // GET /api/owner-sync/status
  router.get("/status", (req, res) => {
    const vault = loadVault();
    const { pinConfigured, pinSource } = pinStatusInfo(vault);
    const session = verifyBearerToken(req);
    const lockout = checkIpLockout(getClientIp(req));
    return res.json({
      ok: true,
      pinConfigured,
      pinSource,
      unlocked: Boolean(session),
      lockedOut: lockout.locked,
      retryAfterSeconds: lockout.retryAfterSeconds,
      revision: vault.revision,
      updatedAt: vault.updatedAt,
      counts: vaultCounts(vault)
    });
  });

  // POST /api/owner-sync/setup — First-run one-time PIN claim (disabled when OWNER_PIN env is set or already claimed)
  router.post("/setup", (req, res) => {
    const vault = loadVault();
    const { pinConfigured, pinSource } = pinStatusInfo(vault);
    if (pinConfigured) {
      return res.status(409).json({
        ok: false,
        error: "pin_already_configured",
        pinSource,
        message: "ตั้งค่า PIN เจ้าของร้านไปแล้ว ไม่สามารถตั้งทับผ่านหน้าเว็บได้"
      });
    }

    const pin = String(req.body?.pin ?? "").trim();
    const confirmPin = String(req.body?.confirmPin ?? "").trim();
    if (!isValidPin(pin)) {
      return res.status(400).json({
        ok: false,
        error: "invalid_pin_format",
        message: "กรุณากำหนดรหัส PIN เป็นตัวเลข 6 หลัก (0-9)"
      });
    }
    if (pin !== confirmPin) {
      return res.status(400).json({
        ok: false,
        error: "pin_mismatch",
        message: "รหัส PIN ทั้งสองช่องไม่ตรงกัน"
      });
    }

    const { salt, hash } = hashPin(pin);
    vault.pinSalt = salt;
    vault.pinHash = hash;
    vault.claimedAt = new Date().toISOString();
    vault.updatedAt = vault.updatedAt || vault.claimedAt;
    saveVault(vault);

    clearFailedAttempts(getClientIp(req));
    const session = signSessionToken();
    return res.status(201).json({
      ok: true,
      pinConfigured: true,
      pinSource: "claimed",
      unlocked: true,
      token: session.token,
      expiresAt: session.expiresAt,
      revision: vault.revision,
      updatedAt: vault.updatedAt,
      counts: vaultCounts(vault)
    });
  });

  // POST /api/owner-sync/unlock — Verify 6-digit PIN and issue short-lived Bearer token
  router.post("/unlock", (req, res) => {
    const ip = getClientIp(req);
    const lockout = checkIpLockout(ip);
    if (lockout.locked) {
      res.setHeader("Retry-After", String(lockout.retryAfterSeconds));
      return res.status(429).json({
        ok: false,
        error: "pin_locked",
        retryAfterSeconds: lockout.retryAfterSeconds,
        message: `ใส่ PIN ผิดเกินกำหนด กรุณารอ ${Math.ceil(lockout.retryAfterSeconds / 60)} นาที`
      });
    }

    const vault = loadVault();
    const envPin = getConfiguredEnvPin();
    const { pinConfigured, pinSource } = pinStatusInfo(vault);
    if (!pinConfigured) {
      return res.status(409).json({
        ok: false,
        error: "pin_not_configured",
        message: "ยังไม่ได้ตั้ง PIN 6 หลัก กรุณาตั้งรหัส PIN ครั้งแรกก่อน"
      });
    }

    const pin = String(req.body?.pin ?? "").trim();
    if (!isValidPin(pin)) {
      return res.status(400).json({
        ok: false,
        error: "invalid_pin_format",
        message: "กรุณากรอก PIN เป็นตัวเลข 6 หลัก"
      });
    }

    const valid = envPin
      ? verifyEnvPin(pin, envPin, envPinHmacKey)
      : verifyPinHash(pin, vault.pinSalt, vault.pinHash);

    if (!valid) {
      const fail = recordFailedAttempt(ip);
      if (fail.locked) {
        res.setHeader("Retry-After", String(fail.retryAfterSeconds));
        return res.status(429).json({
          ok: false,
          error: "pin_locked",
          retryAfterSeconds: fail.retryAfterSeconds,
          message: "ใส่ PIN ผิดครบ 5 ครั้ง ระบบล็อกชั่วคราว 15 นาที"
        });
      }
      return res.status(401).json({
        ok: false,
        error: "invalid_pin",
        attemptsRemaining: fail.attemptsRemaining,
        message: `รหัส PIN ไม่ถูกต้อง (ลองได้อีก ${fail.attemptsRemaining} ครั้ง)`
      });
    }

    clearFailedAttempts(ip);
    const session = signSessionToken();
    return res.json({
      ok: true,
      pinConfigured: true,
      pinSource,
      unlocked: true,
      token: session.token,
      expiresAt: session.expiresAt,
      revision: vault.revision,
      updatedAt: vault.updatedAt,
      counts: vaultCounts(vault)
    });
  });

  // POST /api/owner-sync/lock — Immediately revoke active Bearer token
  router.post("/lock", (req, res) => {
    const session = verifyBearerToken(req);
    if (session?.jti) {
      revokedJtis.set(session.jti, session.exp);
    }
    return res.json({ ok: true, unlocked: false });
  });

  // GET /api/owner-sync/pull — Authenticated pull of all owner studio collections
  router.get("/pull", (req, res) => {
    const session = verifyBearerToken(req);
    if (!session) {
      return res.status(401).json({
        ok: false,
        error: "unauthorized",
        message: "กรุณาปลดล็อกด้วย PIN 6 หลักก่อนซิงก์ข้อมูล"
      });
    }
    const vault = loadVault();
    return res.json({
      ok: true,
      revision: vault.revision,
      updatedAt: vault.updatedAt,
      counts: vaultCounts(vault),
      data: vault.data
    });
  });

  // POST /api/owner-sync/push — Authenticated merge & persist of owner studio collections
  router.post("/push", (req, res) => {
    const session = verifyBearerToken(req);
    if (!session) {
      return res.status(401).json({
        ok: false,
        error: "unauthorized",
        message: "กรุณาปลดล็อกด้วย PIN 6 หลักก่อนบันทึกข้อมูล"
      });
    }
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ ok: false, error: "invalid_payload" });
    }

    const vault = loadVault();
    const deleted = body.deletedIds && typeof body.deletedIds === "object" ? body.deletedIds : {};
    const incoming = body.data && typeof body.data === "object" ? body.data : body;
    const replaceWorkbench = body.replaceWorkbench === true;

    const kbIn = sanitizeShopKnowledge(incoming.shopKnowledge);
    if (kbIn !== null) {
      vault.data.shopKnowledge = mergeById(
        vault.data.shopKnowledge,
        kbIn,
        sanitizeIdList(deleted.shopKnowledge),
        200
      );
    } else if (Array.isArray(deleted.shopKnowledge) && deleted.shopKnowledge.length) {
      const delSet = sanitizeIdList(deleted.shopKnowledge);
      vault.data.shopKnowledge = vault.data.shopKnowledge.filter((item) => !delSet.has(item.id));
    }

    const wbIn = sanitizeWorkbenchProgress(incoming.workbenchProgress);
    if (wbIn !== null) {
      vault.data.workbenchProgress = replaceWorkbench
        ? wbIn
        : [...new Set([...(vault.data.workbenchProgress || []), ...wbIn])].sort().slice(0, 200);
    }

    const commerceIn = sanitizeCommerceItems(incoming.commerceItems);
    if (commerceIn !== null) {
      vault.data.commerceItems = mergeById(
        vault.data.commerceItems,
        commerceIn,
        sanitizeIdList(deleted.commerceItems),
        200
      );
    } else if (Array.isArray(deleted.commerceItems) && deleted.commerceItems.length) {
      const delSet = sanitizeIdList(deleted.commerceItems);
      vault.data.commerceItems = vault.data.commerceItems.filter((item) => !delSet.has(item.id));
    }

    const creativeIn = sanitizeCreativeAssets(incoming.creativeAssets);
    if (creativeIn !== null) {
      vault.data.creativeAssets = mergeById(
        vault.data.creativeAssets,
        creativeIn,
        sanitizeIdList(deleted.creativeAssets),
        50
      );
    }

    const evalsIn = sanitizeAgentEvals(incoming.agentEvals);
    if (evalsIn !== null) {
      vault.data.agentEvals = mergeById(
        vault.data.agentEvals,
        evalsIn,
        sanitizeIdList(deleted.agentEvals),
        60
      );
    }

    vault.revision += 1;
    vault.updatedAt = new Date().toISOString();
    saveVault(vault);

    return res.json({
      ok: true,
      revision: vault.revision,
      updatedAt: vault.updatedAt,
      counts: vaultCounts(vault),
      data: vault.data
    });
  });

  return router;
}

module.exports = {
  createOwnerPinSyncRouter,
  isValidPin,
  hashPin,
  verifyPinHash
};
