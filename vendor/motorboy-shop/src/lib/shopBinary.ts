/**
 * "ภาษา binary" ของร้าน = รหัสไบนารี 12 บิต ต่อ 1 คำศัพท์ (มติลูกพี่)
 * ------------------------------------------------------------------
 * ทำไมต้องมี: แชทคนละเซชัน / AI คนละตัว / โน้ตที่ช่างจดไว้ ต้องชี้ไปคำเดียวกันเป๊ะ
 * เลขเลยต้อง **คงที่ตลอดไป** — เพิ่มคำใหม่ต่อท้ายเท่านั้น (append-only) ห้ามเลื่อนเลข
 *
 * กติกาใช้งาน (ออกแบบให้ใช้ง่ายที่สุด — แตะ ไม่ต้องพิมพ์):
 *  - ในแอป: แตะคำในแผงพจนานุกรม ⇒ ระบบใส่รหัสให้เอง ช่างไม่ต้องพิมพ์เลข 12 ตัว
 *  - ถ้าจะพิมพ์เอง: `#b000000000001` หรือ `#b0000 0000 0001` (เว้นวรรคกลุ่ม 4 บิตได้) หรือ `#1` (เลขฐานสิบสั้น ๆ)
 *  - ต่อท้ายด้วย `ชิ้น` หรือ `ชุด` เพื่อบอกว่าจะเปลี่ยนชิ้นเดียวหรือยกชุด
 *  - เจอรหัสที่ไม่รู้จัก ⇒ ได้เหตุผลภาษาไทยเสมอ ห้ามเงียบ (กติกาไม่มี silent failure ของร้าน)
 */
import {
  SHOP_TERMS,
  SHOP_TERMS_COUNT,
  normalizeShopWord,
  shopTermByBinary,
  type ShopMode,
  type ShopTerm,
} from '../data/shopDictionary';

/** ความยาวรหัส = 12 บิต (4,096 ช่อง — เหลือเฟือสำหรับศัพท์ร้านทั้งชีวิต) */
export const BINARY_BITS = 12;

export type ShopBinaryOk<T> = { ok: true; value: T } | { ok: false; reason: string };

/** เลขไบนารี → เลขฐานสิบ (ไว้รับรหัสสั้นแบบ `#1`) */
export function binaryToNumber(binary: string): number {
  const digits = normalizeShopWord(binary).replace(/^b/, '');
  if (!/^[01]{1,12}$/.test(digits)) return NaN;
  return parseInt(digits, 2);
}

/** เลขฐานสิบ → รหัสไบนารี 12 บิต (เติม 0 ข้างหน้าให้ครบ) */
export function numberToBinary(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 2 ** BINARY_BITS) return '';
  return Math.floor(n).toString(2).padStart(BINARY_BITS, '0');
}

/** รหัสไบนารีของคำหนึ่ง ๆ (คำที่ไม่มีในพจนานุกรม ⇒ ว่างเปล่า + เหตุผลไทย) */
export function termToBinary(termOrId: ShopTerm | string): ShopBinaryOk<string> {
  const id = typeof termOrId === 'string' ? termOrId : termOrId.id;
  const term = SHOP_TERMS.find((t) => t.id === id);
  if (!term) {
    return { ok: false, reason: `ยังไม่เจอคำ "${id}" ในพจนานุกรมร้านครับ — เพิ่มคำใหม่ได้ที่ท้ายตาราง (ห้ามแก้เลขเดิม)` };
  }
  return { ok: true, value: term.binary };
}

/**
 * อ่านรหัสไบนารี → คำศัพท์ (ทนช่องว่าง/ขีด/ตัวพิมพ์ใหญ่เล็ก/ขึ้นต้นด้วย b)
 * ใช้ทั้งตอน AI อ่านแชท และตอนช่างวางรหัสจากที่อื่น
 */
