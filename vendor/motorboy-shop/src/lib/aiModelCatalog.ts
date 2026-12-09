/**
 * แคตตาล็อก "โมเดลอัตโนมัติตามฟังก์ชัน" — ฟรีทุกตัว ไม่ต้องใส่คีย์เพิ่ม
 *
 * ทำไมต้องมีไฟล์เดียว: เดิมลำดับโมเดล Gemini กระจัดกระจาย 3 ที่ (server.ts / functions/api/chat.ts /
 * functions/api/voice-note/transcribe.ts) และคนละชุดกันด้วย ทำให้พอโควต้าฟรีของโมเดลหนึ่งหมด
 * อีกฝั่งไม่ได้ลองตัวถัดไป — ตอนนี้ทุกที่ถามแคตตาล็อกนี้ที่เดียว:
 *
 *   งานแชท/วินิจฉัย   -> Gemini ฟรีแคสเคด -> Workers AI (llama-3.1-8b) -> ชุดสำรองไม่ใช้คีย์ -> สำรองในเครื่อง
 *   งานวิเคราะห์รูป   -> Gemini ฟรีแคสเคด -> Workers AI (llama-3.2-11b-vision) -> (ชุดสำรองอ่านรูปไม่ได้ จะบอกตรงๆ)
 *   งานถอดเสียงโน๊ต   -> Gemini ฟรีแคสเคด -> Workers AI Whisper (route เฉพาะ) -> แจ้งให้พิมพ์แทนเมื่อทุกชั้นล้ม
 *
 * ไฟล์นี้ "ห้าม" import อะไรอื่น และห้ามใช้ window/document — เพราะทั้งฝั่ง Node (server.ts),
 * Cloudflare Functions และฝั่งเบราว์เซอร์ต้องใช้ร่วมกันได้หมด (มีเทสต์ล็อกไว้ใน scripts/ai-key-test.ts)
 */

export type AiTask = 'chat' | 'vision' | 'transcribe';

export const AI_TASK_LABELS: Record<AiTask, string> = {
  chat: 'แชท / วินิจฉัยอาการ / ประเมินราคา',
  vision: 'วิเคราะห์รูปและเฟรมวิดีโอ',
  transcribe: 'ถอดเสียงสมุดโน๊ตช่าง',
};

/**
 * Gemini สายฟรี — ลองเรียงตามลำดับต่อ "ชนิดงาน" ตัวไหนโควต้าหมด/ปฏิเสธ ขึ้นตัวถัดไปเอง
 * (ชื่อโมเดลยุค 2026 ที่ฝั่งเซิร์ฟเวอร์ใช้อยู่เดิม + สาย flash ฟรีที่เป็นที่พึ่งสุดท้าย)
 */
export const GEMINI_FREE_MODELS: Record<AiTask, string[]> = {
  chat: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  vision: ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  transcribe: ['gemini-3.5-transcribe', 'gemini-2.5-flash', 'gemini-2.0-flash'],
};

/**
 * Cloudflare Workers AI — โควต้าฟรีรายวัน ผูกอัตโนมัติตอน deploy บน Pages (ไม่ต้องใส่คีย์)
 * ไม่มีในโหมดรันเครื่องตัวเอง (npm run dev) — สถานะในหน้าตั้งค่าจะบอกตรงๆ แบบนั้น
 */
export const WORKERS_AI_MODELS: Record<AiTask, string[]> = {
  chat: ['@cf/meta/llama-3.1-8b-instruct'],
  vision: ['@cf/meta/llama-3.2-11b-vision-instruct'],
  // whisper สำหรับเสียงอยู่ใน voice-note/transcribe.ts เป็น route เฉพาะ ไม่ใช่โมเดล chat/transcribe ทั่วไป
  // จึงไม่ใส่ใน cascade catalog กลาง; route นั้นมี regression tests สำหรับ base64/bytes input และเพดานขนาดแยกต่างหาก
  transcribe: [],
};

/** ชุดสำรองไม่ใช้คีย์ (Pollinations -> DuckDuckGo) — แชทข้อความล้วน อ่านรูป/ถอดเสียงไม่ได้ */
export const PUBLIC_AI_TASKS: Record<AiTask, boolean> = {
  chat: true,
  vision: false,
  transcribe: false,
};

