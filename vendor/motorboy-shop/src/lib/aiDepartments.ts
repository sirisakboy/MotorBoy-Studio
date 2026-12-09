/**
 * "แผนก AI ของร้าน" — แยกงานให้ AI แต่ละตัวทำเฉพาะอย่างที่มันเก่งจริง
 *
 * ทำไมต้องมีไฟล์นี้: เดิมทุกคำถามวิ่งสายเดียวกันหมด (Gemini → Workers AI → AI สาธารณะ → Local-0.1)
 * ซึ่งดีเรื่อง "ไม่มีวันเงียบ" แต่หยาบเรื่อง "ใครควรตอบ" — ผลจริงที่เจอ:
 *   • งานเงิน (ออกบิล/ประเมินราคา) ตกไปถึงแชทสาธารณะที่ "แต่งตัวเลขเก่ง" → ได้ราคาที่ทำให้ร้านเสียหาย
 *   • งานรถไฟฟ้า 350W ตกไปถึงโมเดลทั่วไปที่ปนสเปคเครื่องยนต์น้ำมัน (มีเทสต์ล็อกใน test:ev อยู่แล้ว)
 *   • คำถามเรื่องคิวงาน/สต็อก/ซิงค์ ซึ่ง "คำตอบอยู่ในเครื่องร้าน" ถูกส่งขึ้นคลาวด์ให้เดา + เผาโควต้าฟรี 1,500 ครั้ง/วัน
 *   • งานถอดเสียงไม่มีทางเลือกอื่นนอกจาก Gemini แต่ไม่มีใครบอกช่างตรง ๆ ว่าทำไม
 *
 * ไฟล์นี้จึงเป็น "ตารางแบ่งแผนก" แหล่งเดียว: คำขอเข้ามา → รู้ว่าเป็นงานแผนกไหน → ได้ลำดับชั้น
 * ที่เหมาะกับงานนั้น + เหตุผลภาษาไทยของทั้ง "ตัวที่ได้ทำ" และ "ตัวที่ถูกข้าม" (โชว์ในหน้าตั้งค่าได้)
 *
 * กติกาของไฟล์นี้ (มีเทสต์ล็อกใน scripts/ai-departments-test.ts):
 *   - ห้าม import อะไรนอกจาก aiModelCatalog · ห้ามใช้ window/document/fetch
 *     (ต้องใช้ร่วมกันได้ทั้ง Node ใน server.ts, Workers ใน functions/, และเบราว์เซอร์)
 *   - ต้องเป็น pure function: อินพุตเหมือนกัน ⇒ ได้แผนเหมือนกันเสมอ (ไม่อ่านนาฬิกา/ไม่สุ่ม)
 *   - ห้ามสร้างชั้นที่ไม่มีอยู่จริง: ทุกแผนกต้องจบที่ offline-isan เสมอ (ร้านไม่มีวันเงียบ)
 *   - เหตุผลที่ข้ามชั้นต้องเป็นภาษาไทยที่ช่างอ่านรู้เรื่อง ไม่ใช่โค้ดภายใน
 */

import {
  AI_TOTAL_BUDGET_MS,
  cascadeTier,
  detectAiTask,
  WORKERS_AI_MODELS,
  type AiTask,
  type CascadeTierSpec,
} from './aiModelCatalog';

export type TierId = CascadeTierSpec['id'];

/** แผนกทั้งหมดของร้าน — เพิ่ม/แก้ที่นี่ที่เดียว ทั้งเซิร์ฟเวอร์และหน้าตั้งค่าจะตามเอง */
export type DepartmentId =
  | 'transcribe' // แผนกหูช่าง: ถอดเสียงโน๊ต
  | 'vision' // แผนกตาช่าง: ดูรูป/เฟรมคลิป
  | 'money' // แผนกบัญชี: ออกบิล/ปิดงาน/ตัดสต็อก (ตัวเลขห้ามเดา)
  | 'estimate' // แผนกประเมินราคา: ช่วงราคา + เตือนยืนยันหน้างาน
  | 'ev' // แผนกรถไฟฟ้า: EV/จักรยานไฟฟ้า 350W
  | 'shop' // แผนกรู้เรื่องร้าน: คิวงาน/สต็อก/ซิงค์/ตั้งค่า/วันเวลา (ข้อมูลอยู่ในเครื่อง)
  | 'general'; // แผนกช่างคุย: วินิจฉัยอาการ + ความรู้ทั่วไป (สายเดิมครบ 4 ชั้น)

export interface DepartmentSpec {
  id: DepartmentId;
  emoji: string;
  /** ชื่อแผนกภาษาไทย (ขึ้นในป้าย meta และหน้าตั้งค่า) */
  name: string;
  /** หน้าที่ของแผนกนี้ประโยคเดียว */
  mission: string;
  /** งานที่แผนกนี้รับผิดชอบ (แสดงให้ช่างรู้ว่าถามอะไรแล้วได้ใครตอบ) */
  bestFor: string[];
  /** ชนิดงานตามแคตตาล็อกโมเดลเดิม (chat/vision/transcribe) */
  task: AiTask;
  /** ลำดับชั้น "เฉพาะแผนกนี้" — ไม่ใช่ลำดับเดียวทั้งแอปอีกต่อไป */
  tierOrder: TierId[];
  /** ชั้นที่ตั้งใจ "ไม่ใช้" ในแผนกนี้ + เหตุผลภาษาไทย (ความซื่อสัตย์ต่อเจ้าของร้าน) */
  notUsed: Array<{ tier: TierId; reason: string }>;
  /** งบเวลารวมของแผนก (มิลลิวินาที) — งานที่ตอบในเครื่องได้ไม่ต้องให้ร้านรอ 40 วิ */
  budgetMs: number;
  /** ตอบจากเครื่องร้านก่อน (probe) ถ้าเครื่องมีข้อมูลจริงจึงค่อยยกให้คลาวด์ */
  localFirst?: boolean;
  /** ทางสำรองฝั่งเครื่องลูกค้า (ไม่ใช่ชั้นเซิร์ฟเวอร์) เช่น ไมค์เบราว์เซอร์ตอนถอดเสียง */
  clientFallback?: string;
  /** เหตุผลของลำดับนี้ — ทำไมตัวนี้ได้ก่อน ทำไมตัวนั้นไม่ได้ทำ */
  why: string;
}

