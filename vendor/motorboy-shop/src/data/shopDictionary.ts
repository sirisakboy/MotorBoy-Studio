/**
 * พจนานุกรมร้านซ่อม "ช่าง = AI" (มติลูกพี่ 2026-11-12)
 * ------------------------------------------------------------------
 * หลัก: เฮาสองคนต้องเว้าภาษาเดียวกัน — ช่างแตะ/พิมพ์รหัสสั้น ๆ AI ต้องเข้าใจคำเดียวกันเป๊ะ ห้ามเดา
 *
 * กติกาเหล็กของไฟล์นี้ (เทสต์หมวด W ล็อกไว้):
 *  1) `binary` คือเลข 12 บิต **คงที่ตลอดไป** (append-only) — เพิ่มคำใหม่ได้ท้ายตารางเท่านั้น
 *     **ห้ามลบ ห้ามสลับแถว ห้ามเลื่อนเลขเด็ดขาด** เพราะเลขชุดนี้คือสัญญาที่ AI กับช่างจำร่วมกัน
 *     ถ้าเลื่อนเลข = แชทเก่า/บิลเก่า/โน้ตที่ช่างจดไว้จะชี้ไปคำอื่นทันที
 *  2) ไทยล้วนก่อน แล้วอังกฤษ **ตรงคำ** ("ไทยคำไหน = อังกฤษคำนั้น ห้ามแปลมั่ว")
 *  3) ทุกคำต้องมี `single` (เปลี่ยนชิ้นเดียว) และ `set` (เปลี่ยนเป็นชุด) ครบ — กฎทองข้อ 3
 *  4) ออฟไลน์ล้วน ไม่มี fetch/CDN — เปิดในร้านเน็ตหลุดก็ยังใช้ได้
 *
 * ลำดับหมวด: 1 ข้างนอกเครื่อง → 2 ข้างในเครื่อง → 3 ไฟ (เก่า VS LED) → 4 สิ้นเปลือง
 */
import type { EngineKind } from '../lib/partsKnowledge';

/** 4 หมวดหลักของร้าน (ข้างนอก / ข้างใน / ไฟ / สิ้นเปลือง) */
export type ShopSide = 'outside' | 'inside' | 'electrical' | 'consumable';

/** เปลี่ยนชิ้นเดียว หรือ เปลี่ยนเป็นชุด (แกนรหัส "ชิ้น/ชุด") */
export type ShopMode = 'single' | 'set';

/** งานข้างนอกตัวรถ หรือ งานผ่าเครื่อง (แกนรหัส "นอก/ใน") */
export type ShopScope = 'out' | 'in';

export interface ShopCategory {
  id: ShopSide;
  th: string;
  /** คำอธิบายสั้น ๆ ให้ช่างอ่านในแผงพจนานุกรม */
  note: string;
}

export const SHOP_CATEGORIES: ShopCategory[] = [
  { id: 'outside', th: 'ข้างนอกเครื่อง', note: 'เบรก โซ่ ล้อ โช๊ค สาย ตัวถัง ท่อ' },
  { id: 'inside', th: 'ข้างในเครื่อง', note: 'ลูกสูบ ข้อเหวี่ยง วาล์ว คลัตช์ ออโต้ CVT' },
  { id: 'electrical', th: 'ไฟ (เก่า VS LED)', note: 'หลอดไส้เดิม VS LED ใหม่ + ชุดครบ' },
  { id: 'consumable', th: 'ของสิ้นเปลือง', note: 'แบต หัวเทียน น้ำมัน กรอง' },
];

export interface ShopTerm {
  /** เลขไบนารี 12 บิต คงที่ตลอดไป (append-only) */
  binary: string;
  /** id ภาษาอังกฤษไว้เรียกในโค้ด (ไม่โชว์ช่าง) */
  id: string;
  category: ShopSide;
  /** งานนี้โดยธรรมชาติอยู่นอกเครื่องหรือในเครื่อง */
  scope: ShopScope;
  /**
   * ชื่อรหัสที่ "รับได้" เพิ่มจากรหัสธรรมชาติ — ลูกพี่สั่งให้ใช้ง่ายไว้ก่อน:
   * เช่น สายพาน/เม็ด/ชาม อยู่ข้างใน (CVT) แต่ช่างคุ้นปากเรียก "นอก-ชุด" ⇒ รับทั้งสอง ไม่เถียงไม่บล็อก
   */
  scopeAlias?: ShopScope[];
  /** หมวดย่อยตามตารางของลูกพี่ เช่น เบรก / โซ่ / ล้อ / ตัวถัง / ลูกสูบ / วาล์ว (4T เท่านั้น) */
  group: string;
  th: string;
  /** อังกฤษตรงคำ — ห้ามแปลมั่ว */
  en: string;
  /** เปลี่ยนชิ้นเดียว */
  single: string;
  /** เปลี่ยนเป็นชุด (ครบชุด จบทีเดียว) */
  set: string;
  /** คำที่ช่าง/ลูกค้าชอบเว้า (เติมได้เรื่อย ๆ ไม่กระทบเลขไบนารี) */
  alias?: string[];
  /** เฉพาะรถชนิดนี้ (เช่น น้ำมัน 2T = รถ 2 จังหวะเท่านั้น) */
  only?: EngineKind[];
  /** รถชนิดนี้ "ไม่มี" ชิ้นนี้ — เสนอไป = ผิดกฎทอง */
  forbidden?: EngineKind[];
  /** ไฟ: รุ่นเก่าหลอดไส้ */
  old?: string;
  /** ไฟ: รุ่นใหม่ LED */
  led?: string;
  /** ไฟ: อังกฤษของฝั่ง LED (ตรงคำ) */
  enLed?: string;
  /** ไฟ: อังกฤษของชุดครบ */
  enSet?: string;
  /** หมายเหตุความรู้ร้านที่ห้ามลืม (เช่น LED ต้องเปลี่ยนรีเลย์ไฟเลี้ยว) */
  rule?: string;
}