/**
 * แผนแคสเคดกลาง v2 — "เรียงตามประสิทธิภาพ ตัวดีที่สุดก่อน แล้วรองลง/ตัวสำรอง จบที่ออฟไลน์ท้ายสุด"
 * ทั้งฝั่ง Express และ Pages Functions ต้องเดินตามตารางนี้ที่เดียว (เทสต์ล็อกไว้ใน cf-functions-test):
 *   timeoutMs   = เพดานเวลาของชั้นนั้น (เกินแล้วตัดไปชั้นถัดไปทันที — กันอาการค้างเงียบไม่มีคำตอบ)
 *   delayBeforeMs = จังหวะหายใจก่อนเริ่มชั้นนั้น (กันยิงรัวใส่providerที่เพิ่งล้ม + ให้สตรีมตัวก่อนหน้าได้จบ)
 * ชั้น offline-isan timeout = 0 เพราะรันในเครื่องล้วน ตอบได้เสมอ ไม่มีวันล้ม
 */
export interface CascadeTierSpec {
  id: 'gemini' | 'workers-ai' | 'public-ai' | 'offline-isan';
  label: string;
  timeoutMs: number;
  delayBeforeMs: number;
}

export const CASCADE_TIERS: CascadeTierSpec[] = [
  { id: 'gemini', label: 'Gemini แคสเคดฟรีเรียงตามประสิทธิภาพ (คีย์ร้าน/เซิร์ฟเวอร์)', timeoutMs: 15_000, delayBeforeMs: 0 },
  { id: 'workers-ai', label: 'Cloudflare Workers AI (ฟรี ไม่ต้องใช้คีย์)', timeoutMs: 20_000, delayBeforeMs: 500 },
  { id: 'public-ai', label: 'AI สาธารณะไม่ใช้คีย์ (Pollinations → DuckDuckGo)', timeoutMs: 20_000, delayBeforeMs: 600 },
  { id: 'offline-isan', label: 'น้องบอยออฟไลน์ — AI ออฟไลน์ภาษาอีสานของร้าน โมเดล Local-0.1 (ตอบเสมอ)', timeoutMs: 0, delayBeforeMs: 200 },
];