export const AI_DEPARTMENTS: DepartmentSpec[] = [
  {
    id: 'transcribe',
    emoji: '🎙️',
    name: 'แผนกหูช่าง — ถอดเสียงโน๊ต',
    mission: 'เปลี่ยนเสียงช่าง (มือเลอะ พิมพ์ไม่สะดวก) เป็นข้อความตรงตัว เก็บชื่ออะไหล่/ตัวเลข/หน่วยไว้ครบ',
    bestFor: ['อัดโน๊ตเสียงหน้างาน', 'สั่งงานด้วยเสียงตอนมือเปียกน้ำมัน', 'บันทึกลูกค้าพูดเป็นข้อความ'],
    task: 'transcribe',
    tierOrder: ['gemini', 'offline-isan'],
    notUsed: [
      { tier: 'workers-ai', reason: 'สาย Workers AI ฟรียังไม่มีโมเดลถอดเสียงที่ตรวจจริงจาก repo นี้ได้ (ประกาศตรง ๆ ว่า "ไม่มี" ในแคตตาล็อก) — จึงไม่เอามาเดา' },
      { tier: 'public-ai', reason: 'ชุดสำรองไม่ใช้คีย์รับแต่ข้อความล้วน อัปโหลดเสียงไม่ได้' },
    ],
    budgetMs: 25_000,
    clientFallback: 'ถ้าทุกชั้นถอดเสียงล้มเหลว ให้พิมพ์โน้ตเองได้; ไม่เปิด SpeechRecognition ซ้อนกับ MediaRecorder หรือเปิดไมค์รอบสองอัตโนมัติ',
    why: 'งานถอดเสียงใช้แคสเคดฝั่งเซิร์ฟเวอร์; ถ้าทุกชั้นล้มจะบอกตรง ๆ และให้พิมพ์แทน โดยไม่เปิดไมค์ซ้ำระหว่าง MediaRecorder เพื่อเลี่ยงการแย่ง input/permission',
  },
  {
    id: 'vision',
    emoji: '📷',
    name: 'แผนกตาช่าง — ดูรูป/เฟรมคลิป',
    mission: 'วิเคราะห์รูปอะไหล่/รอยเสียหาย/เฟรมวิดีโอ แล้วบอกอาการ+ความเร่งด่วนแบบช่าง ไม่ใช่แบบเดา',
    bestFor: ['ถ่ายอะไหล่เสียแล้วถามว่าพังเพราะอะไร', 'ถ่ายไฟหน้าปัด/รหัสอะไหล่', 'แนบเฟรมคลิปตอนรถสั่นหรือมีควัน'],
    task: 'vision',
    tierOrder: ['gemini', 'workers-ai', 'offline-isan'],
    notUsed: [{ tier: 'public-ai', reason: 'ชุดสำรองไม่ใช้คีย์อ่านรูปไม่ได้ — ถ้าให้ตอบจะกลายเป็นเดาจากรูปที่ไม่เห็น จึงข้ามและให้ชั้นออฟไลน์บอกตรง ๆ ว่า "ดูรูปไม่ได้"' }],
    budgetMs: 35_000,
    why: 'Gemini เห็นรูป/คลิปได้แม่นสุดและมีคีย์ฟรี → ถ้าโควต้าหมด Workers AI สาย vision (llama-3.2-11b-vision) อ่านรูปได้จริงโดยไม่ต้องใช้คีย์ → สุดท้าย Local-0.1 จะบอกว่ามองรูปไม่เห็นและให้แนวทางเช็คด้วยมือแทน (ไม่ทำเป็นวิเคราะห์แล้ว)',
  },
  {
    id: 'money',
    emoji: '🧾',
    name: 'แผนกบัญชี — ออกบิล/ปิดงาน/สต็อก',
    mission: 'งานที่มีตัวเลขไปกระทบเงินร้าน: ออกบิล ปิดงาน ตัด/รับสต็อก — ต้องได้ JSON ตรงรูปแบบและห้ามแต่งตัวเลข',
    bestFor: ['ออกบิลให้ลูกค้า', 'ปิดงานซ่อม/เปลี่ยนสถานะงาน', 'ตัดสต็อก-รับของเข้า', 'แก้ค่าแรงในบิล'],
    task: 'chat',
    tierOrder: ['gemini', 'offline-isan', 'workers-ai'],
    notUsed: [
      { tier: 'public-ai', reason: 'แชทสาธารณะไม่รู้ราคา/ค่าแรงของร้าน และแต่งตัวเลขเก่งที่สุด — ห้ามใช้กับงานเงินเด็ดขาด (ข้ามถาวร ไม่ใช่ข้ามเพราะไม่พร้อม)' },
    ],
    budgetMs: 30_000,
    why: 'งานเงินยอม "ช้า" ดีกว่าได้ตัวเลขมั่ว → (1) Gemini ตัวเดียวที่ไว้ใจเรื่อง JSON + เลข (2) ถ้าไม่มีคีย์ ถามเครื่องก่อน: Local-0.1 มีช่วงราคาจากบิลจริงของร้าน จึงแม่นกว่าโมเดลใด ๆ (3) ถ้าเครื่องไม่มีข้อมูลจริงสำหรับข้อนั้น จึงยอมให้ Workers AI (ฟรี) ตอบเป็นแนวทาง — คำตอบจะเป็นราคาทั่วไปไม่ใช่ราคาร้าน และทุก action ยังต้องให้ช่างกดยืนยันเองเหมือนเดิม · แชทสาธารณะถูกตัดออกจากแผนกนี้ถาวร',
  },
  {
    id: 'estimate',
    emoji: '💰',
    name: 'แผนกประเมินราคา',
    mission: 'ให้ช่วงราคา (อะไหล่+ค่าแรง) จากอาการ/รูปที่แนบ พร้อมเตือนเสมอว่าเป็นราคาประเมิน ต้องถอดเช็คหน้างาน',
    bestFor: ['ลูกค้าถามว่าซ่อมประมาณเท่าไหร่', 'โหมดประเมินราคาซ่อมเบื้องต้น', 'เทียบราคาอะไหล่ก่อนสั่ง'],
    task: 'chat',
    tierOrder: ['gemini', 'offline-isan', 'workers-ai'],
    notUsed: [
      { tier: 'public-ai', reason: 'แชทสาธารณะเดาราคามั่วที่สุด และไม่รู้ว่าค่าแรงร้านเราคิดเท่าไหร่ — ตัดออกจากแผนกนี้ถาวร' },
    ],
    budgetMs: 30_000,
    why: 'ราคาต้องมาจาก "ของที่รู้จริง" ก่อนเสมอ: (1) Gemini ถ้ามีคีย์ (2) Local-0.1 ที่อ้างช่วงราคาจากบิลจริงของร้าน + เตือนว่าต้องถอดเช็คหน้างาน (3) ถ้าเครื่องไม่มีเคสใกล้เคียงจริง ๆ จึงให้ Workers AI (ฟรี) ตอบเป็นแนวทางทั่วไปได้ แต่จะไม่ให้แชทสาธารณะเดาราคาให้ร้านเด็ดขาด',
  },
  {
    id: 'ev',
    emoji: '⚡',
    name: 'แผนกรถไฟฟ้า — EV/จักรยานไฟฟ้า 350W',
    mission: 'วินิจฉัยงานไฟฟ้าแรงดันต่ำ (48V/350W) ตามลำดับที่ปลอดภัย พร้อมค่ามาตรฐานไว้เทียบมิเตอร์',
    bestFor: ['ไฟติดแต่บิดไม่ไป', 'ชาร์จบ่เข้า', 'มือเร่ง/ฮอลล์/BMS/คอนโทรลเลอร์', 'ค่าแรงดัน-แรงบิดมาตรฐาน'],
    task: 'chat',
    tierOrder: ['gemini', 'workers-ai', 'offline-isan'],
    notUsed: [
      { tier: 'public-ai', reason: 'แชทสาธารณะไม่มีคู่มือ EV เฉพาะทาง และปนสเปคเครื่องยนต์น้ำมันกับค่าแรงดัน/กระแสได้ — อันตรายทั้งรถทั้งคน' },
    ],
    budgetMs: 30_000,
    why: 'กฎงาน EV (ลำดับวินิจฉัย 6 ขั้น · ค่ามาตรฐาน 48V/350W · ความปลอดภัย · ห้ามใช้สเปคเครื่องยนต์สันดาป) ถูกฉีดเข้า system prompt ของ "ทุกโมเดลที่ได้ตอบ" อยู่แล้ว → Workers AI ฟรีจึงทำงานแผนกนี้ได้ถูกต้องโดยไม่ต้องมีคีย์ (มีเทสต์ล็อกเนื้อหา prompt นี้ใน test:cf §7b) · Gemini ใช้ตอนมีคีย์เพราะวิเคราะห์เคสเฉพาะหน้าได้ลึกกว่า · และจบที่คู่มือ EV ในเครื่องเสมอตอนทุกชั้นล่ม',
  },
  {
    id: 'shop',
    emoji: '🏪',
    name: 'แผนกรู้เรื่องร้าน — คิวงาน/สต็อก/ซิงค์/ตั้งค่า',
    mission: 'คำถามที่คำตอบ "อยู่ในเครื่องร้านอยู่แล้ว" ตอบจากเครื่องทันที ไม่ส่งข้อมูลร้านขึ้นคลาวด์ ไม่เผาโควต้า',
    bestFor: ['มื้อนี้มีกี่คิว/งานไหนค้าง', 'ของอะไรใกล้หมด', 'สถานะซิงค์/ข้อมูลชนกัน', 'ตั้งค่าเสียง-ภาษาในแอป', 'วันนี้วันอะไร กี่โมง'],
    task: 'chat',
    tierOrder: ['offline-isan', 'gemini', 'workers-ai'],
    notUsed: [{ tier: 'public-ai', reason: 'ข้อมูลคิวงาน/สต็อก/ลูกค้าเป็นของร้าน — ไม่ส่งให้แชทสาธารณะตอบ (ทั้งเรื่องความเป็นส่วนตัวและเพราะมันไม่รู้จริง)' }],
    budgetMs: 20_000,
    localFirst: true,
    why: 'ชั้นออฟไลน์มีข้อมูลจริงจากเครื่องร้าน (คิวงาน/สต็อก/สถานะซิงค์/นาฬิกา) ตอบได้ทันทีและเป็นส่วนตัวที่สุด — แต่ "ถามเครื่องก่อน" จะใช้ได้ก็ต่อเมื่อเครื่องมีข้อมูลจริงตอบ (realShopData) ถ้าไม่มี ระบบจะยกให้ Gemini → Workers AI ต่อ ไม่ดันทุรังตอบมั่ว',
  },
  {
    id: 'general',
    emoji: '💬',
    name: 'แผนกช่างคุย — วินิจฉัยอาการ/ความรู้ทั่วไป',
    mission: 'คำถามช่างทั่วไปที่ไม่เข้าแผนกข้างบน: อาการเสีย ขั้นตอนซ่อม ศัพท์เทคนิค คุยกับลูกน้อง/ลูกค้า',
    bestFor: ['เบรกมีเสียงดังเกิดจากอะไร', 'ขั้นตอนไล่ลมเบรก', 'อธิบายศัพท์ช่าง', 'ถามอะไรก็ได้ที่ไม่กระทบเงิน/คิวงาน'],
    task: 'chat',
    tierOrder: ['gemini', 'workers-ai', 'public-ai', 'offline-isan'],
    notUsed: [],
    budgetMs: AI_TOTAL_BUDGET_MS,
    why: 'แผนกนี้ใช้แคสเคด v2 ครบ 4 ชั้นเหมือนเดิม เพราะเป็นงานที่ "ตัวไหนตอบก็ได้ประโยชน์" และต้องการความลื่นไหลสูงสุด — Gemini แม่นสุด → Workers AI ฟรีไม่ต้องมีคีย์ → ชุดสำรองไม่ใช้คีย์ → Local-0.1 ตอบเสมอ',
  },
];