/**
 * ตารางศัพท์ร้าน v1 — 50 คำ (เลข 000000000001 → 000000000050)
 * ⚠️ เพิ่มคำใหม่ต่อท้ายเท่านั้น · ห้ามแก้เลข · ห้ามสลับแถว
 */
export const SHOP_TERMS: ShopTerm[] = [
  // ── หมวด 1: ข้างนอกเครื่อง ────────────────────────────────────────────
  {
    binary: '000000000001', id: 'brake-pad-front', category: 'outside', scope: 'out', group: 'เบรก',
    th: 'ผ้าเบรกหน้า', en: 'Front Brake Pad', single: 'ผ้าเบรกหน้า 1 คู่', set: 'ผ้าเบรกหน้า+หลัง ครบชุด',
    alias: ['ผ้าเบรก', 'ผ้าเบรกเบิ่ด', 'เบรกไม่อยู่'],
  },
  {
    binary: '000000000010', id: 'brake-pad-rear', category: 'outside', scope: 'out', group: 'เบรก',
    th: 'ผ้าเบรกหลัง', en: 'Rear Brake Pad', single: 'ผ้าเบรกหลัง 1 คู่', set: 'ผ้าเบรก+จานเบรก ครบชุด',
  },
  {
    binary: '000000000011', id: 'brake-disc', category: 'outside', scope: 'out', group: 'เบรก',
    th: 'จานเบรก', en: 'Brake Disc', single: 'จานเบรก 1 ใบ', set: 'จาน+ผ้าเบรก+ปั้ม ครบชุด',
  },
  {
    binary: '000000000100', id: 'brake-caliper', category: 'outside', scope: 'out', group: 'เบรก',
    th: 'ปั้มเบรก', en: 'Brake Caliper / Master Cylinder', single: 'ปั้มบน / ปั้มล่าง 1 ตัว', set: 'ชุดซ่อมปั้มเบรก ครบชุด',
  },
  {
    binary: '000000000101', id: 'brake-line', category: 'outside', scope: 'out', group: 'เบรก',
    th: 'สายเบรก', en: 'Brake Line / Hose', single: 'สายเบรก 1 เส้น', set: 'สายเบรก+มือเบรก ครบชุด',
  },
  {
    binary: '000000000110', id: 'chain', category: 'outside', scope: 'out', group: 'โซ่',
    th: 'โซ่', en: 'Chain', single: 'โซ่ 1 เส้น', set: 'ชุดโซ่สเตอร์ ครบชุด',
    alias: ['โซ่หย่อน', 'โซ่ดัง', 'โซ่ขับ'],
  },
  {
    binary: '000000000111', id: 'sprocket-front', category: 'outside', scope: 'out', group: 'โซ่',
    th: 'สเตอร์หน้า', en: 'Front Sprocket', single: 'สเตอร์หน้า 1 ตัว', set: 'ชุดโซ่สเตอร์ ครบชุด',
  },
  {
    binary: '000000001000', id: 'sprocket-rear', category: 'outside', scope: 'out', group: 'โซ่',
    th: 'สเตอร์หลัง', en: 'Rear Sprocket', single: 'สเตอร์หลัง 1 ตัว', set: 'ชุดโซ่สเตอร์ ครบชุด',
  },
  {
    binary: '000000001001', id: 'chain-sprocket-set', category: 'outside', scope: 'out', group: 'โซ่',
    th: 'ชุดโซ่สเตอร์', en: 'Chain Sprocket Set', single: 'โซ่ 1 เส้น', set: 'ชุดโซ่สเตอร์ ครบชุด',
  },
  {
    binary: '000000001010', id: 'tire-outer', category: 'outside', scope: 'out', group: 'ล้อ',
    th: 'ยางนอก', en: 'Outer Tire', single: 'ยางนอก 1 เส้น', set: 'ยางนอก+ยางใน ครบชุด',
  },
  {
    binary: '000000001011', id: 'tube-inner', category: 'outside', scope: 'out', group: 'ล้อ',
    th: 'ยางใน', en: 'Inner Tube', single: 'ยางใน 1 เส้น', set: 'ยางนอก+ยางใน ครบชุด',
  },
  {
    binary: '000000001100', id: 'shock-rear', category: 'outside', scope: 'out', group: 'โช๊ค',
    th: 'โช๊คหลัง', en: 'Rear Shock Absorber', single: 'โช๊คหลัง 1 ข้าง', set: 'โช๊คหลังคู่ ครบชุด',
  },
  {
    binary: '000000001101', id: 'shock-front', category: 'outside', scope: 'out', group: 'โช๊ค',
    th: 'โช๊คหน้า', en: 'Front Shock Absorber', single: 'ซีลโช๊ค 1 ข้าง', set: 'ชุดซ่อมโช๊คหน้า ครบชุด',
    alias: ['ซีลโช๊ค', 'โช๊ครั่ว'],
  },
  {
    binary: '000000001110', id: 'throttle-cable', category: 'outside', scope: 'out', group: 'สาย',
    th: 'สายคันเร่ง', en: 'Throttle Cable', single: 'สายคันเร่ง 1 เส้น', set: 'สายคันเร่ง+ปลอกแฮนด์ ครบชุด',
  },
  {
    binary: '000000001111', id: 'clutch-cable', category: 'outside', scope: 'out', group: 'สาย',
    th: 'สายคลัตช์', en: 'Clutch Cable', single: 'สายคลัตช์ 1 เส้น', set: 'สายคลัตช์+มือคลัตช์ ครบชุด',
    forbidden: ['at'],
    rule: 'รถออโต้ (CVT) ไม่มีคลัตช์มือ ⇒ ไม่มีสายคลัตช์ (กฎทองข้อ 2)',
  },
  {
    binary: '000000010000', id: 'speedo-cable', category: 'outside', scope: 'out', group: 'สาย',
    th: 'สายไมล์', en: 'Speedometer Cable', single: 'สายไมล์ 1 เส้น', set: 'สายไมล์+กระปุกไมล์ ครบชุด',
  },
  {
    binary: '000000010001', id: 'handlebar', category: 'outside', scope: 'out', group: 'ตัวถัง',
    th: 'แฮนด์', en: 'Handlebar', single: 'แฮนด์ 1 อัน', set: 'แฮนด์+ปลอกแฮนด์+กระจก ครบชุด',
  },
  {
    binary: '000000010010', id: 'mirror', category: 'outside', scope: 'out', group: 'ตัวถัง',
    th: 'กระจก', en: 'Mirror', single: 'กระจก 1 ข้าง', set: 'กระจกคู่ ซ้าย-ขวา',
  },
  {
    binary: '000000010011', id: 'seat', category: 'outside', scope: 'out', group: 'ตัวถัง',
    th: 'เบาะ', en: 'Seat', single: 'เบาะ 1 ใบ', set: 'เบาะ+โครงเบาะ ครบชุด',
  },
  {
    binary: '000000010100', id: 'body-fairing', category: 'outside', scope: 'out', group: 'ตัวถัง',
    th: 'ชุดสี', en: 'Body Fairing / Plastic Parts', single: 'ชุดสี 1 ชิ้น', set: 'ชุดสีทั้งคัน ครบชุด',
  },
  {
    binary: '000000010101', id: 'fender', category: 'outside', scope: 'out', group: 'ตัวถัง',
    th: 'บังโคลน', en: 'Fender / Mudguard', single: 'บังโคลนหน้า 1 ชิ้น', set: 'บังโคลนหน้า+หลัง ครบชุด',
  },
  {
    binary: '000000010110', id: 'exhaust-pipe', category: 'outside', scope: 'out', group: 'ท่อ',
    th: 'ท่อไอเสีย', en: 'Exhaust Pipe / Muffler', single: 'ท่อ 1 ใบ', set: 'ท่อ+คอท่อ+ประเก็น ครบชุด',
  },

  // ── หมวด 2: ข้างในเครื่อง ─────────────────────────────────────────────
  {
    binary: '000000010111', id: 'piston', category: 'inside', scope: 'in', group: 'ลูกสูบ',
    th: 'ลูกสูบ', en: 'Piston', single: 'ลูกสูบ 1 ลูก', set: 'ชุดลูกสูบ แหวน สลัก กิ๊บ ครบชุด',
    alias: ['ลูกสูบหลวม', 'ควันขาว', 'กินน้ำมันเครื่อง'],
  },
  {
    binary: '000000011000', id: 'piston-kit', category: 'inside', scope: 'in', group: 'ลูกสูบ',
    th: 'ชุดลูกสูบ', en: 'Piston Kit', single: 'ลูกสูบ 1 ลูก', set: 'ชุดลูกสูบ แหวน สลัก กิ๊บ ครบชุด',
  },
  {
    binary: '000000011001', id: 'piston-ring', category: 'inside', scope: 'in', group: 'ลูกสูบ',
    th: 'แหวนลูกสูบ', en: 'Piston Ring', single: 'แหวน 1 วง', set: 'ชุดแหวน ครบชุด',
  },
  {
    binary: '000000011010', id: 'cylinder-block', category: 'inside', scope: 'in', group: 'ลูกสูบ',
    th: 'เสื้อสูบ', en: 'Cylinder Block', single: 'เสื้อสูบ 1 ตัว', set: 'เสื้อ+ลูก+แหวน ครบชุด',
  },
  {
    binary: '000000011011', id: 'crankshaft', category: 'inside', scope: 'in', group: 'ข้อเหวี่ยง',
    th: 'ข้อเหวี่ยง', en: 'Crankshaft', single: 'ข้อเหวี่ยง 1 ตัว', set: 'ข้อเหวี่ยง+ก้าน+ลูกปืน ครบชุด',
  },
  {
    binary: '000000011100', id: 'connecting-rod', category: 'inside', scope: 'in', group: 'ข้อเหวี่ยง',
    th: 'ก้านสูบ', en: 'Connecting Rod', single: 'ก้านสูบ 1 ก้าน', set: 'ก้าน+สลัก+ลูกปืนก้าน ครบชุด',
  },
  {
    binary: '000000011101', id: 'valve-intake', category: 'inside', scope: 'in', group: 'วาล์ว (4T เท่านั้น)',
    th: 'วาล์วไอดี', en: 'Intake Valve', single: 'วาล์วไอดี 1 ตัว', set: 'วาล์วไอดี+ไอเสีย คู่',
    only: ['4stroke', 'at'], forbidden: ['2stroke'],
    rule: 'รถ 2T ไม่มีวาล์ว (กฎทองข้อ 1)',
  },
  {
    binary: '000000011110', id: 'valve-exhaust', category: 'inside', scope: 'in', group: 'วาล์ว (4T เท่านั้น)',
    th: 'วาล์วไอเสีย', en: 'Exhaust Valve', single: 'วาล์วไอเสีย 1 ตัว', set: 'วาล์วคู่+ซีลวาล์ว ครบชุด',
    only: ['4stroke', 'at'], forbidden: ['2stroke'],
    rule: 'รถ 2T ไม่มีวาล์ว (กฎทองข้อ 1)',
  },
  {
    binary: '000000011111', id: 'camshaft', category: 'inside', scope: 'in', group: 'วาล์ว (4T เท่านั้น)',
    th: 'แคมชาฟท์', en: 'Camshaft', single: 'แคม 1 ตัว', set: 'แคม+กระเดื่องวาล์ว ครบชุด',
    alias: ['แคม', 'โซ่แคม'], only: ['4stroke', 'at'], forbidden: ['2stroke'],
    rule: 'รถ 2T ไม่มีแคม (กฎทองข้อ 1)',
  },
  {
    binary: '000000100000', id: 'timing-chain', category: 'inside', scope: 'in', group: 'วาล์ว (4T เท่านั้น)',
    th: 'โซ่ราวลิ้น', en: 'Timing Chain', single: 'โซ่ราวลิ้น 1 เส้น', set: 'โซ่+ตัวดันโซ่+สะพานโซ่ ครบชุด',
    alias: ['ราวลิ้น', 'โซ่ราวลิ้นดัง'], only: ['4stroke', 'at'], forbidden: ['2stroke'],
    rule: 'รถ 2T ไม่มีโซ่ราวลิ้น (กฎทองข้อ 1)',
  },
  {
    binary: '000000100001', id: 'clutch-plate', category: 'inside', scope: 'in', group: 'คลัตช์',
    th: 'แผ่นคลัตช์', en: 'Clutch Plate', single: 'แผ่นคลัตช์ 1 แผ่น', set: 'ชุดแผ่นคลัตช์ ครบชุด',
    alias: ['คลัตช์ลื่น', 'บิดแล้ววืด'], forbidden: ['at'],
    rule: 'รถออโต้ใช้ผ้าคลัตช์ออโต้ (Clutch Shoe) ไม่ใช่แผ่นคลัตช์มือ',
  },
  {
    binary: '000000100010', id: 'clutch-spring', category: 'inside', scope: 'in', group: 'คลัตช์',
    th: 'สปริงคลัตช์', en: 'Clutch Spring', single: 'สปริง 1 ตัว', set: 'สปริงคลัตช์ ครบชุด',
    forbidden: ['at'],
  },
  {
    binary: '000000100011', id: 'v-belt', category: 'inside', scope: 'in', group: 'ออโต้ (CVT)',
    th: 'สายพาน', en: 'V-Belt', single: 'สายพาน 1 เส้น', set: 'สายพาน+เม็ด+ชาม ครบชุด',
    scopeAlias: ['out'], alias: ['สายพานออโต้', 'สายพาน cvt'], only: ['at'],
    rule: 'ช่างคุ้นปากเรียก "นอก-ชุด / สายพาน" ⇒ ระบบรับทั้งสองรหัส ชี้คำเดียวกัน (ไม่บล็อก ไม่เถียง)',
  },
  {
    binary: '000000100100', id: 'roller-weight', category: 'inside', scope: 'in', group: 'ออโต้ (CVT)',
    th: 'เม็ดตุ้ม', en: 'Roller Weight', single: 'เม็ด 1 ชุด (6 เม็ด)', set: 'เม็ด+ชามหน้า+ชามหลัง ครบชุด',
    scopeAlias: ['out'], alias: ['เม็ด', 'เม็ดเบิ่ด', 'รถอืด', 'ออกตัวช้า'], only: ['at'],
    rule: 'ห้ามแปล "เม็ดเบิ่ด" เป็นเม็ดลูกปืน — เม็ดในที่นี้คือเม็ดตุ้ม CVT',
  },
  {
    binary: '000000100101', id: 'variator-front', category: 'inside', scope: 'in', group: 'ออโต้ (CVT)',
    th: 'ชามหน้า', en: 'Front Variator', single: 'ชามหน้า 1 ตัว', set: 'ชามหน้า+หลัง+เม็ด ครบชุด',
    scopeAlias: ['out'], only: ['at'],
  },
  {
    binary: '000000100110', id: 'clutch-shoe', category: 'inside', scope: 'in', group: 'ออโต้ (CVT)',
    th: 'ผ้าคลัตช์ออโต้', en: 'Clutch Shoe', single: 'ผ้าคลัตช์ 1 ชุด (3 ก้อน)', set: 'ผ้าคลัตช์+กะโหลกคลัตช์ ครบชุด',
    scopeAlias: ['out'], only: ['at'],
  },

  // ── หมวด 3: ไฟ — หลอดเก่า VS LED ใหม่ (ชุดครบ) ───────────────────────
  {
    binary: '000000100111', id: 'headlight-bulb', category: 'electrical', scope: 'out', group: 'ไฟหน้า',
    th: 'หลอดไฟหน้า', en: 'Headlight Halogen Bulb', enLed: 'Headlight LED Bulb', enSet: 'Headlight LED Kit Full Set',
    single: 'หลอดไส้ ธรรมดา 35W', set: 'หลอด LED + ขั้ว + โคม ครบชุด',
    old: 'หลอดไส้ ธรรมดา 35W', led: 'หลอด LED ขาว 6000K',
    alias: ['ไฟหน้า', 'หลอดไฟหน้าธรรมดา', 'หลอดไฟหน้า led'],
  },
  {
    binary: '000000101000', id: 'headlight-housing', category: 'electrical', scope: 'out', group: 'ไฟหน้า',
    th: 'โคมไฟหน้า', en: 'Headlight Housing / Lens', single: 'โคมธรรมดา ใส่หลอดไส้', set: 'โคม LED ครบชุด',
    old: 'โคมธรรมดา ใส่หลอดไส้', led: 'โคม LED แบบมีเลนส์',
  },
  {
    binary: '000000101001', id: 'tail-light-bulb', category: 'electrical', scope: 'out', group: 'ไฟท้าย',
    th: 'หลอดไฟท้าย', en: 'Tail Light Bulb', single: 'หลอดไส้ แดง 5W', set: 'ชุดไฟท้าย LED ครบชุด',
    old: 'หลอดไส้ แดง 5W', led: 'หลอด LED แดง',
  },
  {
    binary: '000000101010', id: 'turn-signal-bulb', category: 'electrical', scope: 'out', group: 'ไฟเลี้ยว',
    th: 'หลอดไฟเลี้ยว', en: 'Turn Signal LED Bulb', enSet: 'LED Turn Signal Set 4 Pcs',
    single: 'หลอดไส้ ส้ม 10W', set: 'ชุดไฟเลี้ยว LED 4 ดวง ครบชุด',
    old: 'หลอดไส้ ส้ม 10W', led: 'หลอด LED ส้ม',
    alias: ['ไฟเลี้ยว', 'ชุดไฟเลี้ยว led 4 ดวง', 'ไฟเลี้ยว led'],
    rule: 'หลอดธรรมดา → LED ต้องเปลี่ยนรีเลย์ไฟเลี้ยวด้วย ไม่งั้นไฟกระพริบเร็วเป็นเจ้าเข้า (กฎทองข้อ 4)',
  },
  {
    binary: '000000101011', id: 'parking-light-bulb', category: 'electrical', scope: 'out', group: 'ไฟหรี่',
    th: 'หลอดไฟหรี่', en: 'Parking / Clearance Light Bulb', single: 'หลอดไส้เล็ก T10', set: 'ชุดไฟหรี่ LED ครบชุด',
    old: 'หลอดไส้เล็ก T10', led: 'หลอด LED T10',
  },
  {
    binary: '000000101100', id: 'panel-bulb', category: 'electrical', scope: 'out', group: 'ไฟหน้าปัด',
    th: 'หลอดหน้าปัด', en: 'Instrument Panel Bulb', single: 'หลอดไส้เล็ก', set: 'ชุดไฟหน้าปัด LED ครบชุด',
    old: 'หลอดไส้เล็ก', led: 'หลอด LED หน้าปัด',
  },
  {
    binary: '000000101101', id: 'plate-light-bulb', category: 'electrical', scope: 'out', group: 'ไฟส่องป้าย',
    th: 'หลอดส่องป้าย', en: 'License Plate Light Bulb', single: 'หลอดไส้', set: 'หลอด LED + ขั้ว ครบชุด',
    old: 'หลอดไส้', led: 'หลอด LED',
  },
  {
    binary: '000000101110', id: 'turn-signal-relay', category: 'electrical', scope: 'out', group: 'ไฟเลี้ยว',
    th: 'รีเลย์ไฟเลี้ยว', en: 'Turn Signal Relay', single: 'รีเลย์ไฟเลี้ยว 1 ตัว', set: 'รีเลย์ + ชุดไฟเลี้ยว LED 4 ดวง ครบชุด',
    rule: 'ขึ้น LED เมื่อไหร่ ต้องมีรีเลย์ไฟเลี้ยวเสมอ (กฎทองข้อ 4)',
  },

  // ── หมวด 4: ของสิ้นเปลืองในร้าน ───────────────────────────────────────
  {
    binary: '000000101111', id: 'battery', category: 'consumable', scope: 'out', group: 'สิ้นเปลือง',
    th: 'แบตเตอรี่', en: 'Battery', single: 'แบต 1 ลูก', set: 'แบต+ขั้ว+น้ำกลั่น ครบชุด',
    alias: ['แบต', 'แบตหมด', 'สตาร์ทไม่ติด'],
  },
  {
    binary: '000000110000', id: 'spark-plug', category: 'consumable', scope: 'out', group: 'สิ้นเปลือง',
    th: 'หัวเทียน', en: 'Spark Plug', single: 'หัวเทียน 1 หัว', set: 'หัวเทียน+ปลั๊กหัวเทียน ครบชุด',
  },
  {
    binary: '000000110001', id: 'engine-oil', category: 'consumable', scope: 'out', group: 'สิ้นเปลือง',
    th: 'น้ำมันเครื่อง', en: 'Engine Oil', single: 'น้ำมันเครื่อง 1 ขวด', set: 'น้ำมันเครื่อง+กรองน้ำมัน ครบชุด',
  },
  {
    binary: '000000110010', id: 'oil-filter', category: 'consumable', scope: 'out', group: 'สิ้นเปลือง',
    th: 'กรองน้ำมันเครื่อง', en: 'Oil Filter', single: 'กรองน้ำมันเครื่อง 1 อัน', set: 'น้ำมันเครื่อง+กรอง ครบชุด',
  },
  {
    binary: '000000110011', id: 'oil-2t', category: 'consumable', scope: 'out', group: 'สิ้นเปลือง',
    th: 'น้ำมัน 2T', en: '2T Oil', single: 'น้ำมัน 2T 1 ขวด', set: 'น้ำมัน 2T+ปั้ม 2T ครบชุด (รถ 2T)',
    alias: ['น้ำมันข้าง', 'ออโตลูป'], only: ['2stroke'],
  },
  {
    binary: '000000110100', id: 'air-filter', category: 'consumable', scope: 'out', group: 'สิ้นเปลือง',
    th: 'กรองอากาศ', en: 'Air Filter', single: 'กรองอากาศ 1 อัน', set: 'กรองอากาศ+ท่อกรอง ครบชุด',
  },
];

