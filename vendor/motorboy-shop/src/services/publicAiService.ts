/**
 * MotorBoy Pro - Public AI Fallback Service (NO API KEY REQUIRED)
 *
 * สำรองยาม AI หลัก (Gemini) ใช้งานไม่ได้ โดยไม่ต้องใช้ API key ใดๆ:
 *   1. Pollinations AI  (https://text.pollinations.ai) - แชท AI ฟรี ไม่ใช้คีย์ (ตัวหลักของกลุ่ม public)
 *      แบบนิรนาม ~1 request/15 วิ; ถ้าตั้ง POLLINATIONS_API_KEY (sk_ ฟรี) จะได้โควต้าสูงกว่า
 *   2. DuckDuckGo AI Chat (https://duck.ai)             - แชท AI ฟรี ไม่ใช้คีย์ (ถ้าโดน bot-check จะข้ามอัตโนมัติ)
 *      ไม่มีโควต้าประกาศทางการ — เจอ 429/503 บ่อยโดยเฉพาะ IP ศูนย์ข้อมูล, โดนบล็อกแล้วรอ ~1 ชม.
 *   3. DuckDuckGo Instant Answer                        - ค้นหาความรู้ฟรี ไม่ใช้คีย์ (ตัวสุดท้ายก่อน fallback ในอู่)
 *      ห้าม query เกิน 499 ตัวอักษร
 *
 * หมายเหตุ: Yandex ไม่มี endpoint AI สาธารณะที่เรียกแบบโปรแกรมได้เสถียร
 * จึงใช้ DuckDuckGo Search ทำหน้าที่ "ค้นหาสาธารณะ" แทนในจุดเดียวกัน
 *
 * ไฟล์นี้ตั้งใจให้รันได้ทั้งฝั่ง server (Node/tsx) — ห้ามใช้ window/document ใดๆ
 */

export type PublicAiProvider = 'pollinations' | 'duckchat' | 'ducksearch';

export interface PublicAiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface PublicAiResult {
  provider: PublicAiProvider;
  text: string;
}

const POLLINATIONS_BASE = 'https://text.pollinations.ai';
const DUCKCHAT_STATUS_URL = 'https://duckduckgo.com/duckchat/v1/status';
const DUCKCHAT_CHAT_URL = 'https://duckduckgo.com/duckchat/v1/chat';
const DUCK_ANSWER_URL = 'https://api.duckduckgo.com/';

const DEFAULT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function withTimeout(ms: number): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, done: () => clearTimeout(timer) };
}

function cleanAiText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * กรองคุณภาพคำตอบของ Public AI (Pollinations / DuckDuckGo):
 * ป้องกันข้อความเพี้ยน ภาษาต่างดาวปน ไฟล์ HTML error หรือหลอนตอบผิดบริบทร้านอะไหล่มอเตอร์ไซค์
 */
export function validateThaiPublicAiResponse(text: string, userMessage: string): { valid: boolean; reason?: string } {
  const cleaned = cleanAiText(text);
  if (!cleaned || cleaned.length < 10) {
    return { valid: false, reason: 'too_short' };
  }

  // Reject HTML / proxy / rate-limit error pages
  if (/<(!doctype|html|head|body|script)\b/i.test(cleaned) || /cloudflare|502 bad gateway|429 too many requests|access denied|attention required/i.test(cleaned)) {
    return { valid: false, reason: 'error_page' };
  }

  // Reject replacement chars / binary noise
  if (cleaned.includes('\uFFFD') || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(cleaned)) {
    return { valid: false, reason: 'garbled_encoding' };
  }

  // Check Thai coherence when prompt is Thai
  const userHasThai = /[\u0E00-\u0E7F]/.test(userMessage);
  if (userHasThai) {
    const thaiCount = (cleaned.match(/[\u0E00-\u0E7F]/g) || []).length;
    const cjkOrForeignCount = (cleaned.match(/[\u4E00-\u9FFF\u3040-\u30FF\u0400-\u04FF\u0600-\u06FF]/g) || []).length;
    if (cjkOrForeignCount > 12 && cjkOrForeignCount > thaiCount * 0.4) {
      return { valid: false, reason: 'mixed_foreign_script' };
    }
    if (thaiCount < 6 && cleaned.length > 40) {
      return { valid: false, reason: 'missing_thai_response' };
    }
  }

  // Check repetitive spam loops (same 8+ char substring repeated >= 5 times)
  if (/(.{8,})\1{4,}/.test(cleaned)) {
    return { valid: false, reason: 'repetitive_loop' };
  }

  // Reject blatant non-motorcycle retail hallucinations when asking about shop stock/inventory
  if (/(สต็อก|คลัง|เปิดใหม่|อะไหล่|หมวดไหน)/.test(userMessage) && /(เสื้อผ้าแฟชั่น|เครื่องสำอาง|อาหารเสริม|ขนมขบเคี้ยว|ครีมบำรุง)/.test(cleaned)) {
    return { valid: false, reason: 'off_domain_hallucination' };
  }

  return { valid: true };
}

