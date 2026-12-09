// ตัวช่วยกลางของ Pages Functions — MotorBoy Shop (Cloudflare แผนฟรี)
// Cloud Sync ใช้ PIN เจ้าของร้านจาก SHOP_INVENTORY_PIN; API อื่นยังไม่มีบัญชีผู้ใช้
// ประกาศ type เองแบบพอดีใช้ เพื่อไม่ต้องพึ่ง @cloudflare/workers-types ตอน bundle

import {
  checkShopInventoryPin,
  SHOP_INVENTORY_PIN_HEADER,
} from '../src/lib/shopInventoryPin';

export interface D1Statement {
  bind(...args: unknown[]): D1Statement;
  first(col?: string): Promise<any>;
  run(): Promise<any>;
  all(): Promise<any>;
}

export interface D1DB {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<any[]>;
  exec(sql: string): Promise<any>;
}

export interface Env {
  DB: D1DB;
  /** PIN เจ้าของร้านสำหรับ /api/cloud-sync/* — ตั้งเป็น Cloudflare Pages secret, ห้ามใส่ใน wrangler.toml */
  SHOP_INVENTORY_PIN?: string;
  /**
   * Workers AI binding — AI สำรองชั้นที่ 2 แบบไม่ต้องมีคีย์ (แผนฟรีคิดโควต้าเป็น Neurons รายวัน)
   * **Pages ไม่ผูกให้อัตโนมัติ**: ต้องประกาศ `[ai] binding = "AI"` ใน wrangler.toml เอง
   * (แดชบอร์ดเพิ่มให้ไม่ได้ เพราะขึ้น "Bindings for this project are being managed through wrangler.toml")
   * ถ้าไม่มี binding → ค่านี้เป็น undefined → แคสเคดข้ามชั้น 2 ไปชั้น 3 (ชุดสำรองไม่ใช้คีย์) เงียบ ๆ
   * ตรวจได้ด้วย `curl <เว็บ>/api/health` → "workersAiReady": true หรือ `npm run cf:ai:check`
   */
  AI?: { run(model: string, inputs: any): Promise<any> };
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_TRANSCRIBE_MODEL?: string;
  APP_NAME?: string;
  /** MotorBoy Studio adapter: set to "1" to keep prompts/context off public AI services. */
  MOTORBOY_MASCOT_DISABLE_PUBLIC_AI?: string;
  /** ใบรับรอง BigGo Open API — ตั้งด้วย `npm run cf:secret:biggo` (wrangler pages secret put) ห้าม commit ค่าจริง */
  BIGGO_CLIENT_ID?: string;
  BIGGO_CLIENT_SECRET?: string;
  BIGGO_API_DOMAIN?: string;
  BIGGO_AUTH_DOMAIN?: string;
  BIGGO_SEARCH_TYPE?: string;
  /** Server-to-server pricing API token. Never expose to browser or APK. */
  SHOP_PRICING_API_TOKEN?: string;
}

export interface CfContext {
  request: Request;
  env: Env;
  params: Record<string, string>;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<any>) => void;
}

export type Handler = (ctx: CfContext) => Response | Promise<Response>;

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** Fail-closed authorization for trusted server-to-server pricing operations. */
export function authorizePricingService(request: Request, env: Env): Response | null {
  const expected = env.SHOP_PRICING_API_TOKEN || '';
  if (expected.length < 32) return json({ ok: false, error: 'Pricing service is not configured' }, 503);
  const supplied = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(supplied);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0 ? null : json({ ok: false, error: 'Unauthorized' }, 401);
}

export async function readJson(request: Request): Promise<any> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

// ---------- คีย์ Gemini ที่ร้านตั้งเองจากเมนูตั้งค่า (เก็บไว้ในเครื่องร้าน) ----------
// ช่างวางคีย์ในแอป (ตั้งค่า > เชื่อมต่อ AI) คีย์ถูกเก็บใน localStorage ของเครื่องนั้น
// และแนบมากับคำขอผ่านหัวขอนี้ — ฝั่งเซิร์ฟเวอร์ใช้คีย์นี้เป็น "ตัวเลือกแรก" ก่อนคีย์ env/secret
// กฎเหล็ก 3 ข้อ: (1) ห้าม log คีย์ (2) ห้ามส่งคีย์กลับไปใน response (3) ใช้ในหน่วยความจำของคำขอนั้นเท่านั้น
export const CLIENT_KEY_HEADER = 'x-gemini-key';