/** จำนวนคำในพจนานุกรม v1 (เทสต์ล็อกไว้ — เพิ่มคำต้องแก้เลขนี้ด้วย = กันเลื่อนรหัสเงียบ ๆ) */
export const SHOP_TERMS_COUNT = SHOP_TERMS.length;

/** รหัสที่ช่างกับ AI ตกลงกัน (7 รหัส · ห้ามแก้ความหมาย) */
export interface ShopCode {
  /** รหัสที่ช่างพิมพ์/แตะ */
  code: string;
  /** ช่างเว้า (อีสาน) */
  shopSays: string;
  /** AI เข้าใจ (ภาษากลาง) */
  aiReads: string;
  meaning: string;
  scope: ShopScope | null;
  mode: ShopMode | null;
  engine: EngineKind | null;
}

export const SHOP_CODES: ShopCode[] = [
  { code: 'นอก-ชิ้น', shopSays: 'เปลี่ยนชิ้นเดียว', aiReads: 'OUT-1PC', meaning: 'เปลี่ยนแค่ตัวที่พังตัวเดียว', scope: 'out', mode: 'single', engine: null },
  { code: 'นอก-ชุด', shopSays: 'เปลี่ยนยกชุด', aiReads: 'OUT-1LOT', meaning: 'เปลี่ยนครบชุด จบทีเดียว', scope: 'out', mode: 'set', engine: null },
  { code: 'ใน-ชิ้น', shopSays: 'เปลี่ยนในตัวเดียว', aiReads: 'IN-1PC', meaning: 'ในเครื่อง เปลี่ยนชิ้นเดียว', scope: 'in', mode: 'single', engine: null },
  { code: 'ใน-ชุด', shopSays: 'เปลี่ยนในยกชุด', aiReads: 'IN-1LOT', meaning: 'ในเครื่อง เปลี่ยนครบชุด', scope: 'in', mode: 'set', engine: null },
  { code: '2T', shopSays: 'สองจังหวะ', aiReads: '2-STROKE', meaning: 'รถควันหอม มีถัง 2T', scope: null, mode: null, engine: '2stroke' },
  { code: '4T-มือ', shopSays: 'สี่จังหวะเกียร์มือ', aiReads: '4T-MANUAL', meaning: 'Wave / Dream มีคลัตช์ มีเกียร์', scope: null, mode: null, engine: '4stroke' },
  { code: '4T-ออโต้', shopSays: 'สี่จังหวะออโต้', aiReads: '4T-AUTO', meaning: 'Click / Scoopy ไม่มีเกียร์ มีสายพาน', scope: null, mode: null, engine: 'at' },
];