export function cascadeTier(id: CascadeTierSpec['id']): CascadeTierSpec {
  const t = CASCADE_TIERS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown cascade tier: ${id}`);
  return t;
}

/** เพดานเวลาต่อ "หนึ่งโมเดล Gemini" — คีย์พัง/เน็ตค้างต้องตัดภายในเวลานี้ แล้วไปตัวถัดไป */
export const GEMINI_PER_MODEL_TIMEOUT_MS = 15_000;
/** จังหวะหายใจระหว่างโมเดล Gemini ในแคสเคดเดียวกัน */
export const GEMINI_BETWEEN_MODELS_DELAY_MS = 350;

/**
 * งบเวลารวม "ทั้งสาย" ก่อนยอมตกไปชั้นออฟไลน์ (Local-0.1)
 *
 * ทำไมต้องมี: เพดานต่อ attempt อย่างเดียวทำให้ worst case รวมยาวเกินที่หน้าร้านรับได้
 * (Gemini 4 โมเดล × 15 วิ + Workers AI 20 วิ + AI สาธารณะทั้งชั้น ≈ 135 วิ) — ร้านรอ 2 นาทีกว่า
 * จะได้คำตอบทั้งที่มีตัวตอบในเครื่องอยู่แล้ว ตัวเลขนี้คือเพดาน "รวมทุกชั้นออนไลน์"
 * ทั้งฝั่ง Express และ Pages Functions ต้องใช้ค่าเดียวกัน (เทสต์ล็อกไว้ใน cf-functions-test)
 */
export const AI_TOTAL_BUDGET_MS = 40_000;
/** เพดานขั้นต่ำของการลองหนึ่งครั้ง — เหลือเวลาน้อยกว่านี้ไม่ต้องเริ่ม ให้ไปชั้นถัดไปเลย */
export const AI_MIN_ATTEMPT_MS = 2_000;

/** เวลาที่เหลือในงบทั้งสาย (มิลลิวินาที) — นับจากตอนที่คำขอเริ่มเดินแคสเคด */
export function budgetLeft(startedAt: number, now: number = Date.now()): number {
  return Math.max(0, AI_TOTAL_BUDGET_MS - (now - startedAt));
}

/**
 * เพดานเวลาจริงของ attempt นี้ = min(เพดานของชั้น, เวลาที่เหลือในงบทั้งสาย)
 * คืน 0 ถ้าเหลือเวลาน้อยเกินกว่าจะเริ่ม (ให้ caller ข้ามไปชั้นถัดไปทันที)
 */
export function attemptBudget(startedAt: number, tierTimeoutMs: number, now: number = Date.now()): number {
  const left = budgetLeft(startedAt, now);
  if (left < AI_MIN_ATTEMPT_MS) return 0;
  return tierTimeoutMs > 0 ? Math.max(AI_MIN_ATTEMPT_MS, Math.min(tierTimeoutMs, left)) : 0;
}

/** เหลืองบพอจะลองชั้นออนไลน์ถัดไปไหม — false = ไป Local-0.1 ได้เลย อย่าให้ร้านรอ */
export function hasBudget(startedAt: number, now: number = Date.now()): boolean {
  return budgetLeft(startedAt, now) >= AI_MIN_ATTEMPT_MS;
}

/** ดูชนิดงานจากคำขอ — ใช้ทั้งสองฝั่งเซิร์ฟเวอร์เพื่อเลือกชุดโมเดลให้อัตโนมัติ */
export function detectAiTask(input: {
  hasImages?: boolean;
  hasVideos?: boolean;
  isTranscribe?: boolean;
}): AiTask {
  if (input.isTranscribe) return 'transcribe';
  if (input.hasImages || input.hasVideos) return 'vision';
  return 'chat';
}

/**
 * ประกอบลำดับโมเดลที่ต้องลอง: โมเดลที่ร้านจิ้มไว้ -> โมเดลที่เซิร์ฟเวอร์ตั้ง -> แคตตาล็อกฟรีตามงาน
 * (ตัดตัวซ้ำออก รักษาลำดับ — ตัวแรกที่สำคัญสุด เพราะคือตัวที่ร้าน/เซิร์ฟเวอร์เลือกเอง)
 */
export function modelCascadeFor(
  task: AiTask,
  preferred?: string,
  serverDefault?: string,
  catalog: Record<AiTask, string[]> = GEMINI_FREE_MODELS
): string[] {
  const list = [preferred || '', serverDefault || '', ...(catalog[task] || [])].filter((m) => typeof m === 'string' && m.trim() !== '');
  return list.filter((m, i) => list.indexOf(m) === i);
}

/** บรรทัดสรุปสำหรับหน้าตั้งค่า: งานแต่ละอย่างใช้โมเดลไหนอัตโนมัติ (ไม่ต้องให้ลูกพี่เลือกเอง) */
export function autoModelsSummary(): Array<{
  task: AiTask;
  label: string;
  gemini: string;
  workersAi: string;
  publicAi: string;
}> {
  return (Object.keys(AI_TASK_LABELS) as AiTask[]).map((task) => ({
    task,
    label: AI_TASK_LABELS[task],
    gemini: (GEMINI_FREE_MODELS[task] || [])[0] || '—',
    workersAi: (WORKERS_AI_MODELS[task] || [])[0] || '—',
    publicAi: PUBLIC_AI_TASKS[task] ? 'แชทข้อความ (ชุดสำรอง)' : '—',
  }));
}

/** ข้อความไทยสั้นๆ ไว้โชว์ใต้การ์ดผู้ให้บริการ: "โมเดลอัตโนมัติ: แชท=…, รูป=…, เสียง=…" */
export function autoModelsLine(provider: 'gemini' | 'workers' | 'public'): string {
  if (provider === 'gemini') {
    return `โมเดลอัตโนมัติตามงาน — แชท: ${GEMINI_FREE_MODELS.chat[0]}, รูป/วิดีโอ: ${GEMINI_FREE_MODELS.vision[0]}, ถอดเสียง: ${GEMINI_FREE_MODELS.transcribe[0]} (โควต้าตัวไหนหมดขึ้นตัวถัดไปเอง)`;
  }
  if (provider === 'workers') {
    return `โมเดลอัตโนมัติตามงาน — แชท: ${WORKERS_AI_MODELS.chat[0]}, รูป/วิดีโอ: ${WORKERS_AI_MODELS.vision[0]} (ถอดเสียง: ไม่มีในสายนี้ โน๊ตเสียงใช้ Gemini/ไมค์เบราว์เซอร์)`;
  }
  return 'โมเดลอัตโนมัติ: แชทข้อความล้วน (อ่านรูป/ถอดเสียงไม่ได้ — ไว้สำรองตอน Gemini เกินโควต้า)';
}