/** รูปแบบเดียวกับ scripts/cf-secret.mjs และ src/lib/apiKeyUtils.ts — "AIza" + 35 ตัว (รวม 39) */
export const GEMINI_KEY_RE = /^AIza[0-9A-Za-z_\-]{35}$/;

export type GeminiKeySource = 'client' | 'server' | '';

export interface ResolvedGeminiKey {
  key: string;
  /** 'client' = คีย์จากเครื่องร้าน · 'server' = คีย์ที่ตั้งบนเซิร์ฟเวอร์/Cloudflare · '' = ไม่มีเลย */
  source: GeminiKeySource;
}

/** อ่านคีย์ที่แนบมากับคำขอ — รับเฉพาะที่รูปแบบถูก คีย์แปลกปลอมถูกละทิ้ง (ไม่เอาไปยิง API ให้เสียโควตา) */
export function clientGeminiKey(request: Request): string {
  try {
    const raw = (request.headers.get(CLIENT_KEY_HEADER) || '').trim();
    return GEMINI_KEY_RE.test(raw) ? raw : '';
  } catch {
    return '';
  }
}

/** ลำดับความสำคัญ: คีย์ในเครื่องร้าน → คีย์ของเซิร์ฟเวอร์ → ไม่มี (ตกไปสายสำรอง) */
export function resolveGeminiKey(env: Env, request: Request): ResolvedGeminiKey {
  const fromClient = clientGeminiKey(request);
  if (fromClient) return { key: fromClient, source: 'client' };
  const fromServer = (env?.GEMINI_API_KEY || '').trim();
  if (fromServer) return { key: fromServer, source: 'server' };
  return { key: '', source: '' };
}

/** ปิดบังคีย์ — ใช้ตอนต้องพูดถึงคีย์ใน log/UI เท่านั้น ห้ามโชว์เต็ม */
export function maskGeminiKey(key: string): string {
  const k = (key || '').trim();
  if (!k) return '(ยังไม่มีคีย์)';
  if (k.length <= 10) return `${k.slice(0, 2)}…(${k.length} ตัว)`;
  return `${k.slice(0, 6)}…${k.slice(-4)} (${k.length} ตัว)`;
}

/**
 * หัวขอสำหรับเรียก Gemini — แนบคีย์ทางหัวขอ ไม่ใช่ query string
 * (คีย์ใน URL ค้างอยู่ใน log ของพร็อกซี่/ประวัติการเรียกได้ ตอนนี้คีย์มาจากเครื่องช่างยิ่งต้องระวัง)
 */
export function geminiAuthHeaders(key: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'x-goog-api-key': key };
}

/** ตัดอักขระอันตราย/ความยาวเกิน — mirror sanitizeInput ฝั่ง Express */
export function sanitizeInput(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    // ตัดเฉพาะ "<" ที่เปิดแท็ก/คอมเมนต์ HTML จริง (ตามด้วยตัวอักษร / ! ? หรือ /) —
    // เดิมลบ '<' '>' ทุกตัว ทำให้ข้อความช่างเพี้ยน เช่น "ระยะฟรีต้อง <25 มม." กลายเป็น "ต้อง 25 มม."
    .replace(/<(?=[a-zA-Z!/?])/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .slice(0, 20000);
}

export function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? sanitizeInput(value).slice(0, max) : '';
}

