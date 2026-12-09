/**
 * คลังความรู้ชิ้นส่วนอะไหล่ (Parts Knowledge) — สมองกลาง "คำไหน = ชิ้นไหน" ของร้าน
 *
 * ทำไมต้องมี (มติลูกพี่ 2026-12-01 รอบแชท "ค้นหาอะไหล่ โซ่ราวลิ้น เวฟ 100s"):
 *   แชทตอบผิดเพราะ "ไม่รู้ว่าคำที่ช่างพูดหมายถึงชิ้นไหน" (โซ่ราวลิ้น = โซ่แคม กำหนดจังหวะวาล์ว
 *   แต่โดนตอบเป็นโซ่ขับ/โซ่สเตอร์ที่ส่งกำลังไปล้อ) และลูกพี่ชี้ทางแก้ที่ถูกต้องเองว่า
 *   "ไม่ต้องเพิ่ม AI search มั่ว ๆ และอย่าแก้พรอมต์ให้งงขึ้น — ในฟีเจอร์ผังอะไหล่แท้ที่มีอยู่แล้ว
 *   มีชื่อทางการ/รหัสชิ้นส่วนครบ แค่ให้ระบบไปอ่านตรงนั้น แล้วบันทึกความเข้าใจไว้เป็นฐานออฟไลน์"
 *
 * รอบ 2 (มติลูกพี่ 2026-12-02): ฐานนี้ต้องเป็น "รากของระบบร้าน" ก่อนไปต่อเรื่องการแปล
 *   - ทำผังจริงออฟไลน์แยกชนิดเครื่องยนต์ (2 จังหวะ / 4 จังหวะ / AT ออโตเมติก) ให้ร้านสื่อสารตรงกัน
 *   - ฐานคำศัพท์นี้ทำหน้าที่เป็น "ตัวแปลกลาง" (คำตลาด/คำถิ่น → คำมาตรฐานร้าน → อังกฤษ)
 *     และส่งออกเป็น Custom Terminology ของ AWS Translate ได้เมื่อพร้อม (กันแปลเพี้ยน)
 *   - โหมดออนไลน์ต้อง "เรียนจากออฟไลน์": ข้อเท็จจริงจากคลังถูกแนบเข้าพรอมต์ และผลจากตลาด
 *     ที่ขัดกับคลังต้องโดนด่านตรวจ (ตัด/ติดป้าย) พร้อมบันทึกเป็นข้อขัดแย้งให้ช่างตัดสิน
 *
 * ลำดับแหล่งความรู้ (เชื่อถือมาก → น้อย):
 *   1) ผังอะไหล่แท้ (fiche/PSS) — ชื่อทางการ + รหัสชิ้นส่วน = จริงที่สุด (บันทึกตอนดูออนไลน์)
 *   2) สิ่งที่ออนไลน์เข้าใจแล้วถูกบันทึกไว้ (learned: online/user) — มี provenance กำกับเสมอ
 *   3) คลังศัพท์ช่างในไฟล์นี้ (curated) — คำปากตลาด ↔ ชื่อการค้า ↔ หน้าที่ชิ้นส่วน
 *
 * กติกาที่ล็อกไว้ (กันงานพังซ้ำ):
 *   - ไม่แก้ system prompt ให้ยาวขึ้นเพื่อ "สอน" โมเดล — ความรู้ต้องอยู่ในคลังที่ตรวจ/เทสต์ได้
 *   - ทุกคำตอบจากคลังต้องบอกแหล่ง (curated/fiche/online) ห้ามอ้างมั่วว่ารู้เอง
 *   - learned มีเพดาน + dedupe + วันเวลาที่บันทึก (กันบวมและกันคำตอบเก่าค้างเป็นความจริงตลอดกาล)
 *   - โมดูลนี้ pure ล้วน (ไม่ import อะไร) → เทสต์ออฟไลน์ได้ทั้งใน Node/Workers/เบราว์เซอร์
 */

// ---------------------------------------------------------------------------
// 1) คลังศัพท์ช่าง (curated) — เขียนจากความรู้ช่างจริง ไม่เดา
// ---------------------------------------------------------------------------
export interface PartTerm {
  id: string;
  /** ชื่อการค้า/ชื่อที่ช่างไทยเรียกกันทั่วไป */
  trade: string;
  /** ชื่อแนวแคตตาล็อก/ผังแท้ (ใช้ค้นภายนอกได้ผลกว่าคำปากตลาด) */
  official: string;
  /** คำเรียกปากตลาด/คำย่อ/คำที่ช่างพิมพ์ผิดบ่อย */
  synonyms: string[];
  /** ระบบในรถที่ชิ้นส่วนนี้อยู่ */
  system: string;
  /** หน้าที่จริง 1-2 ประโยค (สั้น ชัด ไม่คลุมเครือ) */
  role: string;
  /** ชิ้นที่คนสับสนบ่อย + เหตุผล (กันตอบผิดแบบเคสโซ่ราวลิ้น) */
  confuseWith?: { trade: string; why: string };
  /** คำค้นภายนอก (BigGo/ตลาดอะไหล่) ที่ให้ผลตรงที่สุด */
  searchTerms: string[];
}