/** คำที่ช่างชอบเว้า VS AI ต้องแปลให้ถูก (ล็อกห้ามเดา) */
export interface ShopSlang {
  /** ช่างเว้าแบบนี้ */
  says: string;
  /** ลูกค้าเว้าแบบนี้ */
  customerSays: string;
  /** AI ต้องเข้าใจว่า */
  means: string;
  /** ชี้ไปคำในพจนานุกรม (id) */
  termIds: string[];
  /** ห้ามแปลเป็น (ตัวนี้สำคัญสุด — กัน AI หยิบอะไหล่ผิด) */
  neverSay: string;
  /** ถ้ายังฟันธงไม่ได้ ต้องถามช่างต่อ ห้ามเดา */
  askMore?: string;
}

export const SHOP_SLANG: ShopSlang[] = [
  {
    says: 'ผ้าเบรกเบิ่ด', customerSays: 'เบรกไม่อยู่', means: 'ผ้าเบรกหน้า/หลัง หมด',
    termIds: ['brake-pad-front', 'brake-pad-rear'], neverSay: 'จานเบรกพัง',
  },
  {
    says: 'โซ่หย่อน', customerSays: 'โซ่ดัง', means: 'ชุดโซ่สเตอร์ยืด',
    termIds: ['chain-sprocket-set'], neverSay: 'โซ่อย่างเดียว',
  },
  {
    says: 'ลูกสูบหลวม', customerSays: 'รถควันขาว กินน้ำมันเครื่อง', means: 'ชุดลูกสูบ + แหวน',
    termIds: ['piston-kit', 'piston-ring'], neverSay: 'แค่ลูกสูบ',
  },
  {
    says: 'เม็ดเบิ่ด', customerSays: 'รถอืด ออกตัวช้า', means: 'เม็ดตุ้ม + สายพาน (รถออโต้)',
    termIds: ['roller-weight', 'v-belt'], neverSay: 'เม็ดลูกปืน',
  },
  {
    says: 'คลัตช์ลื่น', customerSays: 'รถไม่ไป บิดแล้ววืด', means: 'ผ้าคลัตช์ / ชุดคลัตช์',
    termIds: ['clutch-plate', 'clutch-shoe'], neverSay: 'สายคลัตช์',
  },
  {
    says: 'วาล์วยัน', customerSays: 'รถสตาร์ทยาก เดินเบาดับ', means: 'วาล์วไอดี/ไอเสีย (4T เท่านั้น)',
    termIds: ['valve-intake', 'valve-exhaust'], neverSay: '2T มีวาล์ว',
  },
  {
    says: 'ซีลรั่ว', customerSays: 'น้ำมันเยิ้ม', means: 'ซีลข้อ / ซีลโช๊ค',
    termIds: ['shock-front', 'crankshaft'], neverSay: 'ฟันธงว่ารั่วจุดไหน',
    askMore: 'รั่วตรงไหนครับ — ซีลข้อเหวี่ยง หรือ ซีลโช๊คหน้า/หลัง?',
  },
];