export function departmentSpec(id: DepartmentId): DepartmentSpec {
  const d = AI_DEPARTMENTS.find((x) => x.id === id);
  if (!d) throw new Error(`unknown department: ${id}`);
  return d;
}

/** ชื่อแผนกแบบสั้น (ขึ้นในป้าย meta ใต้ฟองแชท — ต้องสั้นเพราะจอมือถือ 360dp) */
export const DEPARTMENT_SHORT_NAME: Record<DepartmentId, string> = {
  transcribe: 'หูช่าง',
  vision: 'ตาช่าง',
  money: 'บัญชี',
  estimate: 'ประเมิน',
  ev: 'รถไฟฟ้า',
  shop: 'เรื่องร้าน',
  general: 'ช่างคุย',
};

// ---------- คำสำคัญที่ใช้แยกแผนก (ภาษาไทยช่างจริง ๆ ทั้งนั้น) ----------

/** งานเงิน: มีการกระทำกับบิล/งาน/สต็อกจริง ๆ (ไม่ใช่แค่พูดถึงราคา) */
const MONEY_KEYS = [
  'ออกบิล', 'เปิดบิล', 'สร้างบิล', 'ใบเสร็จ', 'ใบกำกับ', 'ปิดงาน', 'ปิดจ๊อบ', 'คิดเงิน', 'เก็บเงิน', 'จ่ายเงิน',
  'ยอดรวม', 'ภาษี', 'vat', 'ตัดสต็อก', 'รับของ', 'เบิกของ', 'เพิ่มสต็อก', 'อัพเดทสต็อก', 'อัปเดตสต็อก', 'update_stock',
];
/**
 * งานประเมินราคา — คำ "แข็งแรง" เจอแล้วเข้าแผนกนี้เลย
 * ส่วนคำ "อ่อน" (เท่าไหร่/แพง/บาท/ค่าแรง) ต้องเจอคู่กับคำเกี่ยวกับเงินก่อน จึงจะนับเป็นงานราคา
 *
 * ทำไมต้องแยก: ภาษาช่างใช้ "เท่าไหร่" ถามสเปคด้วย เช่น "โซ่ตึงเท่าไหร่" = ถามระยะฟรี ไม่ใช่ถามราคา
 * ถ้าเหมารวม คำถามสเปคจะถูกส่งเข้าแผนกประเมินราคา (ที่ตัดแชทสาธารณะออก) → ได้คำตอบผิดแผนก
 */