export const PART_TERMS: PartTerm[] = [
  {
    id: 'timing-chain',
    trade: 'โซ่ราวลิ้น',
    official: 'โซ่ราวลิ้น (TIMING CHAIN / CHAIN CAM)',
    synonyms: ['โซ่แคม', 'โซ่ไทม์มิ่ง', 'โซ่ลูกเบี้ยว', 'โซ่ราว', 'โซ่แคมชาฟ', 'chain cam', 'timing chain'],
    system: 'ฝาสูบ / ชุดเพลาลูกเบี้ยว',
    role: 'ถ่ายกำลังจากเพลาข้อเหวี่ยงขึ้นไปหมุนเพลาลูกเบี้ยว เพื่อกำหนดจังหวะเปิด-ปิดวาล์วให้ตรงกับจังหวะลูกสูบ',
    confuseWith: {
      trade: 'โซ่ขับ / โซ่สเตอร์',
      why: 'โซ่ขับส่งกำลังจากเครื่องยนต์ไปล้อหลัง (อยู่ภายนอกแคร้ง) คนละชิ้น คนละอาการเสียกับโซ่ราวลิ้นที่อยู่ในฝาสูบ',
    },
    searchTerms: ['โซ่ราวลิ้น', 'โซ่แคม', 'timing chain', 'chain cam'],
  },
  {
    id: 'drive-chain',
    trade: 'โซ่ขับ (โซ่สเตอร์)',
    official: 'โซ่ส่งกำลัง (DRIVE CHAIN)',
    synonyms: ['โซ่สเตอร์', 'โซ่', 'โซ่มอเตอร์ไซค์', 'โซ่ขับ', 'drive chain', 'โซ่428', 'โซ่420'],
    system: 'ระบบส่งกำลังท้าย',
    role: 'ส่งกำลังจากสเตอร์หน้า (เพลาเกียร์) ไปสเตอร์หลังเพื่อหมุนล้อหลัง',
    confuseWith: {
      trade: 'โซ่ราวลิ้น',
      why: 'โซ่ราวลิ้นอยู่ในฝาสูบทำหน้าที่ตั้งจังหวะวาล์ว ไม่ใช่ตัวที่หย่อนแล้วต้องปรับตั้งความตึงแบบโซ่ขับ',
    },
    searchTerms: ['โซ่มอเตอร์ไซค์', 'โซ่ขับ', 'drive chain', 'โซ่ 428'],
  },
  {
    id: 'sprocket',
    trade: 'สเตอร์ (เฟืองโซ่)',
    official: 'เฟืองโซ่หน้า-หลัง (SPROCKET)',
    synonyms: ['เฟือง', 'สเตอร์หน้า', 'สเตอร์หลัง', 'เฟืองหน้า', 'เฟืองหลัง', 'sprocket'],
    system: 'ระบบส่งกำลังท้าย',
    role: 'เฟืองที่ขบกับโซ่ขับ เพื่อแปลงรอบ/แรงบิดจากเกียร์ไปยังล้อหลัง',
    searchTerms: ['สเตอร์', 'เฟืองโซ่', 'sprocket'],
  },
  {
    id: 'spark-plug',
    trade: 'หัวเทียน',
    official: 'หัวเทียน (SPARK PLUG)',
    synonyms: ['หัวเตียน', 'plug', 'spark plug'],
    system: 'จุดระเบิด',
    role: 'จุดประกายไฟเผาไหม้ส่วนผสมในกระบอกสูบ',
    searchTerms: ['หัวเทียน', 'spark plug'],
  },
  {
    id: 'ignition-coil',
    trade: 'คอยล์จุดระเบิด',
    official: 'คอยล์จุดระเบิด (IGNITION COIL)',
    synonyms: ['คอยล์', 'คอยล์ไฟ', 'coil'],
    system: 'จุดระเบิด',
    role: 'แปลงแรงดันไฟต่ำจากกล่อง CDI/ECU เป็นแรงดันสูงส่งไปหัวเทียน',
    searchTerms: ['คอยล์จุดระเบิด', 'ignition coil'],
  },
  {
    id: 'stator',
    trade: 'ไดชาร์จ (ขดลวดสเตเตอร์)',
    official: 'ขดลวดสเตเตอร์ (STATOR / GENERATOR COIL)',
    synonyms: ['ได', 'ไดชาร์จ', 'ขดลวดไฟ', 'สเตเตอร์', 'stator'],
    system: 'ประจุ/ไฟฟ้า',
    role: 'สร้างกระแสไฟสลับจากแม่เหล็กโรเตอร์ เพื่อเลี้ยงระบบและประจุแบต',
    confuseWith: {
      trade: 'ชุดชาร์จ (เร็กกูเลเตอร์)',
      why: 'ไดชาร์จ=ตัวผลิตไฟ ส่วนชุดชาร์จ=ตัวแปลง/คุมแรงดันไฟ — เสียคนละแบบ วัดคนละอย่าง',
    },
    searchTerms: ['ขดลวดสเตเตอร์', 'ไดชาร์จ', 'stator'],
  },
  {
    id: 'regulator',
    trade: 'ชุดชาร์จ (เร็กกูเลเตอร์)',
    official: 'เร็กกูเลเตอร์/เรกติไฟเออร์ (REGULATOR RECTIFIER)',
    synonyms: ['เร็ก', 'เรกูเลเตอร์', 'ชุดชาร์จ', 'rectifier', 'regulator'],
    system: 'ประจุ/ไฟฟ้า',
    role: 'แปลงไฟสลับจากสเตเตอร์เป็นไฟตรง และคุมแรงดันไฟประจุแบตไม่ให้เกิน',
    searchTerms: ['เร็กกูเลเตอร์', 'ชุดชาร์จ', 'rectifier'],
  },
  {
    id: 'battery',
    trade: 'แบตเตอรี่',
    official: 'แบตเตอรี่ (BATTERY)',
    synonyms: ['แบต', 'battery', 'แบตแห้ง', 'แบตน้ำ'],
    system: 'ประจุ/ไฟฟ้า',
    role: 'เก็บไฟเลี้ยงสตาร์ตและระบบไฟฟ้าตอนเครื่องดับ/รอบต่ำ',
    searchTerms: ['แบตเตอรี่มอเตอร์ไซค์', 'battery'],
  },
  {
    id: 'brake-pad',
    trade: 'ผ้าเบรก',
    official: 'ผ้าเบรก (BRAKE PAD / BRAKE SHOE)',
    synonyms: ['ผ้าเบรค', 'ผ้าดิสก์', 'ผ้าเบรกหน้า', 'ผ้าเบรกหลัง', 'brake pad'],
    system: 'เบรก',
    role: 'เสียดสีกับจานเบรก/ดุมเบรกเพื่อลดความเร็ว',
    searchTerms: ['ผ้าเบรก', 'brake pad'],
  },
  {
    id: 'brake-disc',
    trade: 'จานเบรก',
    official: 'จานเบรก (BRAKE DISC)',
    synonyms: ['ดิสก์เบรก', 'จานดิสก์', 'disc brake'],
    system: 'เบรก',
    role: 'จานเหล็กที่ผ้าเบรกหนีบเพื่อหยุดล้อ',
    searchTerms: ['จานเบรก', 'ดิสก์เบรก', 'brake disc'],
  },
  {
    id: 'fork',
    trade: 'โช้คอัพหน้า',
    official: 'ชุดโช้คอัพหน้า (FRONT FORK)',
    synonyms: ['โช้ค', 'โช๊ค', 'โช้คหน้า', 'fork'],
    system: 'ช่วงล่าง',
    role: 'รองรับแรงกระแทกล้อหน้าและคุมการยุบ-ยืด',
    searchTerms: ['โช้คอัพหน้า', 'front fork'],
  },
  {
    id: 'rear-shock',
    trade: 'โช้คอัพหลัง',
    official: 'โช้คอัพหลัง (REAR CUSHION)',
    synonyms: ['โช้คหลัง', 'สปริงหลัง', 'rear shock'],
    system: 'ช่วงล่าง',
    role: 'รองรับแรงกระแทกล้อหลัง/สวิงอาร์ม',
    searchTerms: ['โช้คอัพหลัง', 'rear shock'],
  },
  {
    id: 'piston',
    trade: 'ลูกสูบ + แหวน',
    official: 'ชุดลูกสูบ/แหวนลูกสูบ (PISTON / RING)',
    synonyms: ['ลูกสูบ', 'แหวน', 'แหวนลูกสูบ', 'piston'],
    system: 'เครื่องยนต์ล่าง',
    role: 'รับแรงระเบิดpushลูกสูบลงหมุนเพลาข้อเหวี่ยง แหวนทำหน้าที่กวาดน้ำมัน/กันกำลังอัดรั่ว',
    searchTerms: ['ลูกสูบ', 'แหวนลูกสูบ', 'piston'],
  },
  {
    id: 'clutch',
    trade: 'ชุดคลัตช์',
    official: 'ชุดคลัตช์ (CLUTCH SET)',
    synonyms: ['คลัตช์', 'ครัตช์', 'ผ้าคลัตช์', 'clutch'],
    system: 'ส่งกำลัง',
    role: 'ตัด/ต่อกำลังจากข้อเหวี่ยงเข้าเกียร์',
    searchTerms: ['ชุดคลัตช์', 'ผ้าคลัตช์', 'clutch set'],
  },
  {
    id: 'air-filter',
    trade: 'ไส้กรองอากาศ',
    official: 'ไส้กรองอากาศ (AIR FILTER)',
    synonyms: ['กรองอากาศ', 'ไส้กรอง', 'air filter'],
    system: 'ไอดี',
    role: 'กรองฝุ่นก่อนอากาศเข้าห้องเผาไหม้',
    searchTerms: ['ไส้กรองอากาศ', 'air filter'],
  },
  {
    id: 'oil-filter',
    trade: 'ไส้กรองน้ำมันเครื่อง',
    official: 'ตะแกรง/ไส้กรองน้ำมันเครื่อง (OIL FILTER)',
    synonyms: ['กรองเครื่อง', 'ตะแกรงกรอง', 'oil filter'],
    system: 'หล่อลื่น',
    role: 'กรองเขม่า/เศษโลหะในน้ำมันเครื่อง',
    searchTerms: ['ไส้กรองน้ำมันเครื่อง', 'oil filter'],
  },
  {
    id: 'valve',
    trade: 'วาล์ว (ระยะวาล์ว)',
    official: 'วาล์วไอดี-ไอเสีย (VALVE)',
    synonyms: ['วาวล์', 'ระยะวาล์ว', 'ตั้งวาล์ว', 'valve'],
    system: 'ฝาสูบ',
    role: 'ประตูเปิด-ปิดไอดีเข้า/ไอเสียออกตามจังหวะแคม',
    searchTerms: ['วาล์ว', 'valve'],
  },
  {
    id: 'camshaft',
    trade: 'เพลาลูกเบี้ยว',
    official: 'เพลาลูกเบี้ยว (CAMSHAFT)',
    synonyms: ['แคมชาฟ', 'แคม', 'camshaft', 'เพลาลูกเบี้ยว'],
    system: 'ฝาสูบ',
    role: 'ลูกเบี้ยวบนเพลา กดวาล์วเปิด-ปิดตามจังหวะที่โซ่ราวลิ้นพาหมุน',
    searchTerms: ['เพลาลูกเบี้ยว', 'camshaft'],
  },
  {
    id: 'crankshaft',
    trade: 'เพลาข้อเหวี่ยง',
    official: 'เพลาข้อเหวี่ยง (CRANKSHAFT)',
    synonyms: ['ข้อเหวี่ยง', 'เพลาข้อ', 'crankshaft', 'ก้านสูบ'],
    system: 'เครื่องยนต์ล่าง',
    role: 'แปลงการเคลื่อนที่ขึ้น-ลงของลูกสูบเป็นแรงหมุน',
    searchTerms: ['เพลาข้อเหวี่ยง', 'crankshaft'],
  },
  {
    id: 'head-gasket',
    trade: 'ประเก็นฝาสูบ',
    official: 'ประเก็นฝาสูบ (HEAD GASKET)',
    synonyms: ['ประเก็น', 'ปะเก็น', 'gasket'],
    system: 'ฝาสูบ',
    role: 'ซีลระหว่างฝาสูบกับเสื้อสูบ กันกำลังอัด/น้ำมันรั่ว',
    searchTerms: ['ประเก็นฝาสูบ', 'head gasket'],
  },
  {
    id: 'cvt-belt',
    trade: 'สายพานขับ (CVT)',
    official: 'สายพานขับ (V-BELT)',
    synonyms: ['สายพาน', 'belt', 'v-belt', 'สายพาน cvt'],
    system: 'ส่งกำลัง CVT (สกูตเตอร์)',
    role: 'ส่งกำลังจากพูลเลย์หน้าไปพูลเลย์หลังในรถสกูตเตอร์',
    confuseWith: {
      trade: 'โซ่ขับ',
      why: 'รถสกูตเตอร์ใช้สายพาน CVT ไม่มีโซ่ขับ — ค้นคำว่าโซ่ในรถออโต้จะได้ของผิดรุ่น',
    },
    searchTerms: ['สายพานขับ', 'v-belt'],
  },
  {
    id: 'cvt-weight',
    trade: 'เม็ดตุ้มถ่วง (ลูกกลิ้ง CVT)',
    official: 'ชุดลูกกลิ้งถ่วงน้ำหนัก (ROLLER WEIGHT)',
    synonyms: ['เม็ดถ่วง', 'ตุ้มถ่วง', 'ลูกกลิ้ง', 'roller'],
    system: 'ส่งกำลัง CVT',
    role: 'ถ่วงให้พูลเลย์หน้าหุบ-กางตามรอบเครื่อง',
    searchTerms: ['เม็ดตุ้มถ่วง', 'ลูกกลิ้ง cvt'],
  },
  {
    id: 'wheel-bearing',
    trade: 'ลูกปืนล้อ',
    official: 'ตลับลูกปืนล้อ (WHEEL BEARING)',
    synonyms: ['ลูกปืน', 'แบร์ริ่ง', 'bearing'],
    system: 'ล้อ/ช่วงล่าง',
    role: 'รองรับการหมุนของดุมล้อให้ลื่นและนิ่ง',
    searchTerms: ['ลูกปืนล้อ', 'wheel bearing'],
  },
  {
    id: 'tire',
    trade: 'ยางนอก/ยางใน',
    official: 'ยางล้อ (TIRE / TUBE)',
    synonyms: ['ยาง', 'ยางนอก', 'ยางใน', 'tire', 'tube'],
    system: 'ล้อ',
    role: 'สัมผัสพื้นถนน ดูดซับแรงกระแทก และรับน้ำหนักรถ',
    searchTerms: ['ยางมอเตอร์ไซค์', 'tire'],
  },
  {
    id: 'fuse',
    trade: 'ฟิวส์',
    official: 'ฟิวส์ (FUSE)',
    synonyms: ['ฟิว', 'fuse'],
    system: 'ไฟฟ้า',
    role: 'ตัดวงจรเมื่อกระแสเกินกัน wiring/อุปกรณ์ไหม้',
    searchTerms: ['ฟิวส์', 'fuse'],
  },
  {
    id: 'relay',
    trade: 'รีเลย์',
    official: 'รีเลย์ (RELAY)',
    synonyms: ['รีเลย์สตาร์ท', 'relay'],
    system: 'ไฟฟ้า',
    role: 'สวิตช์แม่เหล็กไฟฟ้า รับสัญญาณไฟกระแสต่ำไปตัดต่อวงจรกระแสสูง (เช่น วงจรมอเตอร์สตาร์ต)',
    searchTerms: ['รีเลย์', 'relay'],
  },
  {
    id: 'engine-oil',
    trade: 'น้ำมันเครื่อง',
    official: 'น้ำมันหล่อลื่นเครื่องยนต์ (ENGINE OIL)',
    synonyms: ['น้ำมันเครื่อง 4t', 'น้ำมันเครื่องมอเตอร์ไซค์', 'น้ำมันหล่อลื่น', 'engine oil', 'น้ำมัน 10w'],
    system: 'หล่อลื่นเครื่องยนต์',
    role: 'หล่อลื่น ระบายความร้อน และทำความสะอาดภายในเครื่องยนต์ ต้องเปลี่ยนตามระยะ และเลือกค่าความหนืด/มาตรฐานให้ตรงชนิดรถ',
    confuseWith: {
      trade: 'น้ำมันเฟืองท้าย (รถ AT)',
      why: 'คนละช่อง คนละระบบ — รถ AT มีทั้งน้ำมันเครื่องและน้ำมันเฟืองท้ายแยกกัน เติมแทนกันไม่ได้',
    },
    searchTerms: ['น้ำมันเครื่อง 4t', 'น้ำมันเครื่องมอเตอร์ไซค์', 'engine oil'],
  },
  {
    id: 'reed-valve',
    trade: 'ลิ้นปีกผีเสื้อ (ลิ้นซัง)',
    official: 'ลิ้นไอดี (REED VALVE)',
    synonyms: ['ลิ้นซัง', 'รีดวาล์ว', 'ลิ้นไอดี', 'ลิ้น 2 จังหวะ', 'reed valve'],
    system: 'ไอดี / ห้องข้อเหวี่ยง (เฉพาะ 2 จังหวะ)',
    role: 'เปิด-ปิดทางไอดีเข้าห้องข้อเหวี่ยงตามแรงดูดของลูกสูบ ทำหน้าที่แทนวาล์วฝาสูบในเครื่อง 2 จังหวะ',
    confuseWith: {
      trade: 'วาล์วฝาสูบ (4 จังหวะ)',
      why: 'เครื่อง 2 จังหวะไม่มีวาล์วฝาสูบและไม่มีเพลาลูกเบี้ยว — เบิกวาล์วไปใส่รถ 2 จังหวะใส่ไม่ได้เลย',
    },
    searchTerms: ['รีดวาล์ว', 'ลิ้นปีกผีเสื้อ', 'reed valve'],
  },
  {
    id: 'autolube-pump',
    trade: 'ปั๊มน้ำมันข้าง (ออโตลูป)',
    official: 'ปั๊มน้ำมันหล่อลื่น 2 จังหวะ (AUTOLUBE / OIL PUMP)',
    synonyms: ['ปั๊มออโตลูป', 'ปั๊มน้ำมัน 2 จังหวะ', 'ปั๊มข้าง', 'ปั๊มน้ำมันข้าง', 'autolube'],
    system: 'หล่อลื่น (เฉพาะ 2 จังหวะ)',
    role: 'ปั๊มน้ำมันข้าง (2T) ผสมเข้าเชื้อเพลิงตามรอบเครื่อง เพื่อหล่อลื่นลูกสูบและแบริ่งข้อเหวี่ยง',
    confuseWith: {
      trade: 'ปั๊มน้ำมันเครื่อง (4 จังหวะ)',
      why: 'คนละหน้าที่ — ปั๊ม 4 จังหวะสร้างแรงดันน้ำมันเครื่องหมุนเวียนในเครื่อง ไม่ใช่น้ำมันข้างผสมเชื้อเพลิง',
    },
    searchTerms: ['ปั๊มน้ำมันข้าง', 'ปั๊มออโตลูป', 'autolube pump'],
  },
  {
    id: 'clutch-at',
    trade: 'ชุดคลัตช์ออโต้ (ชามคลัตช์)',
    official: 'ชุดคลัตช์แรงเหวี่ยง (CENTRIFUGAL CLUTCH)',
    synonyms: ['ชามคลัตช์', 'คลัตช์แรงเหวี่ยง', 'คลัตช์ออโต้', 'ผ้าคลัตช์ออโต้', 'คลัตช์ at'],
    system: 'CVT / ส่งกำลัง (รถ AT)',
    role: 'จับ-ปล่อยกำลังจากพูลเลย์หลังไปเฟืองท้ายด้วยแรงเหวี่ยงตามรอบเครื่อง ไม่ต้องบีบก้านคลัตช์',
    confuseWith: {
      trade: 'ชุดคลัตช์รถเกียร์ธรรมดา',
      why: 'รถ AT ไม่มีก้านคลัตช์และไม่มีแผ่นคลัตช์แบบเกียร์ธรรมดา — เบิกผิดชุดใส่ไม่เข้า',
    },
    searchTerms: ['ชามคลัตช์', 'ชุดคลัตช์ออโต้', 'centrifugal clutch'],
  },
  {
    id: 'gear-oil',
    trade: 'น้ำมันเฟืองท้าย (รถ AT)',
    official: 'น้ำมันเฟืองท้าย (GEAR OIL / FINAL DRIVE OIL)',
    synonyms: ['น้ำมันเฟืองท้าย', 'น้ำมันเกียร์ at', 'น้ำมันเฟืองท้าย at', 'gear oil'],
    system: 'CVT / เฟืองท้าย (รถ AT)',
    role: 'หล่อลื่นเฟืองท้ายของรถ AT เป็นระบบแยกจากน้ำมันเครื่อง ต้องเปลี่ยนตามระยะของมันเอง',
    confuseWith: {
      trade: 'น้ำมันเครื่อง',
      why: 'เติมผิดช่องและใช้แทนกันไม่ได้ — น้ำมันเฟืองท้ายอยู่ที่ช่องเฟืองท้ายท้ายเครื่องรถ AT',
    },
    searchTerms: ['น้ำมันเฟืองท้าย', 'gear oil', 'final drive oil'],
  },
];

