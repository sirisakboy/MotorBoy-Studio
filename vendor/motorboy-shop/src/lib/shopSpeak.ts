/**
 * ชั้น "ช่างเว้า → AI เข้าใจ" (มติลูกพี่ 2026-11-12)
 * ------------------------------------------------------------------
 * หลักออกแบบ: **ใช้ง่ายไว้ก่อน** — ช่างแตะ 3 ที (ชนิดรถ → คำ → ชิ้น/ชุด) จบ ไม่ต้องพิมพ์
 * แต่ถ้าจะพิมพ์ก็อ่านได้เหมือนกัน: `นอก-ชิ้น / ผ้าเบรก / Wave 110i / 4T-มือ`
 *
 * กฎที่ชั้นนี้ถือ:
 *  1) ห้ามเดา — เจอคำที่ไม่รู้จัก/กำกวม ⇒ บอกภาษาไทย + ถามกลับ (ไม่มีล้มเหลวเงียบ)
 *  2) กฎทอง 4 ข้อ ตรวจทุกครั้งที่รู้ชนิดรถ
 *  3) สิ่งที่ช่างพิมพ์/แตะเองชัด ๆ ⇒ ไม่บล็อก (เตือนเป็นภาษาไทยแล้วยืนยันได้ เพราะนิ้วเปียกพิมพ์พลาดได้
 *     และในร้านมีเคสพิเศษจริง เช่น 2T ออโต้) — แต่ AI จะไม่เสนอเอง
 *     สิ่งที่ AI อนุมานเองจากคำสแลง ⇒ บล็อกทันทีถ้าผิดกฎทอง (กัน AI หยิบอะไหล่ผิดรุ่น)
 */
import { detectEngineKind, type EngineKind } from './partsKnowledge';
import {
  SHOP_CODES,
  SHOP_GOLDEN_RULES,
  SHOP_SLANG,
  SHOP_TERMS,
  findShopTerms,
  normalizeShopWord,
  shopTermById,
  type ShopCode,
  type ShopMode,
  type ShopScope,
  type ShopSlang,
  type ShopTerm,
} from '../data/shopDictionary';
import { binaryTag, parseBinaryTags, parseModeFromText } from './shopBinary';

/** ชื่อชนิดรถแบบที่ AI อ่าน (ภาษากลาง) — ตรงกับรหัสที่ตกลงกัน */
export const ENGINE_CODE_LABEL: Record<EngineKind, { code: string; aiReads: string; th: string }> = {
  '2stroke': { code: '2T', aiReads: '2-STROKE', th: 'สองจังหวะ (ควันหอม มีถัง 2T)' },
  '4stroke': { code: '4T-มือ', aiReads: '4T-MANUAL', th: 'สี่จังหวะเกียร์มือ (Wave / Dream)' },
  'at': { code: '4T-ออโต้', aiReads: '4T-AUTO', th: 'สี่จังหวะออโต้ (Click / Scoopy / PCX)' },
};

export interface ResolvedTerm {
  term: ShopTerm;
  /** ได้คำนี้มาจากไหน: ช่างพิมพ์เอง / AI อนุมานจากคำสแลง / รหัสไบนารี */
  from: 'typed' | 'slang' | 'binary';
  mode: ShopMode;
  /** ฝั่งไฟ: ช่างขอ LED (ไม่ใช่หลอดไส้เดิม) */
  led?: boolean;
  /** ข้อความที่ AI จะใช้จริง */
  text: string;
}

export interface ShopSpeakResult {
  ok: boolean;
  /** รหัส นอก/ใน × ชิ้น/ชุด ที่เจอจากข้อความช่าง */
  codes: ShopCode[];
  scope: ShopScope | null;
  mode: ShopMode | null;
  engineKind: EngineKind | null;
  engineCode: string;
  /** รุ่นรถที่ช่างพิมพ์มา (Wave 110i / Click / PCX ...) */
  model: string;
  terms: ResolvedTerm[];
  slang: ShopSlang[];
  /** ประโยค "AI เข้าใจว่า ..." ภาษาไทย/อังกฤษ ไว้โชว์ช่างก่อนกดส่ง */
  understood: string;
  /** เตือนเป็นภาษาไทย (ไม่บล็อก — ช่างยืนยันเองได้) */
  warnings: string[];
  /** บล็อกจริง (ผิดกฎทองจากการอนุมานของ AI) — พร้อมเหตุผลภาษาไทย */
  blocked: string[];
  /** คำถามที่ต้องถามกลับ (เช่น ซีลรั่ว = รั่วตรงไหน) — มีค่านี้เมื่อไหร่ห้ามฟันธง */
  askMore: string;
}