/**
 * คีย์ Pollinations แบบสมัครฟรี (sk_ ฝั่ง server) — มีแล้วโควต้าสูงกว่า ไม่มีก็ใช้แบบนิรนามได้
 * อ่านจาก env ฝั่ง server เท่านั้น (ไฟล์นี้ถูก import โดย server.ts เท่านั้น)
 */
function getPollinationsKey(): string {
  try {
    return (typeof process !== 'undefined' && process.env?.POLLINATIONS_API_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * 1) Pollinations AI — OpenAI-compatible endpoint
 * แบบนิรนาม: ~1 request / 15 วินาที (fair use, โดนบีบก่อนเมื่อเซิร์ฟเวอร์แน่น)
 * แบบมีคีย์ sk_: โควต้าสูงกว่า (Pollen) — ตั้ง POLLINATIONS_API_KEY แล้วระบบจะแนบคีย์ให้เอง
 */
export async function fetchPollinationsChat(
  messages: PublicAiMessage[],
  timeoutMs = 45_000,
): Promise<string> {
  const apiKey = getPollinationsKey();
  const authHeaders: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  // วิธีหลัก: POST แบบ OpenAI-compatible (รองรับ system prompt + history)
  try {
    const { signal, done } = withTimeout(timeoutMs);
    try {
      const res = await fetch(`${POLLINATIONS_BASE}/openai`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          model: 'openai',
          messages: messages.map((m) => ({ role: m.role, content: m.content })).slice(-10),
          stream: false,
          private: true,
        }),
      });
      if (!res.ok) throw new Error(`Pollinations POST status ${res.status}`);
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = cleanAiText(data.choices?.[0]?.message?.content);
      if (text) return text;
      throw new Error('Pollinations POST returned empty content');
    } finally {
      done();
    }
  } catch (postErr) {
    // วิธีสำรอง: GET plain-text (เรียบง่ายสุด เสถียรสุด)
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const system = messages.find((m) => m.role === 'system');
    const prompt = `${lastUser?.content || 'สวัสดี'}`.slice(0, 3000);
    const url =
      `${POLLINATIONS_BASE}/${encodeURIComponent(prompt)}?model=openai` +
      (system ? `&system=${encodeURIComponent(system.content.slice(0, 2000))}` : '') +
      (apiKey ? `&key=${encodeURIComponent(apiKey)}` : '');
    const { signal, done } = withTimeout(timeoutMs);
    try {
      const res = await fetch(url, { signal, headers: { 'User-Agent': DEFAULT_UA } });
      if (!res.ok) throw new Error(`Pollinations GET status ${res.status}`);
      const text = cleanAiText(await res.text());
      if (!text) throw new Error('Pollinations GET returned empty content');
      return text;
    } finally {
      done();
    }
  }
}

/**
 * 2) DuckDuckGo AI Chat (duck.ai) — ฟรี ไม่ใช้คีย์ แต่ต้องแลก VQD token ก่อน
 * ถ้าโดน bot-check / endpoint เปลี่ยน จะ throw เพื่อให้ cascade ข้ามไปตัวถัดไป
 */