// ---------------------------------------------------------------------------
// 2) จับคู่คำที่ช่างพิมพ์/พูด → ชิ้นส่วนจริง
// ---------------------------------------------------------------------------
// คำที่ไม่ช่วยระบุว่า "ชิ้นไหน" (คำกริยา/คำสุภาพ/คำชี้) — ใช้ \b ไม่ได้เพราะภาษาไทยไม่มี word boundary
// จึงแบ่งเป็น (ก) คำที่ยกทิ้งได้ทั้งคำ และ (ข) คำนำหน้าที่ตัดได้ปลอดภัย (ยาวพอและไม่ไปเฉือนคำอื่น เช่น "เพลาข้อเหวี่ยง"/"ดุมล้อ")
const FILLER_TOKENS = ['ค้นหา','ค้น','หา','ขอ','เช็ก','เช็ค','ดู','ราคา','เท่าไหร่','เท่าไร','หน่อย','ครับ','ค่ะ','จ้า','เด้อ','นะ','ซิ','ที','อะไหล่','ของ','ตัว','อัน','มี','ไหม','มั้ย','คือ','อะไร','เปลี่ยน','ใส่','ใช้'];
const FILLER_PREFIXES = ['ค้นหาอะไหล่','ค้นหา','ค้น','เช็ค','เช็ก','เท่าไหร่','เท่าไร','อยาก','ต้องการ','ช่วย','หน่อย'];

/** ตัดคำสุภาพ/คำกริยา/คำฟุ่มเฟือยที่รบกวนการจับคู่ออก คงคำชิ้นส่วนไว้ครบ แล้ว lower-case */
export function normalizePartText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((token) => {
      let t = token;
      for (const pre of FILLER_PREFIXES) {
        if (t.startsWith(pre) && t.length - pre.length >= 2) { t = t.slice(pre.length); break; }
      }
      return FILLER_TOKENS.includes(t) ? '' : t;
    })
    .filter(Boolean)
    .join(' ');
}

export interface PartLookupHit {
  term: PartTerm;
  /** คำที่ตรงจนจับคู่ได้ (ใช้โชว์ว่า "ได้ยินคำไหน") */
  matched: string;
  score: number;
}

/** ค้นคลังศัพท์ช่าง: คำปากตลาด/คำย่อ/อังกฤษ → ชิ้นส่วนที่ใช่ */
export function lookupPartTerm(query: string): PartLookupHit | null {
  const q = normalizePartText(query);
  if (!q) return null;
  let best: PartLookupHit | null = null;
  for (const term of PART_TERMS) {
    const cands: Array<[string, number]> = [
      [term.trade, 90],
      ...term.synonyms.map((s): [string, number] => [s, 85]),
      ...term.searchTerms.map((s): [string, number] => [s, 80]),
    ];
    for (const [raw, base] of cands) {
      const c = normalizePartText(raw);
      // คำสั้นกำกวม (เช่น "โซ่" เฉย ๆ) ห้ามยึดคำตอบทั้งประโยค — เคสจริงที่ทำให้ตอบผิดชิ้น
      if (!c || c.length < 4) continue;
      let score = 0;
      if (q === c) score = base + 10;
      // จับได้ทั้งสองทาง: ผู้ใช้พิมพ์คำเต็ม/พิมพ์แค่บางส่วนของชื่อ (เช่น "ราวลิ้น")
      // แต่คำสั้นกว่า 4 ตัวอักษร (เช่น "โซ่" เฉย ๆ) ห้ามจับแบบบางส่วน — กำกวมเกินกว่าจะฟันว่าเป็นชิ้นไหน
      else if (q.includes(c) || (q.length >= 4 && c.includes(q))) score = base - Math.abs(q.length - c.length);
      if (score > 0 && (!best || score > best.score)) {
        best = { term, matched: raw, score };
      }
    }
  }
  return best && best.score > 40 ? best : null;
}