/** กฎทอง 4 ข้อ ที่ AI กับช่างต้องจำตรงกัน */
export interface GoldenRule {
  id: string;
  th: string;
}

export const SHOP_GOLDEN_RULES: GoldenRule[] = [
  { id: 'rule-1', th: 'ถ้าช่างบอก 2T = ห้ามมีวาล์ว ห้ามมีแคม ห้ามมีโซ่ราวลิ้น' },
  { id: 'rule-2', th: 'ถ้าช่างบอก ออโต้ = ห้ามมีเกียร์ ห้ามมีคลัตช์มือ ต้องมีสายพาน' },
  { id: 'rule-3', th: 'ถ้าช่างบอก เปลี่ยนชุด = ต้องมีครบ ไม่ใช่ชิ้นเดียว' },
  { id: 'rule-4', th: 'หลอดธรรมดา → LED ต้องเปลี่ยนรีเลย์ไฟเลี้ยวด้วย ไม่งั้นไฟกระพริบเร็ว' },
];

// ─── ตัวช่วยค้น (ออฟไลน์ล้วน) ────────────────────────────────────────────

/** ลดรูปคำเพื่อค้นแบบทนนิ้วเปียก: ตัวเล็ก + ตัดเว้นวรรค/ขีด/จุดออก */
export function normalizeShopWord(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\s\-_./,]+/g, '')
    .trim();
}