export async function fetchDuckChat(
  messages: PublicAiMessage[],
  timeoutMs = 30_000,
): Promise<string> {
  // ขั้น 1: ขอ VQD token
  const { signal: s1, done: d1 } = withTimeout(15_000);
  let vqd = '';
  try {
    const statusRes = await fetch(DUCKCHAT_STATUS_URL, {
      signal: s1,
      headers: { 'x-vqd-accept': '1', 'User-Agent': DEFAULT_UA },
    });
    if (!statusRes.ok) throw new Error(`DuckChat status ${statusRes.status}`);
    vqd = statusRes.headers.get('x-vqd-4') || '';
    if (!vqd) throw new Error('DuckChat VQD token missing (likely bot-check)');
  } finally {
    d1();
  }

  // ขั้น 2: ส่งแชท
  const { signal: s2, done: d2 } = withTimeout(timeoutMs);
  try {
    const chatRes = await fetch(DUCKCHAT_CHAT_URL, {
      method: 'POST',
      signal: s2,
      headers: {
        'Content-Type': 'application/json',
        'x-vqd-4': vqd,
        'User-Agent': DEFAULT_UA,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: messages.map((m) => ({ role: m.role, content: m.content })).slice(-10),
      }),
    });
    if (!chatRes.ok) throw new Error(`DuckChat chat status ${chatRes.status}`);
    const raw = await chatRes.text();

    // ตอบกลับเป็น SSE: data: {"message": "..."} หรือ data: {"choices":[{"delta":{"content":"..."}}]}
    const parts: string[] = [];
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload) as {
          message?: string;
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        };
        if (typeof parsed.message === 'string') parts.push(parsed.message);
        else {
          const c = parsed.choices?.[0]?.delta?.content || parsed.choices?.[0]?.message?.content;
          if (c) parts.push(c);
        }
      } catch {
        // ข้ามบรรทัดที่ parse ไม่ได้
      }
    }
    const text = cleanAiText(parts.join(''));
    if (!text) throw new Error('DuckChat returned empty content');
    return text;
  } finally {
    d2();
  }
}

/**
 * 3) DuckDuckGo Instant Answer — ค้นหาความรู้ฟรี ไม่ใช้คีย์ (JSON เบาๆ)
 * คืน null ถ้าไม่มีคำตอบ (ให้ cascade ตกไป local fallback ของอู่)
 */