/** คำค้นหลักที่ควรส่งเข้าระบบค้นอะไหล่ภายนอก (คำการค้า/แคตตาล็อก ไม่ใช่ประโยคบอกเล่า) */
export function primarySearchTerm(query: string): string {
  const hit = lookupPartTerm(query);
  return hit ? hit.term.searchTerms[0] || hit.term.trade : '';
}

/** ชุดคำค้นทั้งหมดที่ควรลอง (เรียงจากความตรงที่สุด) — ใช้ทั้งค้นภายนอกและสอนช่าง */
export function searchTermsForPart(query: string): string[] {
  const hit = lookupPartTerm(query);
  if (!hit) return [];
  const out: string[] = [];
  for (const s of [hit.term.trade, ...hit.term.searchTerms, ...hit.term.synonyms]) {
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3) ชั้น "ความเข้าใจที่บันทึกไว้" (learned) — ฐานรากของโหมดออฟไลน์
//    แหล่ง: fiche (ผังแท้) > user (ช่างสอนเอง) > online (AI ชั้นเชื่อถือได้ตอบไว้)
// ---------------------------------------------------------------------------
export type LearnedSource = 'fiche' | 'user' | 'online';

export interface LearnedPart {
  /** คำค้นเดิมที่เจอ (normalized) */
  q: string;
  /** ชื่อ/รหัสชิ้นส่วนที่ระบบเรียนมา (เช่น ชื่อทางการจากผังแท้ + รหัส) */
  names: string[];
  source: LearnedSource;
  ts: number;
}

export interface KnowledgeStore {
  get(): string | null;
  set(v: string): void;
}

/** ลำดับความเชื่อถือของแหล่งความรู้: สูงกว่าชนะเสมอ (กันข้อมูลตลาดกลบความจริงของร้าน) */
export const SOURCE_PRIORITY: Record<LearnedSource, number> = { fiche: 3, user: 2, online: 1 };

export const LEARNED_PARTS_KEY = 'motorboy:learned_parts_v1';
export const LEARNED_PARTS_MAX = 120;

/** storage เริ่มต้น = localStorage ของเครื่องร้าน (มี guard สำหรับ Node/Workers) */
export function defaultKnowledgeStore(key: string = LEARNED_PARTS_KEY): KnowledgeStore {
  return {
    get() {
      try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    },
    set(v: string) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, v);
      } catch {
        /* เครื่องปิด storage ก็แค่ไม่จำ — ห้ามพังทั้งแชท */
      }
    },
  };
}

export function loadLearnedParts(store: KnowledgeStore): LearnedPart[] {
  try {
    const raw = store.get();
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((x: any) => x && typeof x.q === 'string' && Array.isArray(x.names)).slice(0, LEARNED_PARTS_MAX);
  } catch {
    return [];
  }
}

function saveLearnedParts(store: KnowledgeStore, list: LearnedPart[]): void {
  store.set(JSON.stringify(list.slice(0, LEARNED_PARTS_MAX)));
}

/**
 * บันทึกความเข้าใจใหม่ (dedupe ด้วยคำค้น, รวมชื่อที่ไม่ซ้ำ, เก่าเกินเพดานหลุดออก)
 * คืนรายการหลังบันทึกเพื่อใช้เทสต์/แสดงผลได้
 */
export function rememberPartNames(
  store: KnowledgeStore,
  query: string,
  names: string[],
  source: LearnedSource,
  now: number = Date.now(),
): LearnedPart[] {
  const q = normalizePartText(query);
  const clean = names.map((n) => String(n || '').trim()).filter(Boolean);
  if (!q || !clean.length) return loadLearnedParts(store);
  const list = loadLearnedParts(store);
  const found = list.find((x) => x.q === q);
  if (found) {
    for (const n of clean) if (!found.names.includes(n)) found.names.push(n);
    found.names = found.names.slice(0, 12);
    // ลำดับแหล่งความจริง (มติลูกพี่ 2026-12-02: "ออนไลน์ข้อมูลหลายที่ ทำให้สับสนถ้าไม่มีแหล่งความจริงเป็นรากฐาน")
    // → ผังอะไหล่แท้ > ช่างสอน > ความเข้าใจออนไลน์ · แหล่งที่เชื่อถือต่ำกว่า "ห้ามลดขั้น" แหล่งที่สูงกว่า
    if (SOURCE_PRIORITY[source] >= SOURCE_PRIORITY[found.source]) found.source = source;
    found.ts = now;
  } else {
    list.unshift({ q, names: clean.slice(0, 12), source, ts: now });
  }
  const trimmed = list.slice(0, LEARNED_PARTS_MAX);
  saveLearnedParts(store, trimmed);
  return trimmed;
}

/** บันทึกชื่อทางการ+รหัสจากผังอะไหล่แท้ (แหล่งเชื่อถือสูงสุด) */
export function rememberFicheItems(
  store: KnowledgeStore,
  query: string,
  items: Array<{ name: string; partNo?: string }>,
  now: number = Date.now(),
): LearnedPart[] {
  const names = items
    .map((it) => (it.partNo ? `${String(it.name || '').trim()} (${it.partNo})` : String(it.name || '').trim()))
    .filter(Boolean);
  return rememberPartNames(store, query, names, 'fiche', now);
}

/**
 * บันทึกอะไหล่ทุกชิ้นจากผัง OEM พร้อมบริบทจริงของรุ่น/ปี/หน้า/ตำแหน่ง
 * ใช้ q เป็นชื่ออะไหล่เพื่อให้ค้นย้อนจากคำเรียกได้ และเก็บ Part Number แยกในชื่ออ้างอิง
 */
export function rememberFicheDiagramItems(
  store: KnowledgeStore,
  context: { modelName: string; year: string; pageName: string; pageNo: number },
  items: Array<{ name: string; partNo?: string; marker?: string }>,
  now: number = Date.now(),
): LearnedPart[] {
  const list = loadLearnedParts(store);
  for (const item of items) {
    const name = String(item.name || '').trim();
    const partNo = String(item.partNo || '').trim();
    const q = normalizePartText(name);
    if (!q || !partNo) continue;
    const provenance = [
      'ผัง OEM',
      context.modelName,
      context.year,
      context.pageName,
      context.pageNo ? `หน้า ${context.pageNo}` : '',
      item.marker ? `ตำแหน่ง ${item.marker}` : '',
    ].filter(Boolean).join(' · ');
    const learnedName = `${name} (${partNo}) [${provenance}]`;
    const found = list.find((entry) => entry.q === q && entry.source === 'fiche');
    if (found) {
      if (!found.names.includes(learnedName)) found.names.unshift(learnedName);
      found.names = found.names.slice(0, 12);
      found.ts = now;
    } else {
      list.unshift({ q, names: [learnedName], source: 'fiche', ts: now });
    }
  }
  const trimmed = list.slice(0, LEARNED_PARTS_MAX);
  saveLearnedParts(store, trimmed);
  return trimmed;
}

/** ค้นชั้น learned: คำค้นตรงกัน หรือคำค้นอยู่ในคำที่เคยเรียน */
export function lookupLearnedPart(store: KnowledgeStore, query: string): LearnedPart | null {
  const q = normalizePartText(query);
  if (!q) return null;
  const list = loadLearnedParts(store);
  return list.find((x) => x.q === q || q.includes(x.q) || x.q.includes(q)) || null;
}

// ---------------------------------------------------------------------------
// 4) คำตอบอิงคลังความรู้ (ให้โหมดออฟไลน์/แชทตอบแบบ "รู้จักชิ้นส่วนจริง")
// ---------------------------------------------------------------------------
const SOURCE_LABEL: Record<LearnedSource, string> = {
  fiche: 'ผังอะไหล่แท้ที่บันทึกไว้',
  user: 'ช่างสอนไว้',
  online: 'ความเข้าใจออนไลน์ที่บันทึกไว้',
};

/**
 * กรอง "ประโยคคำสั่ง/เปิดจอ" ออกจาก "ประโยคถาม/ค้นเรื่องชิ้นส่วน"
 *
 * ทำไมต้องมี: คลังความรู้ที่แย่งตอบทุกประโยคที่มีคำชิ้นส่วนปน = พังกว่าเดิม
 * (เคสจริงในเทสต์: "เปิดตารางวาล์วให้หน่อย" เป็นคำสั่งเปิดจอตารางวาล์ว ต้องไปทางเครื่องมือ/AI
 * ไม่ใช่โดนคลังความรู้คว้ามาตอบ) → คำสั่งต้องเดินทางเดิมเสมอ คำถาม/คำค้นเท่านั้นที่ใช้อิงความรู้
 */
const ACTIONISH_RE = /(เปิด|ปิด|สร้าง|เพิ่ม|ลบ|แก้ไข|ซิงค์|บันทึก|ทวน|พอแล้ว|วางสาย|ตั้ง|ตาราง|เลื่อน|กด|ไปที่|กลับ)/;
const ASKISH_RE = /(คือ|คืออะไร|หมายถึง|อะไร|ใช่ไหม|ใช่มั้ย|ไหม|มั้ย|แปล|ค้น|หา|เบิก|ราคา|เท่าไหร่|เท่าไร|ซื้อ|สั่ง|มีของ|เปลี่ยน|ใส่|ใช้|อาการ|ดัง|สึก|หย่อน|รั่ว|หล่อ|ตัน|ร้อน|สั่น|กระตุก)/;