const ESTIMATE_STRONG_KEYS = [
  'ราคา', 'กี่บาท', 'ค่าซ่อม', 'ค่าบริการ', 'ประเมินราคา', 'ตีราคา', 'ประมาณราคา', 'ค่าใช้จ่าย', 'ต้นทุน', 'preliminary_estimate',
];
const ESTIMATE_WEAK_KEYS = ['เท่าไหร่', 'เท่าไร', 'แพง', 'ถูกไหม', 'บาท', 'ค่าแรง', 'งบ', 'ประเมิน'];
/** คำที่บอกว่ากำลังพูดถึง "เงิน" จริง ๆ (ใช้คู่กับคำอ่อนข้างบน) */
const MONEY_NOUN = /(ราคา|เงิน|บาท|ค่าซ่อม|ค่าบริการ|ค่าแรง|ต้นทุน|จ่าย|คิดค่า|งบ|ถูก|แพง)/;
/** งานรถไฟฟ้า/จักรยานไฟฟ้า (ตรงกับคลังความรู้ EV ในเครื่อง) */
const EV_KEYS = [
  'รถไฟฟ้า', 'จักรยานไฟฟ้า', 'อีไบค์', 'มอเตอร์ไซค์ไฟฟ้า', 'ebike', 'e-bike', 'มอเตอร์ดุม', 'ฮับมอเตอร์', 'hub motor',
  'คอนโทรลเลอร์', 'controller', 'bms', 'มือเร่ง', 'ฮอลล์', 'hall sensor', 'ชาร์จไม่เข้า', 'ชาร์จบ่เข้า', '350w', '48v', '36v',
];
/** งานรู้เรื่องร้าน: คำตอบอยู่ในเครื่องร้าน (คิวงาน/สต็อกคงเหลือ/ซิงค์/ตั้งค่า/นาฬิกา) */
const SHOP_KEYS = [
  'คิว', 'นัด', 'นัดหมาย', 'จองคิว', 'งานค้าง', 'ของเหลือ', 'ใกล้หมด', 'สินค้าคงเหลือ', 'สต็อกเหลือ', 'สต็อกอะไร',
  'ซิงค์', 'sync', 'คลาวด์', 'ข้อมูลชนกัน', 'ตั้งค่า', 'วันอะไร', 'วันที่เท่าไหร่', 'วันนี้วัน', 'กี่โมง', 'เวลาเท่าไหร่',
];

function norm(s: string): string {
  return String(s || '').toLowerCase().trim();
}

function hitKeys(text: string, keys: string[]): string[] {
  const t = norm(text);
  if (!t) return [];
  return keys.filter((k) => t.includes(norm(k)));
}