const emptyResult = (): ShopSpeakResult => ({
  ok: false, codes: [], scope: null, mode: null, engineKind: null, engineCode: '', model: '',
  terms: [], slang: [], understood: '', warnings: [], blocked: [], askMore: '',
});

/** แยกท่อนข้อความแบบทนนิ้วเปียก: / , ; | ขึ้นบรรทัดใหม่ หรือเว้นวรรคหลายตัว */
function splitUtterance(raw: string): string[] {
  return String(raw || '')
    .split(/[/,;|\n]+|\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** เทียบรหัสแบบทนช่องว่าง/ขีด/ตัวพิมพ์ เช่น "นอก ชิ้น", "OUT-1PC", "out1pc" */
function matchCode(token: string): ShopCode | null {
  const n = normalizeShopWord(token);
  if (!n) return null;
  for (const c of SHOP_CODES) {
    if (normalizeShopWord(c.code) === n || normalizeShopWord(c.aiReads) === n) return c;
  }
  return null;
}

/** ตัดหาง "ครบชุด/ทั้งคัน" ออก เพื่อเทียบว่าช่างพิมพ์มาตรงกับแบบชุดในตารางไหม */
function setCore(term: ShopTerm): string {
  return normalizeShopWord(term.set).replace(/(ครบชุด|ทั้งคัน|ทั้งชุด)$/, '');
}

/**
 * แกะประโยคช่าง → สิ่งที่ AI เข้าใจ (ออฟไลน์ล้วน ไม่ยิงเน็ต)
 */
export function resolveShopSpeak(raw: string): ShopSpeakResult {
  const res = emptyResult();
  const text = String(raw || '').trim();
  if (!text) {
    res.blocked.push('ยังไม่ได้พิมพ์อะไรครับ — แตะ "ศัพท์ร้าน" ในแชทแล้วเลือกคำได้เลย ไม่ต้องพิมพ์ยาว');
    return res;
  }
  const utter = normalizeShopWord(text);

  // 1) รหัสไบนารีมาก่อน — ถ้ามีรหัสมาด้วย ให้รหัสนั้นชนะการเดาทุกอย่าง
  for (const hit of parseBinaryTags(text)) {
    if (hit.term) res.terms.push({ term: hit.term, from: 'binary', mode: 'single', text: hit.term.single });
    else if (hit.reason) res.warnings.push(`รหัส ${hit.tag}: ${hit.reason}`);
  }

  // 2) แยกรหัส / ชนิดรถ / รุ่นรถ / คำศัพท์
  //     รหัสชนิดรถที่ช่างระบุเอง (2T / 4T-มือ / 4T-ออโต้) ต้องชนะเสมอ ไม่ขึ้นกับลำดับการพิมพ์
  let explicitEngine: EngineKind | null = null;
  const rest: string[] = [];
  for (const token of splitUtterance(text)) {
    const code = matchCode(token);
    if (code) {
      res.codes.push(code);
      if (code.scope) res.scope = code.scope;
      if (code.mode) res.mode = code.mode;
      if (code.engine) explicitEngine = code.engine;
      continue;
    }
    if (parseBinaryTags(token).length) continue;

    const tn = normalizeShopWord(token);
    const hit = findShopTerms(token, 1)[0];
    // ช่างพิมพ์คำศัพท์ที่มีชนิดรถพ่วงมาด้วย (เช่น "สายพาน CVT") ⇒ เอาทั้งสองอย่าง
    const termInside = !!hit && (
      tn.includes(normalizeShopWord(hit.th))
      || (hit.alias || []).some((a) => tn.includes(normalizeShopWord(a)))
    );
    const kind = detectEngineKind(token);
    if (kind !== null) {
      res.engineKind = res.engineKind ?? kind;
      if (!termInside) {
        if (res.model) res.model += ' ' + token; else res.model = token;
        continue;
      }
    }
    rest.push(token);
  }

  if (explicitEngine) res.engineKind = explicitEngine;

  // 3) คำสแลงช่าง/คำลูกค้า → คำจริงในพจนานุกรม (AI อนุมานให้ แต่ต้องตรงตาราง ห้ามเดามั่ว)
  for (const sl of SHOP_SLANG) {
    const hitSlang = utter.includes(normalizeShopWord(sl.says))
      || (sl.customerSays && utter.includes(normalizeShopWord(sl.customerSays)));
    if (!hitSlang) continue;
    res.slang.push(sl);
    if (sl.askMore) res.askMore = sl.askMore;
    for (const id of sl.termIds) {
      const term = shopTermById(id);
      if (!term || res.terms.some((t) => t.term.id === id)) continue;
      res.terms.push({ term, from: 'slang', mode: 'set', text: '' });
    }
  }

  // 4) คำที่เหลือ → ค้นในพจนานุกรม (ตรงสุดก่อน)
  for (const token of rest) {
    const found = findShopTerms(token, 1)[0];
    if (!found || res.terms.some((t) => t.term.id === found.id)) continue;
    res.terms.push({ term: found, from: 'typed', mode: 'single', text: '' });
  }

  // 5) โหมด (ชิ้น/ชุด) + ฝั่งไฟ (หลอดไส้เก่า VS LED)
  const explicitMode = parseModeFromText(text);
  if (explicitMode) res.mode = explicitMode;
  const wantsLed = /(led|แอลอีดี|6000k|t10)/i.test(utter);

  const modeFor = (t: ResolvedTerm): ShopMode => {
    if (res.mode) return res.mode;                        // รหัส/คำว่า "ชุด" ชัด ๆ ชนะเสมอ
    if (t.from === 'slang') return 'set';                 // คำสแลง = งานซ่อมเป็นชุด (ลูกสูบหลวม = ชุดลูกสูบ+แหวน)
    const core = setCore(t.term);
    if (core.length >= 6 && utter.includes(core)) return 'set';  // พิมพ์มาตรงกับแบบชุดในตาราง
    if (wantsLed && t.term.led) return 'set';             // ขอ LED = เอาชุด LED ไปเลย (กฎทองข้อ 4)
    return 'single';
  };

  // 6) ประกอบข้อความ + ตรวจกฎทอง
  for (const t of res.terms) {
    t.mode = modeFor(t);
    t.led = t.mode === 'single' && wantsLed && !!t.term.led;
    t.text = t.mode === 'set' ? t.term.set : (t.led ? (t.term.led as string) : (t.term.old || t.term.single));

    // กฎทองข้อ 1 & 2: ของที่ต้องห้ามตามชนิดรถ
    if (res.engineKind && t.term.forbidden?.includes(res.engineKind)) {
      const label = ENGINE_CODE_LABEL[res.engineKind];
      const msg = `${label.code}: "${t.term.th}" ไม่มีในรถชนิดนี้ — ${t.term.rule || 'ผิดกฎทอง'}`;
      if (t.from === 'typed' || t.from === 'binary') {
        res.warnings.push(`${msg} · ช่างพิมพ์เอง ⇒ ไม่บล็อก ถ้าคันนี้เป็นเคสพิเศษ (เช่น 2T ออโต้) กดส่งได้เลย แต่ระบบจะไม่เสนอเอง`);
      } else {
        res.blocked.push(`${msg} ⇒ AI อนุมานเองจากคำสแลง ไม่ได้ (กฎทอง)`);
      }
      continue;
    }
    // คำที่จำกัดชนิดรถ (เช่น น้ำมัน 2T) แต่ช่างระบุดรถเป็นอีกชนิด ⇒ เตือน (ไม่บล็อก ช่างอาจสลับคัน)
    if (res.engineKind && t.term.only && !t.term.only.includes(res.engineKind) && !t.term.forbidden?.includes(res.engineKind)) {
      const allow = t.term.only.map((k) => ENGINE_CODE_LABEL[k].code).join(' หรือ ');
      res.warnings.push(
        `"${t.term.th}" มีเฉพาะรถ ${allow} ครับ — แต่คันนี้ระบุเป็น ${ENGINE_CODE_LABEL[res.engineKind].code} (ตรวจอีกทีว่าคนละคันไหม)`,
      );
    }
    // คำที่จำกัดชนิดรถ แต่ช่างยังไม่บอกชนิดรถ ⇒ ถามกลับดีกว่าเดา
    if (!res.engineKind && t.term.only && t.term.only.length > 0 && t.term.only.length < 3) {
      const allow = t.term.only.map((k) => ENGINE_CODE_LABEL[k].code).join(' หรือ ');
      if (!res.askMore) res.askMore = `"${t.term.th}" มีเฉพาะรถ ${allow} ครับ — คันนี้เป็นรถชนิดไหน?`;
    }
    // กฎทองข้อ 3: บอกเปลี่ยนชุด ต้องได้ครบชุดจริง
    if (t.mode === 'set' && !t.term.set) {
      res.blocked.push(`"${t.term.th}" ยังไม่มีแบบยกชุดในพจนานุกรมครับ (กฎทองข้อ 3: บอกชุดแล้วห้ามได้ชิ้นเดียว)`);
    }
    // กฎทองข้อ 4: ขึ้น LED ต้องมีรีเลย์ไฟเลี้ยว
    if (t.term.rule && /รีเลย์ไฟเลี้ยว/.test(t.term.rule) && !res.terms.some((x) => x.term.id === 'turn-signal-relay')) {
      const relay = shopTermById('turn-signal-relay');
      res.warnings.push(
        `${t.term.rule}${relay ? ` — แตะเพิ่ม "${relay.th}" (${binaryTag(relay)}) ไปด้วยเลยไหมครับ` : ''}`,
      );
    }
  }

  // 7) ประโยค "AI เข้าใจว่า ..." (ห้ามซ้ำคำเดิมสองรอบ — ช่างต้องอ่านแล้วรู้เรื่องทันที)
  if (!res.terms.length && !res.blocked.length) {
    res.blocked.push(`ไม่เจอคำ "${text}" ในพจนานุกรมร้านครับ — แตะ "ศัพท์ร้าน" เลือกคำได้เลย (มี ${SHOP_TERMS.length} คำ)`);
  }
  res.engineCode = res.engineKind ? ENGINE_CODE_LABEL[res.engineKind].code : '';

  // ถ้าช่างไม่ได้ใส่รหัส นอก/ใน × ชิ้น/ชุด ⇒ เติมรหัสธรรมชาติของคำให้ (สอนรหัสไปในตัว ไม่บังคับ)
  const typedCodes = res.codes.filter((c) => c.scope || c.mode);
  let inferred: ShopCode | undefined;
  if (!typedCodes.length && res.terms.length) {
    const first = res.terms[0];
    inferred = SHOP_CODES.find((c) => c.scope === first.term.scope && c.mode === first.mode);
  }
  const bits = [
    [...typedCodes.map((c) => c.aiReads), inferred ? inferred.aiReads : ''].filter(Boolean).join(' + '),
    res.terms.map((t) => t.term.en).join(' + '),
    res.model,
    res.engineKind ? ENGINE_CODE_LABEL[res.engineKind].aiReads : '',
  ].filter(Boolean);
  const thPart = res.terms.map((t) => t.text).filter(Boolean).join(' + ');
  res.understood = bits.length ? `${bits.join(' + ')}${thPart ? ` = ${thPart}` : ''}` : '';

  // มีคำถามค้าง = ห้ามฟันธง (เช่น ซีลรั่ว ต้องถามว่ารั่วตรงไหน)
  res.ok = res.terms.length > 0 && res.blocked.length === 0 && !res.askMore;
  return res;
}

/**
 * สร้างข้อความที่แผงพจนานุกรมจะใส่ในช่องพิมพ์ให้ (แตะ 1 ที = ได้ประโยครหัสครบ)
 * ออกแบบให้สั้น อ่านออก และ AI แกะได้ 100%
 */
export function buildPick(opts: {
  termId: string;
  mode: ShopMode;
  engineCode?: string;
  scope?: ShopScope;
  led?: boolean;
}): { insert: string; understood: string; warnings: string[]; askMore: string; reason?: string } {
  const term = shopTermById(opts.termId);
  if (!term) return { insert: '', understood: '', warnings: [], askMore: '', reason: 'ไม่เจอคำนี้ในพจนานุกรมร้านครับ ลองแตะค้นใหม่' };

  // เลือกแกน นอก/ใน: ยึดรหัสธรรมชาติของคำ แต่รับชื่อที่ช่างคุ้นปากได้ (ไม่บล็อก ไม่เถียง)
  const scope: ShopScope = opts.scope && (term.scope === opts.scope || term.scopeAlias?.includes(opts.scope))
    ? opts.scope
    : term.scope;
  const code = SHOP_CODES.find((c) => c.scope === scope && c.mode === opts.mode);
  if (!code) return { insert: '', understood: '', warnings: [], askMore: '', reason: 'ยังไม่มีรหัสสำหรับคู่นี้ครับ (นอก/ใน × ชิ้น/ชุด)' };

  const kind = opts.engineCode
    ? (Object.keys(ENGINE_CODE_LABEL) as EngineKind[]).find((k) => ENGINE_CODE_LABEL[k].code === opts.engineCode)
    : undefined;
  // ฝั่งไฟ: คำว่า LED ต้องติดไปในประโยคด้วย ไม่งั้นได้หลอดไส้เก่า (คนละของ คนละราคา)
  const ledWord = opts.led && term.led ? 'LED' : '';
  const parts = [code.code, term.th, ledWord, kind ? ENGINE_CODE_LABEL[kind].code : ''].filter(Boolean);
  const sentence = parts.join(' / ');
  const insert = `${sentence} / `;

  const r = resolveShopSpeak(sentence);
  const body = opts.mode === 'set' ? term.set : (opts.led && term.led ? term.led : (term.old || term.single));
  return {
    insert,
    understood: r.understood || `${code.aiReads} + ${term.en} = ${body}`,
    warnings: r.warnings,
    askMore: r.askMore,
  };
}

/** กฎทอง 4 ข้อ (ไว้โชว์ในแผงพจนานุกรม ให้ช่างอ่านสัญญาฉบับเดียวกับ AI) */
export function goldenRules(): string[] {
  return SHOP_GOLDEN_RULES.map((r) => r.th);
}