export function isPartsQuestion(query: string): boolean {
  const raw = String(query || '').trim();
  if (!raw) return false;
  if (ACTIONISH_RE.test(raw)) return false;
  return ASKISH_RE.test(raw) || raw.length <= 24;
}

/**
 * สร้างคำตอบจากคลังความรู้ (curated ก่อน → learned) ถ้าไม่รู้จัก/ไม่ใช่คำถามชิ้นส่วนคืน null
 * เพื่อให้ชั้นอื่น (AI/ออฟไลน์เดิม/คำสั่งระบบ) ตอบต่อแบบไม่แย่งงานกัน
 */
export function groundedPartsAnswer(
  query: string,
  opts: { store?: KnowledgeStore; dialect?: 'isan' | 'central' } = {},
): string | null {
  if (!isPartsQuestion(query)) return null;
  const store = opts.store || defaultKnowledgeStore();
  const isan = opts.dialect === 'isan';

  // (ก) ขอ "ผังชิ้นส่วน" ของรถชนิดไหนชนิดหนึ่ง → ตอบผังจริงจากเครื่อง (ออฟไลน์ล้วน ไม่เรียกเน็ต)
  const chartKind = chartQueryKind(query);
  if (chartKind) return renderEngineChart(chartKind, isan ? 'isan' : 'central');

  const kind = detectEngineKind(query);
  const hit = lookupPartTerm(query);
  if (hit) {
    const t = hit.term;
    // (ข) ชิ้นนี้ "ไม่มี" ในรถชนิดที่ช่างพูดถึง → ห้ามเสนอของผิดรุ่น บอกตรง ๆ พร้อมชิ้นที่ทำหน้าที่แทน
    const absent = kind ? absentForEngine(kind, t.id) : null;
    if (kind && absent) {
      const instead = absent.insteadId ? termById(absent.insteadId) : null;
      return [
        isan
          ? `รถชนิด ${ENGINE_LABEL[kind]} บ่มีชิ้นนี้เด้อ: "${t.trade}"`
          : `รถชนิด ${ENGINE_LABEL[kind]} ไม่มีชิ้นนี้ครับ: "${t.trade}"`,
        `เหตุ: ${absent.why}`,
        instead
          ? `ชิ้นที่ทำหน้าที่เดียวกันในรถชนิดนี้: "${instead.trade}" (ระบบ: ${instead.system}) — คำค้น: ${instead.searchTerms.slice(0, 3).join(', ')}`
          : 'รถชนิดนี้ใช้ระบบอื่นแทน ต้องตรวจผังหน้างานก่อนสั่งของ',
        isan ? '(อ้างอิงผังชนิดเครื่องยนต์ในเครื่องร้าน บ่ได้เดาเด้อ)' : '(อ้างอิงผังชนิดเครื่องยนต์ในเครื่องร้าน ไม่ได้เดา)',
      ].join('\n');
    }
    const lines = [
      isan ? `น้องมีข้อมูลชิ้นส่วนจริงเด้อ: "${t.trade}" (คำช่างมักเรียก: ${t.synonyms.slice(0, 3).join(' / ')})` : `มีข้อมูลชิ้นส่วนนี้ครับ: "${t.trade}" (คำที่ช่างมักเรียก: ${t.synonyms.slice(0, 3).join(' / ')})`,
      `อยู่ระบบ: ${t.system}`,
      `หน้าที่: ${t.role}`,
      `มีในรถชนิด: ${enginesForPart(t.id).map((k) => ENGINE_LABEL[k]).join(' · ') || 'ยังไม่ได้ระบุชนิดรถ (ห้ามเดา)'}`,
    ];
    if (kind) lines.push(`รถที่ถามเป็นชนิด: ${ENGINE_LABEL[kind]} — ชิ้นนี้${enginesForPart(t.id).includes(kind) ? 'มีในรถชนิดนี้' : 'ไม่มีในรถชนิดนี้ ต้องตรวจผังก่อนสั่ง'}`);
    if (t.confuseWith) lines.push(`ระวังสับสนกับ "${t.confuseWith.trade}" — ${t.confuseWith.why}`);
    lines.push(`คำค้นอะไหล่ที่ได้ผล: ${searchTermsForPart(query).slice(0, 4).join(', ')}`);
    lines.push(isan ? '(อ้างอิงคลังศัพท์ช่างในเครื่อง บ่ได้เดาเด้อ)' : '(อ้างอิงคลังศัพท์ช่างในเครื่อง ไม่ได้เดา)');
    return lines.join('\n');
  }
  const learned = lookupLearnedPart(store, query);
  if (learned && learned.names.length) {
    return [
      isan ? `คำนี้เคยค้นไว้แล้วเด้อ หมายถึง:` : `คำนี้เคยถูกค้น/บันทึกไว้แล้ว หมายถึง:`,
      ...learned.names.slice(0, 6).map((n) => `• ${n}`),
      isan ? `(แหล่ง: ${SOURCE_LABEL[learned.source]} — บันทึกไว้ใช้ตอนออฟไลน์เด้อ)` : `(แหล่ง: ${SOURCE_LABEL[learned.source]} — บันทึกไว้ใช้ตอนออฟไลน์)`,
    ].join('\n');
  }
  return null;
}

// ---------------------------------------------------------------------------
// 5) ผังจริงออฟไลน์แยกชนิดเครื่องยนต์ (มติลูกพี่ 2026-12-02: "ทำผังจริง ออฟไลน์ อย่างละรุ่น
//    2จังหวะ 4จังหวะ ATออโตเมติก สำหรับเป็นฐานของคำศัพท์อะไหล่ ให้สื่อสารกันเข้าใจตรงกัน")
// ---------------------------------------------------------------------------
export type EngineKind = '2stroke' | '4stroke' | 'at';

export const ENGINE_KINDS: EngineKind[] = ['2stroke', '4stroke', 'at'];

export const ENGINE_LABEL: Record<EngineKind, string> = {
  '2stroke': '2 จังหวะ',
  '4stroke': '4 จังหวะ (เกียร์/โซ่ขับ)',
  at: 'AT ออโตเมติก (สกูตเตอร์ CVT)',
};

/** ชิ้นส่วนไหนมีในรถชนิดไหน — ระบุเองครบทุกคำในคลัง (เทสต์ล็อกว่าห้ามมีคำไหนหลุด และห้ามใช้ค่าเริ่มต้นเดาเอาเอง) */
export const ENGINE_BY_PART_ID: Record<string, EngineKind[]> = {
  // ฝาสูบ/ชุดวาล์ว: มีเฉพาะเครื่อง 4 จังหวะ (รวมรถ AT เพราะเครื่องก็เป็น 4 จังหวะ)
  'timing-chain': ['4stroke', 'at'],
  valve: ['4stroke', 'at'],
  camshaft: ['4stroke', 'at'],
  'head-gasket': ['2stroke', '4stroke', 'at'],
  // ส่งกำลัง: 2 จังหวะและ 4 จังหวะใช้โซ่ขับ · AT ใช้สายพาน CVT + ชามคลัตช์ + เฟืองท้าย
  'drive-chain': ['2stroke', '4stroke'],
  sprocket: ['2stroke', '4stroke'],
  clutch: ['2stroke', '4stroke'],
  'clutch-at': ['at'],
  'cvt-belt': ['at'],
  'cvt-weight': ['at'],
  'gear-oil': ['at'],
  // เฉพาะ 2 จังหวะ
  'reed-valve': ['2stroke'],
  'autolube-pump': ['2stroke'],
  // หล่อลื่น/กรอง: เครื่อง 2 จังหวะหล่อลื่นด้วยน้ำมันข้าง จึงไม่มีไส้กรองน้ำมันเครื่องแบบ 4 จังหวะ
  'engine-oil': ['2stroke', '4stroke', 'at'],
  'oil-filter': ['4stroke', 'at'],
  'air-filter': ['2stroke', '4stroke', 'at'],
  // เครื่องยนต์/จุดระเบิด/ไฟฟ้า/ช่วงล่าง: มีทุกชนิด
  piston: ['2stroke', '4stroke', 'at'],
  crankshaft: ['2stroke', '4stroke', 'at'],
  'spark-plug': ['2stroke', '4stroke', 'at'],
  'ignition-coil': ['2stroke', '4stroke', 'at'],
  stator: ['2stroke', '4stroke', 'at'],
  regulator: ['2stroke', '4stroke', 'at'],
  battery: ['2stroke', '4stroke', 'at'],
  fuse: ['2stroke', '4stroke', 'at'],
  relay: ['2stroke', '4stroke', 'at'],
  'brake-pad': ['2stroke', '4stroke', 'at'],
  'brake-disc': ['2stroke', '4stroke', 'at'],
  fork: ['2stroke', '4stroke', 'at'],
  'rear-shock': ['2stroke', '4stroke', 'at'],
  'wheel-bearing': ['2stroke', '4stroke', 'at'],
  tire: ['2stroke', '4stroke', 'at'],
};

/** ชนิดรถที่ชิ้นนี้มีอยู่ — คืนค่าว่างแปลว่า "ยังไม่ได้ระบุ" (ห้ามเดาเอาเองว่าทุกชนิด) */
export function enginesForPart(partId: string): EngineKind[] {
  return ENGINE_BY_PART_ID[partId] || [];
}

export function termById(partId: string): PartTerm | null {
  return PART_TERMS.find((t) => t.id === partId) || null;
}

export interface EngineChartSystem {
  /** ชื่อระบบในกลุ่มย่อย เช่น "ฝาสูบ / ชุดวาล์ว" */
  name: string;
  /** id ของชิ้นส่วนในระบบนี้ (อ้างจากคลังคำศัพท์ ห้ามแต่งชื่อเอง) */
  partIds: string[];
}