export interface RouteInput {
  /** ข้อความที่ช่างพิมพ์/พูด */
  message?: string;
  /** เป็นคำขอถอดเสียง (มาจาก /api/voice-note/transcribe) */
  isTranscribe?: boolean;
  hasImages?: boolean;
  hasVideos?: boolean;
  hasAudios?: boolean;
  /** โหมดประเมินราคาซ่อมเบื้องต้น (ปุ่มในแอป) */
  preliminaryEstimate?: boolean;
  /** กรอกต้นทุน/ค่าแรงมาด้วย = กำลังทำงานเงินอยู่ */
  partsCost?: number;
  laborFee?: number;
  /** action ที่แอปบอกใบ้มา (เช่นกดจากการ์ดอนุมัติ): create_invoice / update_stock / update_job_status */
  actionHint?: string;
  /** ประวัติแชทสั้น ๆ ไว้ช่วยจับบริบท (เช่น "ออกบิลให้หน่อย" หลังคุยเรื่องราคา) */
  history?: Array<{ role?: string; content?: string }>;
}

export interface RouteResult {
  department: DepartmentSpec;
  task: AiTask;
  /** เหตุผลภาษาไทยที่เลือกแผนกนี้ (เอาไป log / แสดงใน UI ได้เลย — ไม่ต้องเดาว่าทำไม) */
  signals: string[];
}

/**
 * แยกว่าคำขอนี้เป็นงานของแผนกไหน — ลำดับความสำคัญตายตัว (มีเทสต์ล็อกทุกกรณี):
 *
 *   1. ถอดเสียง            → แผนกหูช่าง (งานคนละชนิดเลย แยกร่างกายชัดสุด)
 *   2. งานเงิน (action/คำ)  → แผนกบัญชี     — ชนะทุกรายการที่มีสื่อ เพราะ "ตัวเลขห้ามเดา" สำคัญกว่า
 *   3. โหมดประเมิน/ถามราคา → แผนกประเมินราคา
 *   4. แนบรูป/คลิป          → แผนกตาช่าง
 *   5. คำถามรถไฟฟ้า/EV      → แผนกรถไฟฟ้า
 *   6. คำถามเรื่องร้าน/เครื่อง → แผนกรู้เรื่องร้าน
 *   7. ที่เหลือ             → แผนกช่างคุย (แคสเคด v2 ครบ 4 ชั้น)
 *
 * เงิน/ราคา ชนะสื่อแนบ เพราะเคส "ถ่ายใบเสร็จแล้วออกบิล" ต้องได้กฎห้ามเดาตัวเลข ไม่ใช่กฎงานรูป
 */
export function routeDepartment(input: RouteInput = {}): RouteResult {
  const message = String(input.message || '');
  // รวมบริบทจากประวัติสั้น ๆ (3 ข้อความล่าสุดของช่าง) เพราะงานเงินมักพูดต่อจากคำถามราคา
  const recentUser = (Array.isArray(input.history) ? input.history : [])
    .filter((h) => h && h.role !== 'assistant' && typeof h.content === 'string')
    .slice(-3)
    .map((h) => String(h.content || ''))
    .join(' ');
  const text = `${message}\n${recentUser}`;
  const signals: string[] = [];
  const hasMedia = Boolean(input.hasImages || input.hasVideos || input.hasAudios);
  const task: AiTask = input.isTranscribe
    ? 'transcribe'
    : detectAiTask({ hasImages: Boolean(input.hasImages), hasVideos: Boolean(input.hasVideos) });

  // 1) ถอดเสียง
  if (input.isTranscribe || task === 'transcribe') {
    signals.push('เป็นคำขอถอดเสียงโน๊ต (ไม่ใช่แชท) — มี Gemini เท่านั้นในระบบนี้ที่ถอดเสียงได้จริง');
    return { department: departmentSpec('transcribe'), task: 'transcribe', signals };
  }

  // 2) งานเงิน — action ที่แอปบอกมา หรือคำสำคัญงานบิล/สต็อก
  const actionHint = norm(String(input.actionHint || ''));
  const moneyAction = ['create_invoice', 'update_stock', 'update_job_status', 'close_job'].includes(actionHint);
  const moneyWords = hitKeys(text, MONEY_KEYS);
  const hasMoneyNumbers = typeof input.partsCost === 'number' || typeof input.laborFee === 'number';
  if (moneyAction || moneyWords.length > 0 || hasMoneyNumbers) {
    if (moneyAction) signals.push(`แอปบอกใบ้ action มาว่า \`${actionHint}\` = มีการกระทำกับบิล/งาน/สต็อกจริง`);
    if (moneyWords.length > 0) signals.push(`เจอคำงานเงิน: ${moneyWords.slice(0, 4).map((w) => `"${w}"`).join(', ')}`);
    if (hasMoneyNumbers) signals.push('แนบตัวเลขต้นทุน/ค่าแรงมาด้วย = กำลังทำงานเงินอยู่');
    signals.push('แผนกบัญชีห้ามให้ AI ที่เดาตัวเลขเก่ง (Workers AI 8B / แชทสาธารณะ) เข้ามาตอบ');
    return { department: departmentSpec('money'), task, signals };
  }

  // 3) ประเมินราคา
  const strongPrice = hitKeys(text, ESTIMATE_STRONG_KEYS);
  const weakPrice = hitKeys(text, ESTIMATE_WEAK_KEYS);
  const priceQuestion = strongPrice.length > 0 || (weakPrice.length > 0 && MONEY_NOUN.test(text));
  if (input.preliminaryEstimate === true || priceQuestion) {
    if (input.preliminaryEstimate === true) signals.push('เปิดโหมดประเมินราคาซ่อมเบื้องต้น (ปุ่มในแอป)');
    if (strongPrice.length > 0) signals.push(`เจอคำถามราคาชัด ๆ: ${strongPrice.slice(0, 4).map((x) => `"${x}"`).join(', ')}`);
    else if (weakPrice.length > 0) signals.push(`เจอคำถามราคาแบบอ้อม (${weakPrice.slice(0, 3).map((x) => `"${x}"`).join(', ')} + พูดถึงเงิน) — ไม่ใช่ถามสเปค`);
    signals.push('ราคาต้องมาจากของที่รู้จริง (Gemini หรือประวัติบิลร้านในเครื่อง) ไม่ใช่โมเดลที่เดาเลข');
    return { department: departmentSpec('estimate'), task, signals };
  }

  // 4) สื่อแนบ → งานรูป
  if (hasMedia) {
    if (input.hasImages) signals.push('แนบรูปภาพมา — ต้องใช้ชั้นที่ "เห็นรูป" จริงเท่านั้น');
    if (input.hasVideos) signals.push('แนบวิดีโอ/เฟรมคลิปมา — ต้องตีความตามลำดับเวลา');
    if (input.hasAudios) signals.push('แนบไฟล์เสียงมา (ชั้นออฟไลน์และแชทสาธารณะฟังไม่ได้)');
    return { department: departmentSpec('vision'), task: task === 'chat' ? 'vision' : task, signals };
  }

  // 5) รถไฟฟ้า / EV
  const evWords = hitKeys(text, EV_KEYS);
  if (evWords.length > 0) {
    signals.push(`เจอคำงานรถไฟฟ้า: ${evWords.slice(0, 4).map((w) => `"${w}"`).join(', ')}`);
    signals.push('คู่มือ EV จริง (ลำดับวินิจฉัย + ค่ามาตรฐาน 48V/350W) อยู่ในเครื่องร้าน จึงเป็นตัวสำรองที่แม่นกว่าโมเดลทั่วไป');
    return { department: departmentSpec('ev'), task, signals };
  }

  // 6) เรื่องร้าน / ข้อมูลในเครื่อง
  const shopWords = hitKeys(text, SHOP_KEYS);
  if (shopWords.length > 0) {
    signals.push(`เจอคำถามเรื่องในร้าน/ในเครื่อง: ${shopWords.slice(0, 4).map((w) => `"${w}"`).join(', ')}`);
    signals.push('คำตอบอยู่ในเครื่องร้าน → ถามเครื่องก่อน (เร็ว เป็นส่วนตัว ไม่เผาโควต้า) ถ้าเครื่องไม่มีข้อมูลจริงจึงยกให้คลาวด์');
    return { department: departmentSpec('shop'), task, signals };
  }

  // 7) ที่เหลือ = ช่างคุย
  signals.push('ไม่เข้าข่ายแผนกเฉพาะทาง — ใช้แคสเคด v2 ครบ 4 ชั้น (ตัวไหนตอบก็ได้ประโยชน์)');
  return { department: departmentSpec('general'), task, signals };
}