export function binaryToTerm(raw: string): ShopBinaryOk<ShopTerm> {
  const cleaned = normalizeShopWord(raw).replace(/^#?b?/, '');
  if (!cleaned) return { ok: false, reason: 'ยังไม่ได้ใส่รหัสครับ — แตะคำในแผงพจนานุกรมได้เลย ไม่ต้องพิมพ์เลข' };
  if (!/^[01]+$/.test(cleaned)) {
    return { ok: false, reason: `"${raw}" ไม่ใช่เลข 0/1 ครับ — รหัสร้านใช้แค่เลข 0 กับ 1 (เช่น #b000000000001 = ผ้าเบรกหน้า)` };
  }
  if (cleaned.length > BINARY_BITS) {
    return { ok: false, reason: `รหัสยาวเกิน ${BINARY_BITS} หลักครับ (${cleaned.length} หลัก) — น่าจะพิมพ์ติดกันหลายคำ` };
  }
  const padded = cleaned.padStart(BINARY_BITS, '0');
  const term = shopTermByBinary(padded);
  if (!term) {
    return {
      ok: false,
      reason: `รหัส #b${padded} ยังไม่มีในพจนานุกรมร้านครับ (มีอยู่ ${SHOP_TERMS_COUNT} คำ) — ถ้าเป็นคำใหม่บอกได้ เดี๋ยวเพิ่มต่อท้ายตารางโดยไม่เลื่อนเลขเดิม`,
    };
  }
  return { ok: true, value: term };
}

/** รหัสแบบพิมพ์ในแชท: `#b000000000001` */
export function binaryTag(term: ShopTerm): string {
  return `#b${term.binary}`;
}

/** รหัสแบบกลุ่ม 4 บิต ให้อ่านง่าย: `0000 0000 0001` */
export function binaryGrouped(term: ShopTerm): string {
  return term.binary.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * อ่านแท็กรหัสจากข้อความแชท — เจอทุกแท็กในประโยค
 * รองรับ: `#b000000000001` · `#b0000 0000 0001` · `#1` (ฐานสิบสั้น)
 */
export function parseBinaryTags(text: string): Array<{ tag: string; term?: ShopTerm; reason?: string }> {
  const raw = String(text || '');
  const out: Array<{ tag: string; term?: ShopTerm; reason?: string }> = [];
  // สองแบบที่รับ: `#b000000000001` (ไบนารี 0/1) กับ `#1` (เลขที่คำในตาราง แบบสั้น)
  const re = /#b[0-9](?:[\s-]*[0-9]){0,15}|#\d{1,4}(?![\d])/g;
  const hits = raw.match(re) || [];
  for (const tag of hits) {
    if (tag.startsWith('#b')) {
      const res = binaryToTerm(tag);
      out.push(res.ok === true ? { tag, term: res.value } : { tag, reason: res.reason });
      continue;
    }
    // รหัสสั้นแบบฐานสิบ เช่น #1 = คำที่ 1 ในตาราง
    const bin = numberToBinary(Number(tag.replace(/[^0-9]/g, '')));
    if (!bin) {
      out.push({ tag, reason: `รหัสสั้น ${tag} เกินจำนวนคำในพจนานุกรมครับ (มี ${SHOP_TERMS_COUNT} คำ)` });
      continue;
    }
    const res = binaryToTerm(bin);
    out.push(res.ok === true ? { tag, term: res.value } : { tag, reason: res.reason });
  }
  return out;
}

/** อ่านโหมดจากข้อความ ("ชิ้น" / "ชุด") — ค่าเริ่มต้นไม่เดา: คืน null ให้ชั้นบนถามต่อ */
export function parseModeFromText(text: string): ShopMode | null {
  const t = normalizeShopWord(text);
  if (!t) return null;
  if (/(ยกชุด|ครบชุด|เป็นชุด|ทั้งชุด|^ชุด$|ชุด$|1lot|lot)/.test(t)) return 'set';
  if (/(ชิ้นเดียว|ตัวเดียว|1ชิ้น|1pc|pc$|^ชิ้น$|ชิ้น$)/.test(t)) return 'single';
  return null;
}

/**
 * ตรวจสุขภาพตารางศัพท์ (รันในเทสต์ + ตอนเปิดแผงพจนานุกรม):
 * เลขซ้ำ / เลขไม่ครบ 12 บิต / เลขไม่เรียง = พังสัญญา append-only ⇒ บอกเหตุผลภาษาไทย
 */
export function auditShopBinary(): ShopBinaryOk<{ count: number }> {
  const seen = new Map<string, string>();
  for (const t of SHOP_TERMS) {
    if (!/^[01]{12}$/.test(t.binary)) {
      return { ok: false, reason: `คำ "${t.th}" มีรหัส "${t.binary}" ไม่ครบ 12 บิต (ต้องมีแค่เลข 0/1 ให้ครบ 12 ตัว)` };
    }
    const dup = seen.get(t.binary);
    if (dup) return { ok: false, reason: `รหัส ${t.binary} ซ้ำกันระหว่าง "${dup}" กับ "${t.th}" — คำละเลข ห้ามใช้ร่วมกัน` };
    seen.set(t.binary, t.th);
    if (!t.th || !t.en || !t.single || !t.set) {
      return { ok: false, reason: `คำ "${t.th || t.id}" ยังไม่ครบช่อง (ไทย/อังกฤษ/ชิ้นเดียว/ยกชุด ต้องมีครบตามกฎทองข้อ 3)` };
    }
  }
  let expected = 1;
  for (const t of SHOP_TERMS) {
    const n = binaryToNumber(t.binary);
    if (n !== expected) {
      return {
        ok: false,
        reason: `เลขเลื่อน! "${t.th}" ควรเป็น ${numberToBinary(expected)} แต่ได้ ${t.binary} — ตารางนี้เป็น append-only ห้ามสลับแถว/ลบคำ`,
      };
    }
    expected += 1;
  }
  return { ok: true, value: { count: SHOP_TERMS.length } };
}