export interface EngineChartAbsent {
  /** ชิ้นที่คนมักเข้าใจผิดว่ามีในรถชนิดนี้ */
  partId: string;
  /** ชิ้นที่ทำหน้าที่แทนในรถชนิดนี้ (ถ้ามี) */
  insteadId?: string;
  /** เหตุผลสั้น ๆ ที่ช่างอ่านแล้วเข้าใจทันที */
  why: string;
}

export interface EngineChart {
  kind: EngineKind;
  blurb: string;
  systems: EngineChartSystem[];
  absent: EngineChartAbsent[];
}

/**
 * ผังชิ้นส่วน 3 ชนิดเครื่องยนต์ — ข้อมูล curated ใน repo (เหมือนคู่มือ EV 350W)
 * ใช้เป็น "รากของคำศัพท์" ทั้งตอบช่าง · แนบเข้าพรอมต์ออนไลน์ · และเป็นฐานของตัวแปลกลาง
 */
export const ENGINE_CHARTS: EngineChart[] = [
  {
    kind: '2stroke',
    blurb:
      'เครื่อง 2 จังหวะไม่มีวาล์วฝาสูบและไม่มีเพลาลูกเบี้ยว — คุมไอดี/ไอเสียด้วยพอร์ตและลิ้นปีกผีเสื้อ (reed valve) และหล่อลื่นด้วยน้ำมันข้าง (ออโตลูป) ผสมเชื้อเพลิง',
    systems: [
      { name: 'เครื่องยนต์ / กำลังอัด', partIds: ['piston', 'crankshaft', 'head-gasket', 'spark-plug'] },
      { name: 'ไอดี / หล่อลื่น (เฉพาะ 2 จังหวะ)', partIds: ['reed-valve', 'autolube-pump', 'air-filter', 'engine-oil'] },
      { name: 'ส่งกำลัง', partIds: ['clutch', 'drive-chain', 'sprocket'] },
      { name: 'จุดระเบิด / ไฟชาร์จ', partIds: ['ignition-coil', 'stator', 'regulator', 'battery', 'fuse', 'relay'] },
      { name: 'เบรก / ช่วงล่าง / ล้อ', partIds: ['brake-pad', 'brake-disc', 'fork', 'rear-shock', 'wheel-bearing', 'tire'] },
    ],
    absent: [
      { partId: 'valve', insteadId: 'reed-valve', why: 'เครื่อง 2 จังหวะไม่มีวาล์วฝาสูบ — ใช้ลิ้นปีกผีเสื้อคุมไอดีแทน' },
      { partId: 'camshaft', why: 'ไม่มีเพลาลูกเบี้ยว เพราะไม่มีวาล์วให้กดเปิด' },
      { partId: 'timing-chain', insteadId: 'reed-valve', why: 'ไม่มีโซ่ราวลิ้น เพราะไม่มีชุดวาล์วให้ตั้งจังหวะ' },
      { partId: 'oil-filter', insteadId: 'autolube-pump', why: 'ส่วนใหญ่ไม่มีไส้กรองน้ำมันเครื่อง — หล่อลื่นด้วยน้ำมันข้างผสมเชื้อเพลิง' },
      { partId: 'cvt-belt', insteadId: 'drive-chain', why: 'รถ 2 จังหวะเกียร์ธรรมดาใช้โซ่ขับ ไม่ใช้สายพาน CVT' },
    ],
  },
  {
    kind: '4stroke',
    blurb:
      'เครื่อง 4 จังหวะมีวาล์ว + เพลาลูกเบี้ยว + โซ่ราวลิ้นอยู่ในฝาสูบ ส่งกำลังผ่านชุดคลัตช์และเกียร์ แล้วออกสู่ล้อหลังด้วยโซ่ขับ/สเตอร์',
    systems: [
      { name: 'ฝาสูบ / ชุดวาล์ว', partIds: ['timing-chain', 'camshaft', 'valve', 'head-gasket'] },
      { name: 'เครื่องยนต์ / กำลังอัด', partIds: ['piston', 'crankshaft', 'spark-plug'] },
      { name: 'หล่อลื่น / กรอง', partIds: ['engine-oil', 'oil-filter', 'air-filter'] },
      { name: 'ส่งกำลัง', partIds: ['clutch', 'drive-chain', 'sprocket'] },
      { name: 'จุดระเบิด / ไฟชาร์จ', partIds: ['ignition-coil', 'stator', 'regulator', 'battery', 'fuse', 'relay'] },
      { name: 'เบรก / ช่วงล่าง / ล้อ', partIds: ['brake-pad', 'brake-disc', 'fork', 'rear-shock', 'wheel-bearing', 'tire'] },
    ],
    absent: [
      { partId: 'cvt-belt', insteadId: 'drive-chain', why: 'รถเกียร์ธรรมดาไม่มีสายพาน CVT — ส่งกำลังด้วยโซ่ขับ' },
      { partId: 'cvt-weight', insteadId: 'sprocket', why: 'ไม่มีเม็ดตุ้ม เพราะไม่มีพูลเลย์ CVT' },
      { partId: 'gear-oil', insteadId: 'engine-oil', why: 'ไม่มีช่องน้ำมันเฟืองท้ายแบบรถ AT — น้ำมันเกียร์รวมอยู่กับน้ำมันเครื่อง' },
      { partId: 'reed-valve', insteadId: 'valve', why: 'เครื่อง 4 จังหวะใช้วาล์วฝาสูบ ไม่ใช้ลิ้นปีกผีเสื้อ' },
      { partId: 'autolube-pump', insteadId: 'oil-filter', why: 'ไม่มีปั๊มน้ำมันข้าง — หล่อลื่นด้วยปั๊มน้ำมันเครื่องและไส้กรอง' },
    ],
  },
  {
    kind: 'at',
    blurb:
      'รถ AT (สกูตเตอร์) เป็นเครื่อง 4 จังหวะที่มีวาล์ว/โซ่ราวลิ้น แต่ส่งกำลังด้วยสายพาน CVT + เม็ดตุ้ม + ชามคลัตช์แรงเหวี่ยง และมีน้ำมันเฟืองท้ายแยกต่างหาก — ไม่มีโซ่ขับ/สเตอร์',
    systems: [
      { name: 'ฝาสูบ / ชุดวาล์ว', partIds: ['timing-chain', 'camshaft', 'valve', 'head-gasket'] },
      { name: 'เครื่องยนต์ / กำลังอัด', partIds: ['piston', 'crankshaft', 'spark-plug'] },
      { name: 'CVT / ส่งกำลัง (เฉพาะ AT)', partIds: ['cvt-belt', 'cvt-weight', 'clutch-at', 'gear-oil'] },
      { name: 'หล่อลื่น / กรอง', partIds: ['engine-oil', 'oil-filter', 'air-filter'] },
      { name: 'จุดระเบิด / ไฟชาร์จ', partIds: ['ignition-coil', 'stator', 'regulator', 'battery', 'fuse', 'relay'] },
      { name: 'เบรก / ช่วงล่าง / ล้อ', partIds: ['brake-pad', 'brake-disc', 'fork', 'rear-shock', 'wheel-bearing', 'tire'] },
    ],
    absent: [
      { partId: 'drive-chain', insteadId: 'cvt-belt', why: 'รถ AT ไม่มีโซ่ขับ — สายพาน CVT ส่งกำลังในเครื่อง แล้วเฟืองท้ายส่งลงล้อ' },
      { partId: 'sprocket', insteadId: 'gear-oil', why: 'ไม่มีสเตอร์หน้า/หลัง เพราะไม่มีโซ่ขับ' },
      { partId: 'clutch', insteadId: 'clutch-at', why: 'ไม่ใช้คลัตช์มือ/แผ่นคลัตช์แบบเกียร์ — ใช้ชามคลัตช์แรงเหวี่ยง' },
      { partId: 'reed-valve', insteadId: 'valve', why: 'เครื่อง AT เป็น 4 จังหวะ ใช้วาล์วฝาสูบ' },
      { partId: 'autolube-pump', insteadId: 'oil-filter', why: 'ไม่มีปั๊มน้ำมันข้าง — หล่อลื่นด้วยน้ำมันเครื่องและไส้กรอง' },
    ],
  },
];

export function engineChart(kind: EngineKind): EngineChart | null {
  return ENGINE_CHARTS.find((c) => c.kind === kind) || null;
}

/** อ่านชนิดรถจากประโยคช่าง — จับเฉพาะคำที่ชัดจริง เจอไม่ชัดคืน null (ห้ามเดาแล้วฟันธงผิดรุ่น) */
const ENGINE_HINTS: Array<[EngineKind, RegExp]> = [
  ['2stroke', /(2\s*จังหวะ|สองจังหวะ|2t|2j|rxz|rx-z|rgv|rg\s?150|nsr|kr150|ลิ้นซัง|ออโตลูป|น้ำมันข้าง)/i],
  ['at', /(ออโต้|อัตโนมัติ|cvt|สกู๊ต|สกูตเตอร์|ชามคลัตช์|สายพาน|คลิก|click|pcx|nmx|aerox|fino|scoopy|zoomer|forza|jorno|จอร์โน่|เฟืองท้าย|\bat\b)/i],
  ['4stroke', /(4\s*จังหวะ|สี่จังหวะ|เกียร์ธรรมดา|คลัตช์มือ|โซ่ขับ|สเตอร์|ราวลิ้น|โซ่แคม|เวฟ|wave|dream|ซุปเปอร์คัพ|super\s?cub|cbr|sonic|cs1|msx|gixxer|pulse|spark)/i],
];

export function detectEngineKind(text: string): EngineKind | null {
  const raw = String(text || '').trim();
  if (!raw) return null;
  for (const [kind, re] of ENGINE_HINTS) if (re.test(raw)) return kind;
  return null;
}