// ---------- ประกอบแผนจริงจาก "ของที่เครื่องนี้มี" ----------

/** ความสามารถที่มีจริงตอนรัน — เซิร์ฟเวอร์แต่ละตัวส่งมาไม่เหมือนกัน (Express ไม่มี Workers AI) */
export interface AiCaps {
  /** มีคีย์ Gemini (ของเครื่องร้านหรือของเซิร์ฟเวอร์) */
  geminiKey?: boolean;
  /** binding Workers AI ขึ้นจริง (env.AI) — ดู npm run cf:ai:check */
  workersAi?: boolean;
  /** ชุดสำรองไม่ใช้คีย์พร้อมลอง (ค่าเริ่มต้น true — ชั้นนี้ล้มเองได้ถ้า provider แดง) */
  publicAi?: boolean;
  /** Local-0.1 อยู่เสมอ (อยู่ในโค้ด ไม่ต้องมีเน็ต) — ค่าเริ่มต้น true */
  offline?: boolean;
  /** คำขอนี้แนบสื่อมาด้วย (ชั้นที่อ่านสื่อไม่ได้จะถูกข้ามพร้อมเหตุผล) */
  hasMedia?: boolean;
  /** ร้านเลือก "กลุ่มไม่ใช้คีย์" ในหน้าตั้งค่า (provider=public) ⇒ ข้ามชั้นที่ต้องใช้คีย์ */
  publicOnly?: boolean;
}

export interface PlanStep {
  tier: TierId;
  /** ชื่อชั้นภาษาไทย (จากแคตตาล็อกกลาง) */
  label: string;
  /** โมเดลที่จะใช้จริงในชั้นนี้ ('—' ถ้าชั้นนั้นไม่เรียกโมเดล เช่น Local-0.1) */
  model: string;
  /** เพดานเวลาของชั้นนี้ (ไม่เกินงบของแผนก) — 0 = ตอบในเครื่อง ไม่มีวันล้ม */
  timeoutMs: number;
  delayBeforeMs: number;
  /**
   * ให้ลองตอบจากเครื่องก่อน แล้วค่อยยกให้คลาวด์ถ้าคำตอบไม่ได้อิงของจริง
   * (รันไทม์ต้องเช็กธง `grounded` จาก offlineIsanProbe — คำแนะนำทั่วไป/คำทักทาย "ไม่นับ" ว่าเครื่องตอบได้)
   */
  probe?: boolean;
  /** เหตุผลภาษาไทยว่าทำไมชั้นนี้ถึงได้ทำ */
  reason: string;
}

export interface DeptPlan {
  department: DepartmentSpec;
  task: AiTask;
  /** ลำดับชั้นที่จะวิ่งจริง (ตัดตัวที่ไม่พร้อมออกแล้ว) */
  steps: PlanStep[];
  /** ตัวที่ถูกข้าม + เหตุผล (รวมทั้ง "แผนกนี้ไม่ใช้เอง" และ "มีอยู่แต่ไม่พร้อม") */
  skipped: Array<{ tier: TierId; reason: string }>;
  /** งบเวลารวมของแผนกนี้ */
  budgetMs: number;
  /** สรุปเป็นประโยคไทยสำหรับ log/UI */
  note: string;
}

const TIER_LABEL: Record<TierId, string> = {
  'gemini': 'Gemini (คีย์ร้าน/เซิร์ฟเวอร์)',
  'workers-ai': 'Workers AI (ฟรี ไม่ต้องมีคีย์)',
  'public-ai': 'AI สาธารณะไม่ใช้คีย์ (Pollinations/DuckDuckGo)',
  'offline-isan': 'น้องบอยออฟไลน์ Local-0.1 (ในเครื่องร้าน)',
};