export function safeParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** วันปัจจุบัน YYYY-MM-DD ตามเวลาไทย (ใช้จับโควต้ารายวันรีเซ็ตเที่ยงคืนไทย) */
export function bangkokDay(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Rate limit ต่อ IP แบบนับหน้าต่างเวลาใน D1 — เขียน 1 ครั้ง/คำขอที่อนุญาต
 * แผนฟรี D1 เขียนได้ 100k ครั้ง/วัน ซึ่งเหลือเฟือสำหรับร้านเดียว
 * ปกติ D1 ล่มชั่วคราวจะยอมให้คำขอผ่านเพื่อไม่ขวางระบบ; auth ของ PIN ส่ง failClosed=true เพื่อปิดคำขอเมื่อเช็ก rate limit ไม่ได้
 */
export async function rateLimit(env: Env, key: string, limit: number, windowMs: number, failClosed = false): Promise<boolean> {
  const now = Date.now();
  try {
    // One atomic upsert avoids concurrent requests all passing a stale SELECT count.
    // Clamp blocked buckets at `limit`, and reset the count/window together after expiry.
    const row = await env.DB.prepare(
      `INSERT INTO rate_hits (bucket, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET
         count = CASE
           WHEN rate_hits.reset_at <= ? THEN 1
           WHEN rate_hits.count < ? THEN rate_hits.count + 1
           ELSE rate_hits.count
         END,
         reset_at = CASE
           WHEN rate_hits.reset_at <= ? THEN excluded.reset_at
           ELSE rate_hits.reset_at
         END
       WHERE rate_hits.reset_at <= ? OR rate_hits.count < ?
       RETURNING count`
    ).bind(key, now + windowMs, now, limit, now, now, limit).first();
    return Number(row?.count) > 0 && Number(row?.count) <= limit;
  } catch {
    return !failClosed;
  }
}

/**
 * Protect the shared cloud-sync data with the shop-owner PIN. The PIN is read
 * only from the server environment and is never echoed in a response.
 */
export async function authorizeShopInventoryPin(env: Env, request: Request): Promise<Response | null> {
  const expectedPin = typeof env?.SHOP_INVENTORY_PIN === 'string' ? env.SHOP_INVENTORY_PIN.trim() : '';
  if (!expectedPin) {
    return json({ ok: false, error: 'SHOP_INVENTORY_PIN is not configured on the server.' }, 503);
  }

  const suppliedPin = request.headers.get(SHOP_INVENTORY_PIN_HEADER) || '';
  if ((await checkShopInventoryPin(expectedPin, suppliedPin)) === 'valid') return null;

  // Count failed PIN checks only: successful sync requests must not consume the
  // brute-force budget and lock out a shop that syncs frequently.
  if (!(await rateLimit(env, `sync-pin-fail:${clientIp(request)}`, 10, 60_000, true))) {
    return json({ ok: false, error: 'PIN ตรวจสอบถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' }, 429);
  }
  return json({ ok: false, error: 'PIN เจ้าของร้านไม่ถูกต้องหรือไม่ได้ระบุ' }, 401);
}

/** นับโควตา Gemini รายวัน (ไว้ดูใน /api/health — ตัวนับเพื่อวางแผน ดูของจริงที่ AI Studio dashboard) */
export async function bumpQuota(env: Env, kind: 'chat' | 'transcribe'): Promise<void> {
  try {
    const day = bangkokDay();
    await env.DB.prepare(
      `INSERT INTO quota_usage (day, chat, transcribe) VALUES (?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET ${kind} = ${kind} + 1`
    ).bind(day, kind === 'chat' ? 1 : 0, kind === 'transcribe' ? 1 : 0).run();
  } catch {
    // ไม่ขวางคำตอบผู้ใช้ถ้าตัวนับพัง
  }
}

export async function getQuota(env: Env): Promise<{ date: string; chat: number; transcribe: number }> {
  try {
    const day = bangkokDay();
    const row = await env.DB.prepare('SELECT chat, transcribe FROM quota_usage WHERE day = ?').bind(day).first();
    return { date: day, chat: Number(row?.chat) || 0, transcribe: Number(row?.transcribe) || 0 };
  } catch {
    return { date: bangkokDay(), chat: 0, transcribe: 0 };
  }
}

/** แยก data URL (base64) → { mimeType, data } คืน null ถ้ารูปแบบไม่ใช่ */
export function parseDataUrl(raw: unknown): { mimeType: string; data: string } | null {
  if (typeof raw !== 'string') return null;
  const m = raw.match(/^data:([a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}