/** คำถามประเภท "ขอผังชิ้นส่วนรถชนิด ..." → คืนชนิดรถ (ต้องมีคำว่าผัง/เช็กลิสต์/รายการชิ้นส่วน + คำชนิดรถ) */
export function chartQueryKind(query: string): EngineKind | null {
  const raw = String(query || '').trim();
  if (!/(ผัง|เช็กลิสต์|เช็ค\s?list|รายการชิ้นส่วน|ชิ้นส่วนมีอะไร|ระบบไหนบ้าง)/i.test(raw)) return null;
  return detectEngineKind(raw);
}

/** ชิ้นที่ "ไม่มี" ในรถชนิดนี้ (ความรู้เชิงห้าม — กันเสนอของผิดรุ่นซ้ำรอยเคสโซ่ราวลิ้น) */
export function absentForEngine(kind: EngineKind, partId: string): EngineChartAbsent | null {
  const chart = engineChart(kind);
  return chart ? chart.absent.find((a) => a.partId === partId) || null : null;
}

/** เรนเดอร์ผังเป็นข้อความ (ออฟไลน์ล้วน) — ใช้ทั้งตอบในแชทและให้ช่างอ่าน/ปริ๊นต์แปะร้าน */
export function renderEngineChart(kind: EngineKind, dialect: 'isan' | 'central' = 'central'): string {
  const chart = engineChart(kind);
  if (!chart) return '';
  const isan = dialect === 'isan';
  const lines: string[] = [
    isan ? `ผังชิ้นส่วนรถชนิด ${ENGINE_LABEL[kind]} (ของร้าน อยู่ในเครื่อง บ่ต้องต่อเน็ตเด้อ)` : `ผังชิ้นส่วนรถชนิด ${ENGINE_LABEL[kind]} (ฐานคำศัพท์ของร้าน เก็บในเครื่อง ใช้ได้ตอนออฟไลน์)`,
    chart.blurb,
  ];
  for (const sys of chart.systems) {
    const names = sys.partIds.map((id) => termById(id)?.trade).filter(Boolean);
    if (names.length) lines.push(`▸ ${sys.name}: ${names.join(' · ')}`);
  }
  lines.push(isan ? '✗ ชิ้นที่รถชนิดนี้บ่มี (ห้ามเบิกผิด):' : '✗ ชิ้นที่รถชนิดนี้ไม่มี (ห้ามเบิกผิด):');
  for (const ab of chart.absent) {
    const t = termById(ab.partId);
    const instead = ab.insteadId ? termById(ab.insteadId) : null;
    if (!t) continue;
    lines.push(`  - ${t.trade}${instead ? ` → ใช้ "${instead.trade}" แทน` : ''} (${ab.why})`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 6) โหมดออนไลน์ "เรียนจากออฟไลน์": แนบข้อเท็จจริงของร้านเข้าพรอมต์ + ด่านตรวจผลจากตลาด
// ---------------------------------------------------------------------------
/**
 * ข้อเท็จจริงชิ้นส่วนจากคลังร้าน สำหรับแนบเข้าพรอมต์ของชั้นออนไลน์ (Gemini / Workers AI / ชั้นไม่ใช้คีย์)
 *
 * หลักที่ลูกพี่วางไว้: ข้อมูลออนไลน์มาจากหลายที่ ทำให้สับสน → ต้องมี "แหล่งความจริง" ของร้านเป็นราก
 * และห้ามแปะพรอมต์ให้บวม: ถ้าประโยคนี้ไม่มีคำชิ้นส่วนที่คลังรู้จัก → คืนค่าว่าง (พรอมต์เหมือนเดิมทุกตัวอักษร)
 */
export function partsFactsForPrompt(query: string, store?: KnowledgeStore): string {
  // ผ่านด่านเดียวกับคำตอบออฟไลน์: ประโยคคำสั่ง/เปิดจอ ("เปิดตารางวาล์วให้หน่อย") ต้องได้พรอมต์เดิมทุกตัวอักษร
  // — แนบข้อเท็จจริงเฉพาะคำถาม/คำค้นเรื่องชิ้นส่วนจริง ๆ (กันพรอมต์บวมและกันโทเค่นเปลืองโดยไม่จำเป็น)
  if (!isPartsQuestion(query)) return '';
  const hit = lookupPartTerm(query);
  const kind = detectEngineKind(query);
  const learned = lookupLearnedPart(store || defaultKnowledgeStore(), query);
  if (!hit && !kind && !learned) return '';

  const lines: string[] = [];
  if (hit) {
    const t = hit.term;
    const eng = enginesForPart(t.id);
    lines.push(`- คำที่ช่างใช้หมายถึง: "${t.trade}" (${t.official}) อยู่ระบบ: ${t.system}`);
    lines.push(`- หน้าที่จริง: ${t.role}`);
    if (eng.length) lines.push(`- มีในรถชนิด: ${eng.map((k) => ENGINE_LABEL[k]).join(' / ')}`);
    if (t.confuseWith) lines.push(`- ห้ามสับสนหรือแนะนำแทนด้วย "${t.confuseWith.trade}" เพราะ${t.confuseWith.why}`);
    const st = searchTermsForPart(query).slice(0, 4);
    if (st.length) lines.push(`- คำค้นอะไหล่ที่ร้านใช้: ${st.join(', ')}`);
  }
  if (learned && learned.names.length) {
    lines.push(`- คำนี้ร้านบันทึกไว้ว่าหมายถึง (แหล่ง: ${SOURCE_LABEL[learned.source]}): ${learned.names.slice(0, 4).join(' / ')}`);
  }
  if (kind) {
    lines.push(`- รถที่ช่างพูดถึงเป็นชนิด: ${ENGINE_LABEL[kind]} → ชิ้นที่ "ไม่มี" ในรถชนิดนี้ห้ามแนะนำเด็ดขาด`);
    if (hit) {
      const ab = absentForEngine(kind, hit.term.id);
      if (ab) {
        const instead = ab.insteadId ? termById(ab.insteadId) : null;
        lines.push(`- ระวัง: ชิ้นที่ถามไม่มีในรถชนิดนี้ (${ab.why})${instead ? ` → ชิ้นที่ทำหน้าที่แทนคือ "${instead.trade}"` : ''}`);
      }
    }
  }
  if (!lines.length) return '';
  return [
    '[ข้อเท็จจริงชิ้นส่วนจากคลังร้าน — ข้อมูลจากออนไลน์/ตลาดที่ขัดกับชุดนี้ ต้องยึดคลังร้านและบอกช่างตรง ๆ ว่าพบข้อมูลขัดกัน]',
    ...lines,
  ].join('\n').slice(0, 900);
}

export interface OfferVetResult {
  /** ok = ตรงชิ้นที่ถาม · drop = ผิดชิ้นชัดทั้งกลุ่ม (ห้ามโชว์) · flag = ไม่แน่ใจ/ปนกัน (โชว์ได้แต่ต้องติดป้าย) */
  verdict: 'ok' | 'drop' | 'flag';
  reason: string;
  wrongNames: string[];
  unsureNames: string[];
}

function keywordSet(term: PartTerm): string[] {
  const raw = [term.trade, ...term.synonyms, ...term.searchTerms];
  const out = new Set<string>();
  for (const w of raw) {
    const c = normalizePartText(w);
    if (c.length >= 4) out.add(c);
  }
  return [...out];
}

/** คำในเส้น "ระวังสับสน" เช่น 'โซ่ขับ / โซ่สเตอร์' → แตกเป็นคำค้นที่จับได้จริง */
function confuseKeywords(confuseTrade?: string): string[] {
  if (!confuseTrade) return [];
  const out = new Set<string>();
  const pieces = String(confuseTrade).split('/').map((x) => x.replace(/\([^)]*\)/g, ' ').trim());
  for (const piece of pieces) {
    const c = normalizePartText(piece);
    if (c.length >= 4) out.add(c);
    const t = lookupPartTerm(piece)?.term;
    if (t) for (const k of keywordSet(t)) out.add(k);
  }
  return [...out];
}

/**
 * ด่านตรวจผลจากตลาด/AI ก่อนโชว์ให้ช่างกด (กันเสนอของผิดชิ้นแบบเคสโซ่ราวลิ้น → โซ่สเตอร์)
 * - ไม่รู้จักคำที่ถาม = "ไม่ตัดสิน" (คืน ok) เพราะยอมให้ตลาดตอบ ดีกว่าเดาแล้วตัดของถูกทิ้ง
 * - ทุกใบในกลุ่มเป็นชิ้นที่คลังระบุชัดว่าคนละชิ้น → drop พร้อมเหตุผล (ไม่โชว์เงียบ ๆ)
 * - ผิดชิ้นบางใบ หรือไม่มีใบไหนตรงคำที่ถามเลย → flag (โชว์ได้ แต่ UI ต้องติดป้ายเตือน)
 */
export function vetOfferGroup(input: { asked: string; names: string[] }): OfferVetResult {
  const names = (input.names || []).map((n) => String(n || '').trim()).filter(Boolean);
  const askedHit = lookupPartTerm(input.asked);
  if (!askedHit || !names.length) return { verdict: 'ok', reason: '', wrongNames: [], unsureNames: [] };

  const askedKeys = keywordSet(askedHit.term);
  const wrongKeys = confuseKeywords(askedHit.term.confuseWith?.trade);
  const wrongNames: string[] = [];
  const unsureNames: string[] = [];
  for (const name of names) {
    const n = normalizePartText(name);
    if (askedKeys.some((k) => n.includes(k))) continue; // ตรงชิ้นที่ถาม
    if (wrongKeys.some((k) => n.includes(k))) wrongNames.push(name);
    else unsureNames.push(name);
  }
  const t = askedHit.term;
  if (wrongNames.length && wrongNames.length === names.length) {
    return {
      verdict: 'drop',
      reason: `ถามหา "${t.trade}" แต่ผลที่ได้เป็น "${t.confuseWith?.trade || 'ชิ้นอื่น'}" ทั้งหมด — คนละชิ้นกัน จึงไม่ให้โชว์เป็นตัวเลือก (กันสั่งของผิด)`,
      wrongNames,
      unsureNames,
    };
  }
  if (wrongNames.length) {
    return {
      verdict: 'flag',
      reason: `มีบางรายการเป็น "${t.confuseWith?.trade || 'ชิ้นอื่น'}" ซึ่งคนละชิ้นกับ "${t.trade}" ที่ถาม — ต้องตรวจก่อนสั่ง`,
      wrongNames,
      unsureNames,
    };
  }
  if (unsureNames.length === names.length) {
    return {
      verdict: 'flag',
      reason: `ผลค้นไม่มีรายการไหนระบุชัดว่าเป็น "${t.trade}" — โชว์ไว้ให้ช่างตรวจก่อนสั่ง (คลังร้านไม่เดาแทน)`,
      wrongNames,
      unsureNames,
    };
  }
  return { verdict: 'ok', reason: '', wrongNames, unsureNames };
}

// ---------------------------------------------------------------------------
// 7) ตัวแปลกลาง (terminology hub) — ฐานคำศัพท์นี้ต้องเสร็จก่อนไปต่อเรื่องการแปล Amazon
// ---------------------------------------------------------------------------
export interface TerminologyPair {
  partId: string;
  /** คำที่เจอได้จริง (คำปากตลาด/คำย่อ/อังกฤษ) */
  source: string;
  /** คำมาตรฐานของร้าน (ใช้พูด/เขียน/แปลต่อ) */
  canonical: string;
  /** คำอังกฤษสำหรับส่งต่อ AWS Translate / ค้นตลาดต่างประเทศ */
  english: string;
  engines: EngineKind[];
}

/** คำมาตรฐานของร้าน = ชื่อการค้าแบบไม่มีวงเล็บ (พูด/เขียน/ส่งต่อตัวแปลได้โดยไม่ติดเครื่องหมาย) */
export function canonicalWord(term: PartTerm): string {
  return term.trade.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

function englishOf(term: PartTerm): string {
  const inParen = term.official.match(/\(([^)]*[A-Za-z][^)]*)\)/)?.[1] || '';
  const clean = inParen.trim();
  if (clean) return clean;
  return term.searchTerms.find((x) => /[a-z]/i.test(x)) || '';
}