/**
 * แปลง "แผนก + ของที่มีจริงในเครื่องนี้" เป็นแผนที่จะวิ่ง
 * — ไม่เคยคืนแผนว่าง: ทุกแผนกมี offline-isan ปิดท้ายเสมอ (ร้านไม่มีวันเงียบ)
 */
export function planForDepartment(
  departmentId: DepartmentId,
  caps: AiCaps = {},
  task?: AiTask,
): DeptPlan {
  const spec = departmentSpec(departmentId);
  const effectiveTask: AiTask = task || spec.task;
  const publicAi = caps.publicAi !== false;
  const offline = caps.offline !== false;
  const steps: PlanStep[] = [];
  const skipped: Array<{ tier: TierId; reason: string }> = [];

  // ชั้นที่แผนกนี้ "ตั้งใจไม่ใช้" — ประกาศเหตุผลไว้ก่อนเลย (ความซื่อสัตย์ต่อเจ้าของร้าน)
  for (const nu of spec.notUsed) skipped.push({ tier: nu.tier, reason: nu.reason });

  spec.tierOrder.forEach((tier, index) => {
    const base = cascadeTier(tier);
    const push = (reason: string, probe?: boolean) => {
      steps.push({
        tier,
        label: TIER_LABEL[tier],
        model:
          tier === 'workers-ai'
            ? WORKERS_AI_MODELS[effectiveTask === 'vision' ? 'vision' : 'chat'][0] || '—'
            : tier === 'offline-isan'
              ? 'Local-0.1'
              : tier === 'gemini'
                ? 'เลือกอัตโนมัติตามชนิดงาน (แคตตาล็อกกลาง)'
                : 'Pollinations → DuckDuckGo',
        // เพดานชั้น = min(เพดานมาตรฐานของชั้น, งบของแผนก) → แผนกที่ตอบในเครื่องได้ไม่ต้องให้ร้านรอ 40 วิ
        timeoutMs: base.timeoutMs > 0 ? Math.min(base.timeoutMs, spec.budgetMs) : 0,
        delayBeforeMs: base.delayBeforeMs,
        ...(probe ? { probe: true } : {}),
        reason,
      });
    };

    if (tier === 'gemini') {
      if (caps.publicOnly) {
        skipped.push({ tier, reason: 'ร้านเลือกสาย "ไม่ใช้คีย์" ไว้ในหน้าตั้งค่า (provider=public) — ชั้นที่ต้องใช้คีย์จึงถูกข้ามตามที่สั่ง' });
        return;
      }
      if (!caps.geminiKey) {
        skipped.push({ tier, reason: 'ยังไม่มีคีย์ Gemini ทั้งของเครื่องและของเซิร์ฟเวอร์ (ตั้งได้ด้วย npm run cf:secret:gemini หรือในแอป → ตั้งค่า > เชื่อมต่อ AI)' });
        return;
      }
      push('งานแผนกนี้ Gemini ทำได้ดีที่สุดในระบบ (มีคีย์พร้อมใช้)');
      return;
    }

    if (tier === 'workers-ai') {
      if (!caps.workersAi) {
        skipped.push({ tier, reason: 'binding Workers AI (env.AI) ไม่พร้อมในรันไทม์นี้ — บน production ต้องมี [ai] binding = "AI" ใน wrangler.toml (ตรวจ: npm run cf:ai:check) · ในเครื่องตัวเอง (Express) ไม่มี Workers AI อยู่แล้ว' });
        return;
      }
      if (effectiveTask === 'transcribe') {
        skipped.push({ tier, reason: 'สาย Workers AI ไม่มีโมเดลถอดเสียงที่ตรวจจริงได้ (แคตตาล็อกประกาศว่างไว้)' });
        return;
      }
      if (caps.hasMedia && effectiveTask !== 'vision') {
        skipped.push({ tier, reason: 'คำขอนี้แนบสื่อมาด้วย แต่ชั้นนี้เป็นโมเดลข้อความ — มองรูปไม่เห็น จึงไม่เดา' });
        return;
      }
      push(effectiveTask === 'vision' ? 'สาย vision ของ Workers AI อ่านรูปได้จริงโดยไม่ต้องมีคีย์' : 'โควต้าฟรีรายวันของ Cloudflare ไม่ต้องมีคีย์ — เป็นตัวหลักของงานคุยทั่วไปตอนไม่มีคีย์ Gemini');
      return;
    }

    if (tier === 'public-ai') {
      if (!publicAi) {
        skipped.push({ tier, reason: 'ชุดสำรองไม่ใช้คีย์ถูกปิด/ไม่พร้อมในคำขอนี้' });
        return;
      }
      if (caps.hasMedia) {
        skipped.push({ tier, reason: 'ชุดสำรองรับแต่ข้อความล้วน — อ่านรูป/ฟังเสียงไม่ได้ ให้ตอบจะกลายเป็นเดา' });
        return;
      }
      push('ที่พึ่งตอนชั้นบนหมดโควต้า — ตอบข้อความล้วนได้โดยไม่ต้องมีคีย์');
      return;
    }

    // offline-isan — มีได้ 2 บทในแผนเดียวกัน:
    //   (ก) "ถามเครื่องก่อน" (probe) เมื่อมีชั้นออนไลน์เรียงต่อท้าย — ยอมรับคำตอบเฉพาะตอนที่อิงของจริง
    //       (คิวงานในเครื่อง / ราคาจากบิลจริง / คู่มือ EV / นาฬิกา / สถานะซิงค์-สต็อก) ไม่งั้นยกให้คลาวด์ตอบต่อ
    //   (ข) ชั้นปิดท้ายของทุกแผนก — ตอบเสมอ ไม่มีวันล้ม
    if (!offline) {
      skipped.push({ tier, reason: 'ชั้นออฟไลน์ถูกปิดในคำขอนี้ (ไม่ควรเกิด — Local-0.1 อยู่ในโค้ดเสมอ)' });
      return;
    }
    const probe = index < spec.tierOrder.length - 1;
    push(
      probe
        ? (spec.localFirst
          ? 'แผนกนี้ถามเครื่องร้านก่อน — คิวงาน/สต็อก/ซิงค์เป็นข้อมูลจริงในเครื่อง ตอบทันที เป็นส่วนตัว และไม่เผาโควต้า (ถ้าเครื่องไม่มีข้อมูลจริงจะยกให้คลาวด์ตอบต่อ)'
          : 'ถามเครื่องก่อนใช้โมเดลฟรี — Local-0.1 มีช่วงราคาจากบิลจริง/คู่มือ EV ซึ่งแม่นกว่าการเดาของโมเดลทั่วไป (ตอบเฉพาะตอนอิงของจริง ไม่งั้นยกให้ชั้นถัดไป)')
        : 'ชั้นสุดท้าย: ตอบจากคลังความรู้ในเครื่องร้านเสมอ ไม่มีวันล้ม ไม่ใช้เน็ต ไม่ใช้โควต้า',
      probe,
    );
  });

  // กันแผนว่าง/ไม่มีชั้นปิดท้าย — Local-0.1 "แบบไม่ใช่ probe" ต้องอยู่ท้ายสุดเสมอ
  // (probe ตอบเฉพาะตอนอิงของจริง ถ้าไม่อิงต้องยังมีตัวปิดท้ายให้ร้านได้คำตอบ ไม่อย่างนั้นแผนจะจบแบบเงียบ ๆ)
  const lastStep = steps[steps.length - 1];
  if (offline && (!lastStep || lastStep.tier !== 'offline-isan' || lastStep.probe)) {
    steps.push({
      tier: 'offline-isan',
      label: TIER_LABEL['offline-isan'],
      model: 'Local-0.1',
      timeoutMs: 0,
      delayBeforeMs: cascadeTier('offline-isan').delayBeforeMs,
      reason: 'เพิ่มอัตโนมัติ: ทุกแผนกต้องมีคำตอบจากเครื่องร้านปิดท้าย (ร้านไม่มีวันเงียบ)',
    });
  }

  const chain = steps.map((s) => s.tier).join(' → ');
  const note = steps.length > 1
    ? `${spec.emoji} ${spec.name}: ${chain} (งบ ${Math.round(spec.budgetMs / 1000)} วิ)`
    : `${spec.emoji} ${spec.name}: ตอบในเครื่องร้านเท่านั้น — ${chain}`;
  return { department: spec, task: effectiveTask, steps, skipped, budgetMs: spec.budgetMs, note };
}