export function shopTermById(id: string): ShopTerm | undefined {
  return SHOP_TERMS.find((t) => t.id === id);
}

export function shopTermByBinary(binary: string): ShopTerm | undefined {
  const key = normalizeShopWord(binary).replace(/^b/, '');
  return SHOP_TERMS.find((t) => t.binary === key);
}

/**
 * ค้นคำจากข้อความที่ช่างพิมพ์ — ทน typo/เว้นวรรค/อังกฤษปนไทย
 * คืนคำที่ตรงสุดก่อน (ตรงเป๊ะ > ขึ้นต้นด้วย > มีคำอยู่ข้างใน > เจอใน alias)
 */
export function findShopTerms(query: string, limit = 8): ShopTerm[] {
  const q = normalizeShopWord(query);
  if (!q) return [];
  const scored: Array<{ t: ShopTerm; score: number }> = [];
  for (const t of SHOP_TERMS) {
    const th = normalizeShopWord(t.th);
    const group = normalizeShopWord(t.group);
    const aliases = (t.alias || []).map(normalizeShopWord);
    let score = 0;
    if (th === q) score = 100;
    else if (th.startsWith(q) || q.startsWith(th)) score = 80;
    else if (th.includes(q)) score = 60;
    else if (aliases.some((a) => a === q || a.includes(q) || q.includes(a))) score = 50;
    else if (normalizeShopWord(t.en).includes(q) || normalizeShopWord(t.id).includes(q)) score = 40;
    else if (group === q) score = 20;
    if (score > 0) scored.push({ t, score });
  }
  scored.sort((a, b) => b.score - a.score || a.t.binary.localeCompare(b.t.binary));
  return scored.slice(0, limit).map((s) => s.t);
}