/** คู่คำทั้งหมดของร้าน: คำตลาด/คำถิ่น → คำมาตรฐานร้าน → อังกฤษ (ใช้เลี้ยงตัวแปลกลางและ AWS Custom Terminology) */
export function terminologyPairs(): TerminologyPair[] {
  const out: TerminologyPair[] = [];
  const seen = new Set<string>();
  for (const t of PART_TERMS) {
    const en = englishOf(t);
    const engines = enginesForPart(t.id);
    for (const raw of [t.trade, ...t.synonyms]) {
      const source = String(raw || '').trim();
      if (!source) continue;
      const key = `${source.toLowerCase()}→${t.trade}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ partId: t.id, source, canonical: canonicalWord(t), english: en, engines });
    }
  }
  return out;
}

/**
 * แปลงข้อความที่ช่างพูด/พิมพ์ ให้ใช้คำมาตรฐานร้าน (ตัวแปลกลางชั้นที่ 1: คำถิ่น/คำตลาด → คำมาตรฐาน)
 * ใช้ก่อนส่งเข้า AI/ระบบแปล เพื่อให้ทุกชั้นพูดเรื่องชิ้นเดียวกัน — ยาวสุดแปลก่อนกันคำสั้นทับคำยาว
 */
export function toCanonicalPartText(text: string): { text: string; replaced: Array<{ from: string; to: string }> } {
  const { re, map } = canonicalMatcher();
  const replaced: Array<{ from: string; to: string }> = [];
  // แทน "รอบเดียว" ทั้งประโยค — กันแทนซ้อนกันเองจนคำพัง (เช่น โซ่แคม → โซ่ราวลิ้น → โซ่ราวลิ้นลิ้น)
  const out = String(text || '').replace(re, (m) => {
    const to = map.get(m.toLowerCase());
    if (!to || to === m) return m;
    replaced.push({ from: m, to });
    return to;
  });
  return { text: out, replaced };
}

/** ตัวจับคู่คำตลาด/คำถิ่น → คำมาตรฐานร้าน (สร้างครั้งเดียว จำไว้ในโมดูล เพราะคลังศัพท์ไม่เปลี่ยนตอนรัน) */
let canonicalMatcherCache: { re: RegExp; map: Map<string, string> } | null = null;
function canonicalMatcher(): { re: RegExp; map: Map<string, string> } {
  if (canonicalMatcherCache) return canonicalMatcherCache;
  const map = new Map<string, string>();
  const sources: string[] = [];
  for (const pair of terminologyPairs()) {
    const src = pair.source.trim();
    const to = pair.canonical;
    if (!src || !to || src.toLowerCase() === to.toLowerCase()) continue;
    const key = src.toLowerCase();
    if (map.has(key)) continue;
    map.set(key, to);
    sources.push(src);
  }
  // เรียงคำยาวสุดก่อน → คำสั้นไม่ไปกินส่วนหนึ่งของคำยาว (เช่น "โซ่ราว" ก่อน "โซ่")
  sources.sort((a, b) => b.length - a.length);
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  canonicalMatcherCache = { re: new RegExp(sources.map(esc).join('|'), 'gi'), map };
  return canonicalMatcherCache;
}

/**
 * ส่งออกเป็นไฟล์ Custom Terminology ของ AWS Translate (CSV: th,en)
 * — จากข้อมูลผู้ให้บริการ: Custom Terminology ใช้ฟรี สูงสุด 10,000 คำต่อไฟล์
 * หมายเหตุที่ต้องบอกตรง ๆ: การแปล "คำถิ่น → ไทยกลาง" AWS ช่วยไม่ได้ (ภาษาเดียวกัน) → ตัวแปลกลางในเครื่องทำเอง
 */
export function toCustomTerminologyCsv(): string {
  const rows = new Map<string, string>();
  for (const p of terminologyPairs()) {
    if (!p.english) continue;
    const key = p.source.trim().toLowerCase();
    if (rows.has(key)) continue;
    rows.set(key, `${p.source.trim()},${p.english}`);
  }
  return ['th,en', ...rows.values()].join('\n');
}

// ---------------------------------------------------------------------------
// 8) บันทึก "ข้อขัดแย้ง" ระหว่างคลังร้านกับข้อมูลออนไลน์ (ในเครื่องก่อน แล้วค่อยซิงค์ตามรอบ)
// ---------------------------------------------------------------------------
export const PART_CONFLICTS_KEY = 'motorboy:part_conflicts_v1';
export const PART_CONFLICTS_MAX = 40;

export interface PartConflict {
  id: string;
  /** คำที่ช่างถาม */
  asked: string;
  /** ชิ้นที่คลังร้านรู้ */
  shopTerm: string;
  /** ชื่อรายการที่ออนไลน์/ตลาดส่งมา */
  got: string[];
  verdict: 'drop' | 'flag';
  reason: string;
  ts: number;
  /** ช่างตัดสินแล้วหรือยัง: shop = ยึดของร้าน · online = รับข้อมูลออนไลน์มาเป็นความรู้ของร้าน */
  resolved?: 'shop' | 'online';
}

export function listPartConflicts(store: KnowledgeStore = defaultKnowledgeStore(PART_CONFLICTS_KEY)): PartConflict[] {
  try {
    const raw = store.get();
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((x: any) => x && typeof x.asked === 'string').slice(0, PART_CONFLICTS_MAX);
  } catch {
    return [];
  }
}

/** บันทึกข้อขัดแย้ง (dedupe ด้วยคำถาม+ผลที่ได้ กันรายการเดิมท่วมคลัง) */
export function recordPartConflict(
  input: Omit<PartConflict, 'id' | 'ts'> & { ts?: number },
  store: KnowledgeStore = defaultKnowledgeStore(PART_CONFLICTS_KEY),
): PartConflict[] {
  const list = listPartConflicts(store);
  const keyOf = (c: { asked: string; got: string[] }) => `${normalizePartText(c.asked)}|${c.got.map((g) => normalizePartText(g)).sort().join(',')}`;
  const key = keyOf(input);
  if (list.some((c) => keyOf(c) === key)) return list;
  const rec: PartConflict = {
    ...input,
    id: `pc-${(input.ts ?? Date.now()).toString(36)}-${list.length}`,
    ts: input.ts ?? Date.now(),
  };
  const next = [rec, ...list].slice(0, PART_CONFLICTS_MAX);
  try {
    store.set(JSON.stringify(next));
  } catch {
    /* เครื่องปิด storage ก็แค่ไม่จำ — ห้ามพังทั้งแชท */
  }
  return next;
}

/**
 * ช่างตัดสินข้อขัดแย้ง:
 *  - 'shop' = ยึดคลังร้าน (ออนไลน์ผิด) → ปิดเรื่อง
 *  - 'online' = รับข้อมูลออนไลน์เป็นความรู้ของร้าน → บันทึกเป็นแหล่ง 'user' ที่ออนไลน์รอบหลังทับไม่ได้
 */
export function resolvePartConflict(
  id: string,
  decision: 'shop' | 'online',
  store: KnowledgeStore = defaultKnowledgeStore(PART_CONFLICTS_KEY),
  learnedStore: KnowledgeStore = defaultKnowledgeStore(),
): PartConflict[] {
  const list = listPartConflicts(store);
  const target = list.find((c) => c.id === id);
  if (!target) return list;
  target.resolved = decision;
  if (decision === 'online' && target.got.length) {
    rememberPartNames(learnedStore, target.asked, target.got, 'user', target.ts);
  }
  try {
    store.set(JSON.stringify(list));
  } catch {
    /* เก็บไม่ได้ก็ไม่ต้องพัง — บอกตรง ๆ ผ่านค่าคืนที่ไม่เปลี่ยน */
  }
  return list;
}