export async function fetchDuckInstantAnswer(
  query: string,
  timeoutMs = 12_000,
): Promise<string | null> {
  const q = query.trim().slice(0, 300);
  if (!q) return null;
  const { signal, done } = withTimeout(timeoutMs);
  try {
    const res = await fetch(
      `${DUCK_ANSWER_URL}?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
      { signal, headers: { 'User-Agent': DEFAULT_UA } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      AbstractText?: string;
      AbstractSource?: string;
      Answer?: string;
      Definition?: string;
      RelatedTopics?: Array<{ Text?: string; Topics?: Array<{ Text?: string }> }>;
    };
    const lines: string[] = [];
    if (data.AbstractText) {
      lines.push(data.AbstractText);
      if (data.AbstractSource) lines.push(`(ที่มา: ${data.AbstractSource})`);
    } else if (data.Answer) {
      lines.push(data.Answer);
    } else if (data.Definition) {
      lines.push(data.Definition);
    }
    if (lines.length === 0 && Array.isArray(data.RelatedTopics)) {
      for (const t of data.RelatedTopics.slice(0, 3)) {
        if (t.Text) lines.push(`• ${t.Text}`);
        else if (Array.isArray(t.Topics)) {
          for (const sub of t.Topics.slice(0, 2)) {
            if (sub.Text) lines.push(`• ${sub.Text}`);
          }
        }
      }
    }
    if (lines.length === 0) return null;
    return (
      `🔍 ผลการค้นหาสาธารณะ (DuckDuckGo) สำหรับ "${q}":\n` +
      lines.join('\n').slice(0, 1500) +
      `\n\n(หมายเหตุ: นี่คือข้อมูลค้นหาสำรอง ไม่ใช่คำวินิจฉัยของช่าง — ถ้าต้องการวิเคราะห์ละเอียด กรุณาสลับไปใช้ Gemini ครับลูกพี่)`
    );
  } catch {
    return null;
  } finally {
    done();
  }
}

export interface PublicAiCascadeOptions {
  systemInstruction: string;
  history?: Array<{ role: string; content: string }>;
  userMessage: string;
  /** ข้อความผู้ใช้ฉบับเต็ม (รวมบริบทประวัติ) ใช้เฉพาะตอนค้นหา */
  searchQuery?: string;
  /** รองรับรูป/เสียงไหม — public AI เป็นข้อความล้วน จะเติมโน้ตเตือนให้ AI ตอบตามข้อความ */
  hasMedia?: boolean;
  /** เพดานต่อ "หนึ่ง provider" (ค่าเดิม 45 วิ) */
  timeoutMs?: number;
  /**
   * เพดานระดับ "ทั้งชั้น" (Pollinations + DuckChat + DuckSearch รวมกัน)
   * แผนแคสเคด v2 กำหนดเพดานต่อชั้น ไม่ใช่ต่อ provider — ไม่ส่งค่านี้จะได้พฤติกรรมเดิม
   */
  deadlineMs?: number;
  onBeforeEmit?: (provider: PublicAiProvider) => void;
  onChunk?: (text: string) => void;
}

/** ส่งข้อความเป็นก้อนๆ เพื่อคงอารมณ์ streaming ฝั่ง SSE */
function emitInChunks(text: string, onChunk?: (text: string) => void, size = 500): void {
  if (!onChunk) return;
  for (let i = 0; i < text.length; i += size) {
    onChunk(text.slice(i, i + size));
  }
}

/**
 * ไล่ลอง AI สาธารณะตามลำดับ: Pollinations → DuckChat → DuckSearch
 * คืน null ถ้าใช้ไม่ได้ทั้งหมด (ให้ caller ตกไป local fallback ของอู่)
 */
export async function tryPublicAiCascade(
  options: PublicAiCascadeOptions,
): Promise<PublicAiResult | null> {
  const {
    systemInstruction,
    history = [],
    userMessage,
    searchQuery,
    hasMedia = false,
    timeoutMs = 45_000,
    deadlineMs,
    onBeforeEmit,
    onChunk,
  } = options;

  // เพดานระดับชั้น: แต่ละ provider ได้เวลา = min(เพดานของตัวเอง, เวลาที่เหลือของทั้งชั้น)
  // เหลือต่ำกว่า AI_MIN_ATTEMPT_MS ถือว่าไม่คุ้มจะเริ่ม → ข้ามไปชั้นออฟไลน์ให้ร้านได้คำตอบไว
  const tierStartedAt = Date.now();
  const providerBudget = (own: number): number => {
    // ส่ง deadlineMs มาเมื่อไหร่ถือเป็นเพดานขาดตัว (รวม 0 = หมดงบแล้ว ห้ามตีความว่าไม่จำกัด)
    const left = deadlineMs === undefined ? Infinity : Math.max(0, deadlineMs - (Date.now() - tierStartedAt));
    const budget = Math.min(own, timeoutMs, left);
    return budget >= 2_000 ? budget : 0;
  };

  const mediaNote = hasMedia
    ? '\n[หมายเหตุระบบ: ผู้ใช้แนบรูปภาพ/เสียงมาด้วย แต่ช่องทางสำรองนี้อ่านไฟล์แนบไม่ได้ ให้ตอบจากข้อความและบริบทเท่านั้น แล้วแนะนำให้สลับไป Gemini เพื่อวิเคราะห์รูป]'
    : '';
  const messages: PublicAiMessage[] = [
    { role: 'system', content: `${systemInstruction}${mediaNote}`.slice(0, 6000) },
  ];
  for (const h of history.slice(-6)) {
    const content = typeof h.content === 'string' ? h.content : '';
    if (!content.trim()) continue;
    messages.push({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      content: content.slice(0, 2000),
    });
  }
  messages.push({ role: 'user', content: userMessage.slice(0, 4000) });

  // 1) Pollinations AI
  try {
    const budget = providerBudget(timeoutMs);
    if (!budget) throw new Error('หมดเพดานเวลาของชั้น AI สาธารณะก่อนเริ่ม Pollinations');
    console.log('[PublicAI] Trying Pollinations (no key)...');
    const text = await fetchPollinationsChat(messages, budget);
    const check = validateThaiPublicAiResponse(text, userMessage);
    if (!check.valid) {
      throw new Error(`Pollinations failed quality filter: ${check.reason}`);
    }
    console.log('[PublicAI] Pollinations success (quality passed)');
    onBeforeEmit?.('pollinations');
    emitInChunks(text, onChunk);
    return { provider: 'pollinations', text };
  } catch (err) {
    console.warn('[PublicAI] Pollinations rejected/failed:', (err as Error)?.message || err);
  }

  // 2) DuckDuckGo AI Chat
  try {
    const budget = providerBudget(Math.min(timeoutMs, 30_000));
    if (!budget) throw new Error('หมดเพดานเวลาของชั้น AI สาธารณะก่อนเริ่ม DuckChat');
    console.log('[PublicAI] Trying DuckDuckGo Chat (no key)...');
    const text = await fetchDuckChat(messages, budget);
    const check = validateThaiPublicAiResponse(text, userMessage);
    if (!check.valid) {
      throw new Error(`DuckChat failed quality filter: ${check.reason}`);
    }
    console.log('[PublicAI] DuckChat success (quality passed)');
    onBeforeEmit?.('duckchat');
    emitInChunks(text, onChunk);
    return { provider: 'duckchat', text };
  } catch (err) {
    console.warn('[PublicAI] DuckChat rejected/failed:', (err as Error)?.message || err);
  }

  // 3) DuckDuckGo ค้นหาความรู้
  try {
    // เดิมไม่ส่ง timeout ให้ขั้นนี้เลย (ใช้ default 12 วิ ของตัวเอง) — เพดานชั้นจึงคุมไม่ถึง
    const budget = providerBudget(12_000);
    if (!budget) throw new Error('หมดเพดานเวลาของชั้น AI สาธารณะก่อนเริ่ม DuckSearch');
    const text = await fetchDuckInstantAnswer(searchQuery || userMessage, budget);
    if (text) {
      console.log('[PublicAI] DuckSearch success');
      onBeforeEmit?.('ducksearch');
      emitInChunks(text, onChunk);
      return { provider: 'ducksearch', text };
    }
  } catch (err) {
    console.warn('[PublicAI] DuckSearch failed:', (err as Error)?.message || err);
  }

  return null;
}

export interface PublicAiStatus {
  needsKey: false;
  providers: Array<{
    id: PublicAiProvider;
    name: string;
    reachable: boolean;
    note: string;
  }>;
}

/** เช็คสถานะแบบเบาๆ (ไม่สิ้นเปลือง generation): แค่ทดสอบว่าปลายทางตอบสนอง */
export async function getPublicAiStatus(timeoutMs = 10_000): Promise<PublicAiStatus> {
  const [pollinationsOk, duckChatOk, duckSearchOk] = await Promise.all([
    (async () => {
      try {
        const { signal, done } = withTimeout(timeoutMs);
        try {
          const res = await fetch(POLLINATIONS_BASE, { signal, headers: { 'User-Agent': DEFAULT_UA } });
          return res.ok;
        } finally {
          done();
        }
      } catch {
        return false;
      }
    })(),
    (async () => {
      try {
        const { signal, done } = withTimeout(timeoutMs);
        try {
          const res = await fetch(DUCKCHAT_STATUS_URL, {
            signal,
            headers: { 'x-vqd-accept': '1', 'User-Agent': DEFAULT_UA },
          });
          // ถือว่า reachable ถ้า server ตอบ (แม้จะได้ bot-check challenge กลับมา)
          return res.ok || res.status === 202;
        } finally {
          done();
        }
      } catch {
        return false;
      }
    })(),
    (async () => {
      try {
        const { signal, done } = withTimeout(timeoutMs);
        try {
          const res = await fetch(
            `${DUCK_ANSWER_URL}?q=test&format=json&no_html=1`,
            { signal, headers: { 'User-Agent': DEFAULT_UA } },
          );
          return res.ok;
        } finally {
          done();
        }
      } catch {
        return false;
      }
    })(),
  ]);

  const hasPollenKey = getPollinationsKey().length > 0;

  return {
    needsKey: false,
    providers: [
      {
        id: 'pollinations',
        name: 'Pollinations AI (แชทฟรี ไม่ใช้คีย์)',
        reachable: pollinationsOk,
        note: pollinationsOk
          ? (hasPollenKey ? 'พร้อมใช้งาน (มีคีย์ โควต้าสูง)' : 'พร้อมใช้งาน (นิรนาม ~1 ครั้ง/15 วิ)')
          : 'ติดต่อไม่ได้ชั่วคราว',
      },
      {
        id: 'duckchat',
        name: 'DuckDuckGo AI Chat (แชทฟรี ไม่ใช้คีย์)',
        reachable: duckChatOk,
        note: duckChatOk
          ? 'ปลายทางตอบสนอง (อาจติด bot-check บางช่วง ระบบจะข้ามอัตโนมัติ)'
          : 'ติดต่อไม่ได้ชั่วคราว',
      },
      {
        id: 'ducksearch',
        name: 'DuckDuckGo Search (ค้นหาฟรี ไม่ใช้คีย์)',
        reachable: duckSearchOk,
        note: duckSearchOk ? 'พร้อมใช้งาน' : 'ติดต่อไม่ได้ชั่วคราว',
      },
    ],
  };
}