/**
 * เหตุผลที่แผนกนี้ "ไม่ใช้แชทสาธารณะ" (คืน '' ถ้าแผนกใช้ได้) — รันไทม์เอาไปบอกผู้ใช้ตรง ๆ
 * ตอนร้านเลือกสายไม่ใช้คีย์ (provider=public) แต่งานดันเป็นงานเงิน/ราคา/รูป/EV/ข้อมูลร้าน
 * เพื่อไม่ให้ดูเหมือนแอปเพิกเฉยต่อสิ่งที่ร้านตั้งค่าไว้
 */
export function publicAiBlockedReason(plan: DeptPlan): string {
  if (plan.steps.some((s) => s.tier === 'public-ai')) return '';
  return plan.skipped.find((s) => s.tier === 'public-ai')?.reason || '';
}

/** สายพร้อมใช้ของแผนก (ชื่อชั้นสั้น ๆ) — ใช้ในหน้าตั้งค่าและ /api/health */
export function readyTiers(dept: DeptPlan): string[] {
  return dept.steps.map((s) => s.tier);
}

export interface DepartmentSummaryRow {
  id: DepartmentId;
  emoji: string;
  name: string;
  shortName: string;
  mission: string;
  bestFor: string[];
  /** ลำดับชั้นพร้อมใช้จริงในรันไทม์นี้ */
  plan: string;
  /** ตัวที่เก่งสุดและได้ทำก่อน (ชื่อไทย) */
  primary: string;
  /** ชั้นที่ถูกข้าม + เหตุผล (โชว์ให้เจ้าของร้านรู้ว่าทำไม) */
  skipped: Array<{ tier: TierId; reason: string }>;
  budgetMs: number;
  localFirst: boolean;
  clientFallback?: string;
  why: string;
}

/**
 * ตารางสรุปทุกแผนกสำหรับหน้าตั้งค่า / /api/health / npm run cf:ai:check
 * — ส่ง caps ของรันไทม์จริงมา จะได้เห็นภาพเดียวกับที่ร้านจะเจอ ไม่ใช่ภาพในอุดมคติ
 */
export function departmentSummary(caps: AiCaps = {}): DepartmentSummaryRow[] {
  return AI_DEPARTMENTS.map((d) => {
    const plan = planForDepartment(d.id, { ...caps, hasMedia: d.task === 'vision' });
    return {
      id: d.id,
      emoji: d.emoji,
      name: d.name,
      shortName: DEPARTMENT_SHORT_NAME[d.id],
      mission: d.mission,
      bestFor: d.bestFor,
      plan: plan.steps.map((s) => (s.probe ? `${s.tier} (ถามเครื่องก่อน)` : s.tier)).join(' → '),
      primary: plan.steps[0]?.label || '—',
      skipped: plan.skipped,
      budgetMs: d.budgetMs,
      localFirst: Boolean(d.localFirst),
      ...(d.clientFallback ? { clientFallback: d.clientFallback } : {}),
      why: d.why,
    };
  });
}

/** ข้อความไทยสั้น ๆ ไว้ log ทุกคำขอ: "แผนกไหน · ทำไม · ใครจะได้ตอบ" */
export function routeLogLine(route: RouteResult, plan: DeptPlan): string {
  return `[dept] ${route.department.emoji} ${route.department.name} ← ${route.signals[0] || 'ไม่ระบุเหตุผล'} | แผน: ${plan.note}`;
}