/** คำที่ต้องมีในพจนานุกรมเสมอ (กันเผลอลบคำที่ช่างใช้อยู่ — append-only) */
export const SHOP_PINNED_TERMS: Array<{ binary: string; th: string; en: string }> = [
  { binary: '000000000001', th: 'ผ้าเบรกหน้า', en: 'Front Brake Pad' },
  { binary: '000000001001', th: 'ชุดโซ่สเตอร์', en: 'Chain Sprocket Set' },
  { binary: '000000010111', th: 'ลูกสูบ', en: 'Piston' },
  { binary: '000000011000', th: 'ชุดลูกสูบ', en: 'Piston Kit' },
  { binary: '000000100011', th: 'สายพาน', en: 'V-Belt' },
  { binary: '000000100100', th: 'เม็ดตุ้ม', en: 'Roller Weight' },
  { binary: '000000100101', th: 'ชามหน้า', en: 'Front Variator' },
  { binary: '000000100110', th: 'ผ้าคลัตช์ออโต้', en: 'Clutch Shoe' },
  { binary: '000000101010', th: 'หลอดไฟเลี้ยว', en: 'Turn Signal LED Bulb' },
  { binary: '000000101110', th: 'รีเลย์ไฟเลี้ยว', en: 'Turn Signal Relay' },
  { binary: '000000101111', th: 'แบตเตอรี่', en: 'Battery' },
  { binary: '000000110100', th: 'กรองอากาศ', en: 'Air Filter' },
];
