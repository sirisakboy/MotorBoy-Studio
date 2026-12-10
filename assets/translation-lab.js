/* MotorBoy Studio — browser-local bilingual & two-way clarity translation lab.
 * Trains a compact cross-lingual retrieval & clarity matcher in the browser
 * for Thai ↔ English ↔ Isan/Shop Slang with plain-language explanations for
 * both customers and technicians. No data is sent to any external server.
 */
(() => {
  "use strict";

  const DATASET_KEY = "motorboy.studio.translationLab.dataset.v1";
  const MODEL_KEY = "motorboy.studio.translationLab.model.v1";
  const HISTORY_KEY = "motorboy.studio.translationLab.history.v1";
  const MODEL_TYPE = "motorboy-translation-clarity-v1";
  const MAX_EXAMPLES = 500;
  const MAX_FIELD = 320;
  const $ = (selector) => document.querySelector(selector);

  const VALID_CATEGORIES = new Set(["parts", "diagnostic", "service", "general"]);

  const DEFAULT_EXAMPLES = [
    {
      category: "parts",
      th: "ผ้าเบรกหน้า / ผ้าเบรกหลัง",
      en: "Front / Rear Brake Pad",
      slang: "ผ้าเบรกเบิ่ด, เบรกไม่อยู่, เบรกบ่อยู่, ผ้าเบรกหมด",
      customerExplain: "ผ้าเบรกบางหรือหมดแล้ว ต้องเปลี่ยนใหม่เพื่อให้รถเบรกหยุดสนิท ปลอดภัย และไม่ทำให้จานเบรกเป็นรอย",
      techExplain: "ตรวจความหนาผ้าเบรกและหน้าสัมผัสจานเบรกก่อน ระบุงาน นอก-ชิ้น หรือ นอก-ชุด (หน้า+หลัง) ตามสภาพจริง",
      neverConfuse: "อย่าเพิ่งสรุปว่าจานเบรกพังหรือปั้มเบรกเสีย จนกว่าจะวัดและตรวจรอยจานจริง"
    },
    {
      category: "parts",
      th: "เม็ดตุ้มแรงเหวี่ยง (รถออโต้ CVT)",
      en: "CVT Roller Weight",
      slang: "เม็ดเบิ่ด, เม็ดสึก, รถอืด ออกตัวช้า, ไล่เม็ด",
      customerExplain: "เม็ดตุ้มในชุดสายพานออโต้สึกเป็นเหลี่ยม ทำให้ออกตัวช้า เร่งไม่ขึ้น — เปลี่ยนเม็ดพร้อมเช็กสายพานจะกลับมาพุ่งเหมือนเดิม",
      techExplain: "เปิดฝาแคร้งตรวจเม็ดตุ้ม ชามหน้า และสายพาน V-Belt (รถ 4T-ออโต้ เท่านั้น) แนะนำชุด CVT หากสายพานแตกลายงา",
      neverConfuse: "ห้ามแปลคำว่า 'เม็ด/เม็ดเบิ่ด' เป็นเม็ดลูกปืนล้อหรือลูกปืนคอ — ในงานออโต้คือ Roller Weight"
    },
    {
      category: "diagnostic",
      th: "ลูกสูบและแหวนลูกสูบหลวม",
      en: "Worn Piston & Piston Ring Kit",
      slang: "ลูกสูบหลวม, ควันขาว, กินน้ำมันเครื่อง, เครื่องหลวม",
      customerExplain: "ลูกสูบและแหวนเริ่มหลวม ทำให้น้ำมันเครื่องเล็ดลอดไปเผาไหม้จนมีควันขาวและน้ำมันเครื่องหาย ควรคว้านเสื้อสูบหรือเปลี่ยนชุดลูกสูบ+แหวน",
      techExplain: "วัดกำลังอัด ตรวจกระบอกสูบ ซีลก้านวาล์ว และเตรียมชุดลูกสูบ+แหวน+สลัก+กิ๊บ (ใน-ชุด) พร้อมปะเก็น",
      neverConfuse: "อย่าเปลี่ยนแค่ลูกสูบอย่างเดียวโดยไม่ตรวจแหวนลูกสูบและร่องกระบอกสูบ"
    },
    {
      category: "diagnostic",
      th: "โซ่ราวลิ้นหย่อน (เฉพาะรถ 4 จังหวะ)",
      en: "Timing Chain Slack (4-Stroke Only)",
      slang: "โซ่ราวลิ้นดัง, ราวลิ้นหย่อน, เสียงแกรกๆ บนหัวเครื่อง",
      customerExplain: "โซ่ขับวาล์วในเครื่องยนต์หย่อน ทำให้มีเสียงดังที่ฝาสูบ ต้องตั้งหรือเปลี่ยนโซ่ราวลิ้นพร้อมตัวดันโซ่เพื่อป้องกันวาล์วชน",
      techExplain: "ตรวจตัวดันโซ่ราวลิ้น สะพานโซ่ และความยืดของโซ่ในเครื่อง 4T / ออโต้ แล้วเช็กมาร์ค TDC ใหม่",
      neverConfuse: "รถ 2 จังหวะ (2T) ไม่มีโซ่ราวลิ้นและไม่มีวาล์ว — ห้ามเสนออะไหล่ชุดนี้ให้รถ 2T"
    },
    {
      category: "diagnostic",
      th: "ระยะห่างวาล์วยัน (เฉพาะรถ 4 จังหวะ)",
      en: "Tight Valve Clearance (4-Stroke Only)",
      slang: "วาล์วยัน, สตาร์ทยาก เดินเบาดับ, เครื่องร้อนแล้วดับ",
      customerExplain: "ระยะวาล์วชิดเกินไปทำให้เครื่องสตาร์ทยากและดับเวลาเดินเบา แก้ได้ด้วยการตั้งวาล์วใหม่ตามค่ามาตรฐานของรุ่นรถ",
      techExplain: "รอเครื่องเย็น หมุนหามาร์ค TDC แล้ววัดด้วยฟิลเลอร์เกจตั้งวาล์วไอดี/ไอเสีย (รถ 4T เท่านั้น)",
      neverConfuse: "รถ 2 จังหวะ (2T) และรถไฟฟ้า (EV) ไม่มีวาล์ว — ห้ามเสนอตั้งวาล์วให้ 2T หรือ EV"
    },
    {
      category: "diagnostic",
      th: "รถไฟฟ้า: ไฟหน้าปัดติดแต่บิดไม่ไป",
      en: "EV Power On / No Throttle Response",
      slang: "ไฟติดแต่บิดไม่ไป, ไฟติดแต่ไม่วิ่ง, บิดบ่ไป",
      customerExplain: "ไฟแบตเข้าปกติแต่ระบบตัดการทำงานชั่วคราว มักเกิดจากสวิตช์มือเบรกค้างหรือมือเร่งเสื่อม ไม่ใช่กล่องพังเสมอไป",
      techExplain: "ไล่จากถูกไปแพง: (1) ถอดปลั๊กสวิตช์ตัดไฟเบรกทดสอบ (2) วัดไฟเลี้ยงมือเร่ง 4.5-5.5V และสัญญาณ 0.8→4.2V (3) เช็กฮอลล์ 5V ก่อนกล่องคอนโทรลเลอร์",
      neverConfuse: "รถไฟฟ้าไม่มีหัวเทียน คาร์บู หรือสายพาน CVT — ห้ามใช้ขั้นตอนซ่อมเครื่องยนต์สันดาป"
    },
    {
      category: "diagnostic",
      th: "รถไฟฟ้า: ชาร์จไฟไม่เข้าแบตเตอรี่",
      en: "EV Battery Not Charging",
      slang: "ชาร์จไม่เข้า, ชาร์จบ่เข้า, ไฟชาร์จไม่ขึ้นเขียวแดง",
      customerExplain: "ไฟชาร์จไม่เข้าแบต ต้องตรวจปลั๊กชาร์จ ที่ชาร์จ และบอร์ดป้องกันแบต (BMS) เพื่อความปลอดภัยก่อนเปลี่ยนแบตทั้งก้อน",
      techExplain: "วัดแรงดันที่ชาร์จและแรงดันแบตขณะไร้โหลด/มีโหลด (ลิเธียม 13S เต็ม 54.6V / ตะกั่ว 48V เต็ม 52-55V) และตรวจฟิวส์/ขั้วชาร์จ",
      neverConfuse: "ห้ามใช้ที่ชาร์จลิเธียมกับแบตตะกั่วข้ามชนิดกัน และห้ามชาร์จหากแบตบวม ร้อน หรือมีกลิ่น"
    },
    {
      category: "parts",
      th: "ชุดไฟเลี้ยว LED + รีเลย์ไฟเลี้ยว",
      en: "LED Turn Signal Kit & Electronic Flasher Relay",
      slang: "เปลี่ยนไฟเลี้ยว LED, ไฟเลี้ยวกระพริบเร็วเป็นเจ้าเข้า, แปลง LED",
      customerExplain: "เปลี่ยนจากหลอดไส้เป็นหลอด LED ต้องเปลี่ยนรีเลย์ไฟเลี้ยวคู่กันด้วย เพื่อให้ไฟกระพริบจังหวะปกติ ไม่รัวเร็ว",
      techExplain: "จับคู่หลอดไฟเลี้ยว LED กับรีเลย์ไฟเลี้ยวแบบอิเล็กทรอนิกส์ (กฎทองข้อ 4) ทั้งงานชิ้นและงานชุด 4 ดวง",
      neverConfuse: "อย่าใส่แต่หลอด LED โดยใช้รีเลย์เดิม เพราะความต้านทานต่ำจะทำให้ไฟกระพริบรัวหรือค้าง"
    },
    {
      category: "parts",
      th: "ชุดโซ่และสเตอร์ขับเคลื่อน",
      en: "Drive Chain & Sprocket Kit",
      slang: "โซ่หย่อน, โซ่ดัง, สเตอร์แหลม, เปลี่ยนโซ่สเตอร์",
      customerExplain: "โซ่และสเตอร์สึกคู่กัน หากฟันสเตอร์แหลมแล้วควรเปลี่ยนยกชุดเพื่อให้ขับเงียบและไม่ทำให้โซ่ใหม่ยืดเร็ว",
      techExplain: "เช็กฟันสเตอร์หน้า-หลังและข้อตายของโซ่ (ใช้กับรถเกียร์ ไม่ใช่รถออโต้ CVT) ตั้งระยะหย่อนตามสเปกรุ่น",
      neverConfuse: "อย่าเปลี่ยนแค่โซ่อย่างเดียวถ้าฟันสเตอร์หน้า/หลังสึกแหลมแล้ว และรถออโต้สายพานไม่มีโซ่ขับ"
    },
    {
      category: "service",
      th: "ประเมินราคาซ่อมเบื้องต้น (แยกค่าอะไหล่และค่าแรง)",
      en: "Preliminary Repair Estimate (Parts & Labor Separated)",
      slang: "ประเมินราคา, ตีราคาซ่อม, จักบาท, ค่าซ่อมประมาณเท่าไหร่",
      customerExplain: "แจ้งช่วงราคาประมาณการโดยแยกค่าอะไหล่และค่าแรงชัดเจน และจะยืนยันราคาจริงอีกครั้งหลังช่างถอดตรวจหน้างาน",
      techExplain: "สรุป 4 ส่วน: อาการที่พบ / สาเหตุ+ความเร่งด่วน / รายการอะไหล่แยกค่าแรง / ช่วงราคาต่ำ–สูง และส่งเป็น action รอช่างยืนยัน",
      neverConfuse: "ห้ามฟันธงราคาตายตัวก่อนถอดตรวจจริง และห้ามรวมราคาทุนเป็นราคาขายให้ลูกค้า"
    },
    {
      category: "service",
      th: "นัดหมายรับรถ / คิวงานซ่อม",
      en: "Workshop Drop-off & Repair Appointment",
      slang: "จองคิวซ่อม, นัดส่งรถ, คิวว่างไหม, มื้อนี้มีกี่คิว",
      customerExplain: "ลงนัดวัน เวลา รุ่นรถ และอาการให้ชัดเจน เพื่อล็อกคิวช่างและเตรียมอะไหล่ไว้รอ ไม่ต้องรอนาน",
      techExplain: "แปลงวันเวลาเป็น YYYY-MM-DD และ HH:mm (24 ชม.) ระบุประเภท drop_off / pick_up / service และบันทึกในปฏิทินร้าน",
      neverConfuse: "หากลูกค้าไม่ได้ระบุเวลา ให้เว้นช่องเวลาว่างไว้แล้วถามยืนยัน ห้ามเดาเวลาเอง"
    },
    {
      category: "general",
      th: "สวัสดีและสอบถามข้อมูลทั่วไป",
      en: "Friendly Greeting & General Inquiry",
      slang: "สวัสดีครับ, หวัดดี, ถามหน่อย, เฮ็ดหยังได้แหน่",
      customerExplain: "สวัสดีครับ ยินดีช่วยเช็กอาการรถ แปลศัพท์ช่างเป็นภาษาเข้าใจง่าย หรือเช็กคิว/อะไหล่เบื้องต้นครับ",
      techExplain: "ตอบตรงคำถามที่ผู้ถามต้องการก่อน ไม่ยัดเยียดคำแนะนำซ่อมหรือเปิดเครื่องมือโดยยังไม่ได้ขอ",
      neverConfuse: "คำถามทักทายหรือถามเวลาทั่วไป ห้ามตอบออกนอกเรื่องไปวินิจฉัยรถหรือออกบิล"
    }
  ];

  let dataset = loadDataset();
  let model = loadModel();
  let history = loadHistory();
  let training = false;
  let lastRenderedOutput = null;

  function cleanField(value, maxLen = MAX_FIELD) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, maxLen);
  }

  function cleanCategory(value) {
    const normalized = String(value || "").trim().toLowerCase();
    return VALID_CATEGORIES.has(normalized) ? normalized : "general";
  }

  function makeId(index = 0) {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `trans-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function normalizeExamples(input) {
    const source = Array.isArray(input) ? input : input?.examples;
    if (!Array.isArray(source)) return { examples: [], skipped: 0 };
    const seen = new Set();
    const examples = [];
    let skipped = 0;
    for (const [index, raw] of source.slice(0, MAX_EXAMPLES * 2).entries()) {
      const th = cleanField(raw?.th);
      const en = cleanField(raw?.en);
      const slang = cleanField(raw?.slang);
      const customerExplain = cleanField(raw?.customerExplain, 420);
      const techExplain = cleanField(raw?.techExplain, 420);
      const neverConfuse = cleanField(raw?.neverConfuse, 320);
      const category = cleanCategory(raw?.category);
      const key = `${th.toLowerCase()}\u0000${en.toLowerCase()}`;
      if (!th || !en || !customerExplain || !techExplain || seen.has(key)) {
        skipped += 1;
        continue;
      }
      seen.add(key);
      examples.push({
        id: String(raw?.id || makeId(index)).replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 90) || makeId(index),
        category,
        th,
        en,
        slang,
        customerExplain,
        techExplain,
        neverConfuse
      });
      if (examples.length >= MAX_EXAMPLES) break;
    }
    return { examples, skipped };
  }

  function loadJson(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function loadDataset() {
    const stored = loadJson(DATASET_KEY, null);
    if (stored) return normalizeExamples(stored).examples;
    return DEFAULT_EXAMPLES.map((example, index) => ({
      ...example,
      id: `trans-seed-${index + 1}`
    }));
  }

  function loadHistory() {
    const stored = loadJson(HISTORY_KEY, []);
    return Array.isArray(stored) ? stored.slice(0, 6) : [];
  }

  function tokenize(value) {
    const normalized = String(value || "").normalize("NFKC").toLowerCase().slice(0, 1000);
    const units = normalized.match(/[a-z0-9]+|[\u0e00-\u0e7f]+/g) || [];
    const tokens = [];
    for (const unit of units) {
      if (/^[a-z0-9]+$/.test(unit)) {
        if (unit.length > 1) tokens.push(`en:${unit}`);
        if (unit.length >= 4) {
          for (let index = 0; index <= unit.length - 3; index += 1) {
            tokens.push(`eg3:${unit.slice(index, index + 3)}`);
          }
        }
        continue;
      }
      const chars = Array.from(unit);
      if (chars.length <= 32) tokens.push(`th:${unit}`);
      for (const size of [2, 3]) {
        for (let index = 0; index <= chars.length - size; index += 1) {
          tokens.push(`tg${size}:${chars.slice(index, index + size).join("")}`);
        }
      }
    }
    return [...new Set(tokens)].slice(0, 450);
  }

  function detectLanguageMode(text) {
    const clean = String(text || "");
    const thaiChars = (clean.match(/[\u0e00-\u0e7f]/g) || []).length;
    const latinChars = (clean.match(/[a-zA-Z]/g) || []).length;
    if (latinChars > 0 && thaiChars === 0) return "en";
    if (thaiChars > 0 && latinChars === 0) return "th";
    if (thaiChars === 0 && latinChars === 0) return "mixed";
    return latinChars > thaiChars * 1.4 ? "en" : "mixed";
  }

  function datasetHash(examples) {
    const input = examples.map((ex) => `${ex.category}\u0000${ex.th}\u0000${ex.en}\u0000${ex.slang}\u0000${ex.customerExplain}\u0000${ex.techExplain}`).join("\u0001");
    let hash = 0x811c9dc5;
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
  }

  function buildModel(examples) {
    const docFreq = Object.create(null);
    const vocabulary = new Set();
    const entries = examples.map((example) => {
      const thTokens = tokenize(`${example.th} ${example.slang}`);
      const enTokens = tokenize(example.en);
      const explainTokens = tokenize(`${example.customerExplain} ${example.techExplain}`);
      const allTokens = [...new Set([...thTokens, ...enTokens, ...explainTokens])];
      for (const token of allTokens) {
        docFreq[token] = (docFreq[token] || 0) + 1;
        vocabulary.add(token);
      }
      return {
        id: example.id,
        category: example.category,
        th: example.th,
        en: example.en,
        slang: example.slang,
        customerExplain: example.customerExplain,
        techExplain: example.techExplain,
        neverConfuse: example.neverConfuse,
        thTokens,
        enTokens,
        explainTokens
      };
    });

    const totalDocs = Math.max(1, entries.length);
    const idf = Object.create(null);
    for (const token of vocabulary) {
      idf[token] = Math.log((totalDocs + 1) / ((docFreq[token] || 0) + 1)) + 1;
    }

    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      trainedAt: new Date().toISOString(),
      totalDocs: entries.length,
      entries,
      idf,
      vocabularySize: vocabulary.size,
      datasetHash: datasetHash(examples),
      metrics: null
    };
  }

  function scoreOverlap(queryTokens, targetTokens, idf) {
    if (!queryTokens.length || !targetTokens.length) return 0;
    const targetSet = new Set(targetTokens);
    let matchedWeight = 0;
    let queryWeight = 0;
    for (const token of queryTokens) {
      const weight = Number(idf?.[token]) || 1;
      queryWeight += weight;
      if (targetSet.has(token)) matchedWeight += weight;
    }
    return queryWeight > 0 ? matchedWeight / queryWeight : 0;
  }

  function directionLabel(direction, detectedLang) {
    if (direction === "th-to-en") return "TH/ISAN → EN";
    if (direction === "en-to-th") return "EN → TH/CLEAR";
    if (direction === "slang-to-clear") return "SHOP SLANG → CLEAR TWO-WAY";
    if (detectedLang === "en") return "AUTO (EN → TH + TWO-WAY)";
    if (detectedLang === "th") return "AUTO (TH/ISAN → EN + TWO-WAY)";
    return "AUTO (BILINGUAL TWO-WAY)";
  }

  function predict(modelInput, query, direction = "auto") {
    if (!modelInput || modelInput.type !== MODEL_TYPE || !Array.isArray(modelInput.entries)) return [];
    const clean = cleanField(query, 500);
    if (!clean) return [];
    const queryLower = clean.toLowerCase();
    const queryTokens = tokenize(clean);
    const detectedLang = detectLanguageMode(clean);
    const idf = modelInput.idf || Object.create(null);

    const thWeight = direction === "en-to-th" ? 0.85 : 1.35;
    const enWeight = direction === "en-to-th" ? 1.4 : direction === "th-to-en" ? 0.9 : 1.25;
    const explainWeight = direction === "slang-to-clear" ? 0.95 : 0.65;

    const scored = modelInput.entries.map((entry) => {
      const thScore = scoreOverlap(queryTokens, entry.thTokens || [], idf) * thWeight;
      const enScore = scoreOverlap(queryTokens, entry.enTokens || [], idf) * enWeight;
      const explainScore = scoreOverlap(queryTokens, entry.explainTokens || [], idf) * explainWeight;

      let exactBonus = 0;
      const thNorm = String(entry.th || "").toLowerCase();
      const enNorm = String(entry.en || "").toLowerCase();
      const slangParts = String(entry.slang || "").toLowerCase().split(",").map((part) => part.trim()).filter(Boolean);
      if (thNorm === queryLower || enNorm === queryLower || slangParts.includes(queryLower)) {
        exactBonus += 1.4;
      } else if (thNorm.includes(queryLower) || enNorm.includes(queryLower) || slangParts.some((part) => queryLower.includes(part) || part.includes(queryLower))) {
        exactBonus += 0.55;
      }

      const rawScore = Math.max(thScore, enScore) + (thScore + enScore + explainScore) * 0.4 + exactBonus;
      return {
        entry,
        rawScore,
        detectedLang,
        directionMode: directionLabel(direction, detectedLang)
      };
    });

    const positives = scored.filter((item) => item.rawScore > 0.08);
    if (!positives.length) return [];
    positives.sort((a, b) => b.rawScore - a.rawScore);
    const topRaw = positives[0].rawScore || 1;
    return positives.slice(0, 5).map((item) => ({
      ...item.entry,
      score: item.rawScore,
      confidence: Math.min(0.99, Math.max(0.12, item.rawScore / Math.max(1.2, topRaw))),
      detectedLang: item.detectedLang,
      directionMode: item.directionMode
    }));
  }

  function formatTwoWayResponse(match, query = "", direction = "auto") {
    if (!match) return null;
    const primaryTarget = direction === "en-to-th" || match.detectedLang === "en"
      ? `${match.th}${match.slang ? ` (คำช่าง/อีสาน: ${match.slang})` : ""}`
      : direction === "th-to-en"
        ? match.en
        : `${match.th} ↔ ${match.en}`;

    const copyLines = [
      `[คำแปลตรงคำ · ${match.directionMode}]`,
      `• ต้นทาง: ${query || match.th}`,
      `• คำแปลหลัก: ${primaryTarget}`,
      `• ไทยกลาง: ${match.th}`,
      `• English: ${match.en}`,
      match.slang ? `• ภาษาช่าง/อีสาน: ${match.slang}` : "",
      "",
      `[ตอบฝั่งผู้รับ / ลูกค้า (เข้าใจง่าย)]`,
      match.customerExplain,
      "",
      `[ตอบฝั่งช่าง / ผู้ปฏิบัติ (ตรงประเด็น)]`,
      match.techExplain,
      match.neverConfuse ? `\n[จุดกันงง] ${match.neverConfuse}` : ""
    ].filter((line) => line !== "");

    return {
      ...match,
      primaryTarget,
      copyText: copyLines.join("\n")
    };
  }

  function crossValidate(examples) {
    if (!Array.isArray(examples) || examples.length < 2) {
      return { accuracy: null, samples: 0, method: "insufficient-data" };
    }
    const modelSnapshot = buildModel(examples);
    let evaluated = 0;
    let correct = 0;
    for (const example of examples.slice(0, 80)) {
      const queries = [];
      if (example.en) queries.push({ text: example.en, dir: "en-to-th" });
      if (example.slang) {
        const firstSlang = example.slang.split(",")[0].trim();
        if (firstSlang) queries.push({ text: firstSlang, dir: "slang-to-clear" });
      }
      if (!queries.length) queries.push({ text: example.th, dir: "th-to-en" });

      for (const query of queries) {
        evaluated += 1;
        const top = predict(modelSnapshot, query.text, query.dir)[0];
        if (top && top.id === example.id) correct += 1;
      }
    }
    return {
      accuracy: evaluated > 0 ? correct / evaluated : null,
      samples: evaluated,
      method: "cross-lingual-retrieval"
    };
  }

  function normalizeModel(raw) {
    if (!raw || raw.type !== MODEL_TYPE || !Array.isArray(raw.entries) || !raw.idf || typeof raw.idf !== "object") {
      return null;
    }
    const entries = raw.entries.slice(0, MAX_EXAMPLES).map((entry) => ({
      id: String(entry.id || "").slice(0, 90),
      category: cleanCategory(entry.category),
      th: cleanField(entry.th),
      en: cleanField(entry.en),
      slang: cleanField(entry.slang),
      customerExplain: cleanField(entry.customerExplain, 420),
      techExplain: cleanField(entry.techExplain, 420),
      neverConfuse: cleanField(entry.neverConfuse, 320),
      thTokens: Array.isArray(entry.thTokens) ? entry.thTokens.slice(0, 450).map(String) : [],
      enTokens: Array.isArray(entry.enTokens) ? entry.enTokens.slice(0, 450).map(String) : [],
      explainTokens: Array.isArray(entry.explainTokens) ? entry.explainTokens.slice(0, 450).map(String) : []
    })).filter((entry) => entry.th && entry.en);
    if (!entries.length) return null;
    const idf = Object.create(null);
    for (const [token, weight] of Object.entries(raw.idf).slice(0, 30_000)) {
      if (typeof token === "string" && token.length <= 120 && Number.isFinite(Number(weight))) {
        idf[token] = Math.max(0.1, Math.min(20, Number(weight)));
      }
    }
    return {
      schemaVersion: 1,
      type: MODEL_TYPE,
      version: 1,
      trainedAt: typeof raw.trainedAt === "string" ? raw.trainedAt.slice(0, 40) : new Date().toISOString(),
      totalDocs: entries.length,
      entries,
      idf,
      vocabularySize: Math.max(0, Math.floor(Number(raw.vocabularySize) || Object.keys(idf).length)),
      datasetHash: typeof raw.datasetHash === "string" ? raw.datasetHash.slice(0, 24) : "",
      metrics: raw.metrics && typeof raw.metrics === "object" ? {
        accuracy: Number.isFinite(raw.metrics.accuracy) ? Math.min(1, Math.max(0, raw.metrics.accuracy)) : null,
        samples: Math.max(0, Math.floor(Number(raw.metrics.samples) || 0)),
        method: String(raw.metrics.method || "imported").slice(0, 40)
      } : null
    };
  }

  function loadModel() {
    return normalizeModel(loadJson(MODEL_KEY, null));
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function setState(selector, state, text) {
    const element = $(selector);
    if (!element) return;
    element.dataset.state = state;
    element.textContent = text;
  }

  function downloadJson(value, filename) {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function readText(file) {
    if (typeof file.text === "function") return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Cannot read file"));
      reader.readAsText(file);
    });
  }

  function persistDataset() {
    return saveJson(DATASET_KEY, dataset);
  }

  function persistModel() {
    return saveJson(MODEL_KEY, model);
  }

  function persistHistory() {
    return saveJson(HISTORY_KEY, history);
  }

  function renderDataset() {
    const list = $("#transDatasetList");
    if (!list) return;
    list.replaceChildren();
    const recent = dataset.slice(-10).reverse();
    for (const example of recent) {
      const row = document.createElement("article");
      row.className = "model-example";
      const copy = document.createElement("div");
      copy.className = "model-example-copy";
      const label = document.createElement("b");
      label.textContent = `${example.category.toUpperCase()} · ${example.th} ↔ ${example.en}`;
      const text = document.createElement("span");
      text.textContent = `${example.slang ? `ช่าง/อีสาน: ${example.slang} · ` : ""}ลูกค้า: ${example.customerExplain}`;
      copy.append(label, text);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "model-example-remove";
      remove.setAttribute("aria-label", `ลบคู่คำแปล ${example.th}`);
      remove.textContent = "ลบ";
      remove.addEventListener("click", () => {
        dataset = dataset.filter((item) => item.id !== example.id);
        persistDataset();
        renderAll();
        setState("#transTrainStatus", "idle", "DATASET CHANGED · เทรนใหม่เพื่ออัปเดตตัวแปลและคำอธิบาย 2 ฝ่าย");
      });
      row.append(copy, remove);
      list.append(row);
    }
    if (!recent.length) {
      const empty = document.createElement("p");
      empty.className = "model-empty";
      empty.textContent = "ยังไม่มีชุดคำแปล — เพิ่มอย่างน้อย 2 คู่เพื่อเริ่มเทรน";
      list.append(empty);
    }
    setText("#transPairCount", String(dataset.length).padStart(2, "0"));
    setText("#transCategoryCount", String(new Set(dataset.map((example) => example.category)).size).padStart(2, "0"));
    setText("#transDatasetShown", dataset.length > 10 ? `แสดง 10 ล่าสุดจาก ${dataset.length}` : `${dataset.length} คู่คำแปล`);
  }

  function renderModel() {
    const stale = Boolean(model && model.datasetHash !== datasetHash(dataset));
    setText("#transVocabCount", String(model?.vocabularySize || 0).padStart(2, "0"));
    setText("#transAccuracy", model?.metrics?.accuracy === null || model?.metrics?.accuracy === undefined
      ? "—"
      : `${Math.round(model.metrics.accuracy * 100)}%`);
    setText("#transModelType", model ? "CROSS-LINGUAL CLARITY" : "NOT TRAINED");
    setText("#transTrainedAt", model?.trainedAt ? new Date(model.trainedAt).toLocaleString("th-TH") : "ยังไม่มีโมเดล");
    setText("#transValidationMethod", model?.metrics?.method || "—");
    setText("#transDatasetHash", model?.datasetHash ? model.datasetHash.toUpperCase() : "—");
    setText("#transStaleWarning", stale ? "โมเดลถูกเทรนจากชุดคำแปลเก่า — กดเทรนใหม่เพื่อให้ตรงกับข้อมูลล่าสุด" : "");
    const exportButton = $("#transExport");
    if (exportButton) exportButton.disabled = !model;
    const testButton = $("#transTestRun");
    if (testButton) testButton.disabled = !model;
    setState(
      "#transArtifactStatus",
      stale ? "warning" : model ? "ready" : "idle",
      stale ? "STALE MODEL" : model ? "MODEL READY" : "NO MODEL"
    );
  }

  function renderHistory() {
    const list = $("#transHistoryList");
    if (!list) return;
    list.replaceChildren();
    for (const run of history) {
      const row = document.createElement("li");
      const when = document.createElement("time");
      when.dateTime = run.at;
      when.textContent = new Date(run.at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
      const detail = document.createElement("span");
      const accuracy = Number.isFinite(run.accuracy) ? ` · ${Math.round(run.accuracy * 100)}%` : "";
      detail.textContent = `${run.pairs} คู่คำแปล · ${run.categories} หมวด${accuracy}`;
      row.append(when, detail);
      list.append(row);
    }
    if (!history.length) {
      const row = document.createElement("li");
      row.className = "model-empty";
      row.textContent = "ยังไม่มีประวัติการเทรน";
      list.append(row);
    }
  }

  function renderAll() {
    renderDataset();
    renderModel();
    renderHistory();
  }

  function renderTranslationOutput(formatted, query) {
    const card = $("#transOutputCard");
    if (!card) return;
    if (!formatted) {
      lastRenderedOutput = null;
      card.hidden = false;
      setText("#transOutputBadge", "NO MATCH");
      setText("#transOutputPrimary", `ยังไม่พบคู่คำแปลที่ตรงกับ “${query}” — เพิ่มคำนี้ในชุดฝึกฝั่งซ้ายแล้วกดเทรนใหม่ได้เลย`);
      setText("#transOutTh", "—");
      setText("#transOutEn", "—");
      setText("#transOutSlang", "—");
      setText("#transOutCustomer", "ลองพิมพ์อาการหรือชื่ออะไหล่ให้ชัดขึ้น เช่น ผ้าเบรก, เม็ดตุ้ม, Brake Pad หรือเพิ่มลงชุดฝึก");
      setText("#transOutTech", "ไม่พบคำจับคู่ที่มั่นใจ — ห้ามเดา ให้ถามรายละเอียดเพิ่มเติมจากผู้ส่งก่อน");
      setText("#transOutGuard", "หากไม่มั่นใจความหมาย ควรถามยืนยันทั้งสองฝ่ายก่อนสั่งอะไหล่");
      const copyBtn = $("#transCopyResult");
      if (copyBtn) copyBtn.disabled = true;
      return;
    }

    lastRenderedOutput = formatted;
    card.hidden = false;
    setText("#transOutputBadge", `${formatted.directionMode} · ${(formatted.confidence * 100).toFixed(0)}%`);
    setText("#transOutputPrimary", formatted.primaryTarget);
    setText("#transOutTh", formatted.th);
    setText("#transOutEn", formatted.en);
    setText("#transOutSlang", formatted.slang || "—");
    setText("#transOutCustomer", formatted.customerExplain);
    setText("#transOutTech", formatted.techExplain);
    setText("#transOutGuard", formatted.neverConfuse || "ตรวจสอบหน้างานจริงก่อนสรุปงาน");
    const copyBtn = $("#transCopyResult");
    if (copyBtn) copyBtn.disabled = false;
    const sendBtn = $("#transSendMascot");
    if (sendBtn) sendBtn.disabled = false;
  }

  function train() {
    if (training) return;
    if (dataset.length < 2) {
      setState("#transTrainStatus", "error", "ต้องมีอย่างน้อย 2 คู่คำแปลก่อนเริ่มเทรน");
      return;
    }
    training = true;
    const button = $("#transTrain");
    if (button) button.disabled = true;
    setState("#transTrainStatus", "working", "กำลังสร้างดัชนีคำแปล 2 ภาษา + คำอธิบาย 2 ฝ่ายในเครื่อง…");
    setTimeout(() => {
      try {
        model = buildModel(dataset);
        model.metrics = crossValidate(dataset);
        persistModel();
        const accuracy = model.metrics.accuracy;
        history = [{
          at: model.trainedAt,
          pairs: dataset.length,
          categories: new Set(dataset.map((item) => item.category)).size,
          accuracy
        }, ...history].slice(0, 6);
        persistHistory();
        renderAll();
        const score = accuracy === null ? "ยังไม่มีชุดประเมิน" : `Retrieval ${Math.round(accuracy * 100)}%`;
        setState("#transTrainStatus", "ready", `TRAINED · ${dataset.length} คู่คำแปล · ${score}`);
      } catch (error) {
        setState("#transTrainStatus", "error", `เทรนไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
      } finally {
        training = false;
        if (button) button.disabled = false;
      }
    }, 20);
  }

  function lookupForMascot(query) {
    const activeModel = model || buildModel(dataset);
    const top = predict(activeModel, query, "auto")[0];
    if (!top || top.confidence < 0.45) return null;
    return formatTwoWayResponse(top, query, "auto");
  }

  function bind() {
    if (!$("#translation-lab")) return;
    renderAll();

    $("#transExampleForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const category = cleanCategory($("#transCategory")?.value);
      const th = cleanField($("#transTh")?.value);
      const en = cleanField($("#transEn")?.value);
      const slang = cleanField($("#transSlang")?.value);
      const customerExplain = cleanField($("#transCustomer")?.value, 420);
      const techExplain = cleanField($("#transTech")?.value, 420);
      const neverConfuse = cleanField($("#transGuard")?.value, 320);

      if (!th || !en || !customerExplain || !techExplain) {
        setState("#transTrainStatus", "error", "กรอกคำไทย, อังกฤษ และคำอธิบายทั้ง 2 ฝ่ายให้ครบ");
        return;
      }
      if (dataset.some((item) => item.th.toLowerCase() === th.toLowerCase() && item.en.toLowerCase() === en.toLowerCase())) {
        setState("#transTrainStatus", "error", "มีคู่คำแปลนี้ในชุดฝึกแล้ว");
        return;
      }
      if (dataset.length >= MAX_EXAMPLES) {
        setState("#transTrainStatus", "error", `ชุดฝึกเต็มแล้ว (${MAX_EXAMPLES} คู่)`);
        return;
      }
      dataset.push({
        id: makeId(),
        category,
        th,
        en,
        slang,
        customerExplain,
        techExplain,
        neverConfuse
      });
      persistDataset();
      event.target.reset();
      renderAll();
      setState("#transTrainStatus", "idle", "เพิ่มคู่คำแปลแล้ว · กดเทรนโมเดลเพื่อใช้งานล่าสุด");
      $("#transTh")?.focus();
    });

    $("#transTrain")?.addEventListener("click", train);
    $("#transResetSeed")?.addEventListener("click", () => {
      if (!window.confirm("แทนที่ชุดคำแปลปัจจุบันด้วยตัวอย่างเริ่มต้น?")) return;
      dataset = DEFAULT_EXAMPLES.map((example, index) => ({ ...example, id: `trans-seed-${index + 1}` }));
      persistDataset();
      renderAll();
      setState("#transTrainStatus", "idle", "โหลดชุดคำแปลตัวอย่างแล้ว · กดเทรนเพื่อสร้างโมเดล");
    });
    $("#transClearDataset")?.addEventListener("click", () => {
      if (!window.confirm("ล้างชุดคำแปลทั้งหมดในเบราว์เซอร์นี้?")) return;
      dataset = [];
      persistDataset();
      renderAll();
      setState("#transTrainStatus", "idle", "ล้างชุดคำแปลแล้ว");
    });
    $("#transDatasetExport")?.addEventListener("click", () => {
      downloadJson({ schemaVersion: 1, type: "motorboy-translation-dataset", examples: dataset }, "motorboy-translation-dataset.json");
    });
    $("#transExport")?.addEventListener("click", () => {
      if (model) downloadJson(model, "motorboy-translation-model.json");
    });

    $("#transDatasetImport")?.addEventListener("click", () => $("#transDatasetFile")?.click());
    $("#transDatasetFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 1 MB");
        const parsed = JSON.parse(await readText(file));
        const normalized = normalizeExamples(parsed);
        if (!normalized.examples.length) throw new Error("ไม่พบคู่คำแปลที่สมบูรณ์");
        if (!window.confirm(`นำเข้า ${normalized.examples.length} คู่คำแปลและแทนที่ชุดเดิม?`)) return;
        dataset = normalized.examples;
        persistDataset();
        renderAll();
        setState("#transTrainStatus", "idle", `นำเข้าแล้ว ${normalized.examples.length} คู่ (ข้าม ${normalized.skipped})`);
      } catch (error) {
        setState("#transTrainStatus", "error", `Import ไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
      } finally {
        event.target.value = "";
      }
    });

    $("#transImport")?.addEventListener("click", () => $("#transModelFile")?.click());
    $("#transModelFile")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 2 * 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 2 MB");
        const imported = normalizeModel(JSON.parse(await readText(file)));
        if (!imported) throw new Error("รูปแบบโมเดลแปลภาษาไม่ถูกต้อง");
        model = imported;
        persistModel();
        renderAll();
        setState("#transTrainStatus", "ready", "นำเข้าโมเดลแปลภาษาแล้ว");
      } catch (error) {
        setState("#transTrainStatus", "error", `Import model ไม่สำเร็จ: ${String(error?.message || error).slice(0, 120)}`);
      } finally {
        event.target.value = "";
      }
    });

    $("#transTestForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = cleanField($("#transTestInput")?.value, 500);
      const direction = String($("#transDirection")?.value || "auto");
      if (!text || !model) return;
      const top = predict(model, text, direction)[0];
      const formatted = formatTwoWayResponse(top, text, direction);
      renderTranslationOutput(formatted, text);
    });

    for (const chip of document.querySelectorAll("[data-trans-sample]")) {
      chip.addEventListener("click", () => {
        const input = $("#transTestInput");
        if (input) {
          input.value = chip.dataset.transSample || "";
          input.focus();
        }
        if (model) {
          const direction = String($("#transDirection")?.value || "auto");
          const top = predict(model, chip.dataset.transSample || "", direction)[0];
          renderTranslationOutput(formatTwoWayResponse(top, chip.dataset.transSample || "", direction), chip.dataset.transSample || "");
        }
      });
    }

    $("#transCopyResult")?.addEventListener("click", async () => {
      if (!lastRenderedOutput?.copyText) return;
      const btn = $("#transCopyResult");
      try {
        await navigator.clipboard?.writeText(lastRenderedOutput.copyText);
        if (btn) btn.textContent = "คัดลอกแล้ว";
      } catch {
        if (btn) btn.textContent = "คัดลอกไม่สำเร็จ";
      }
    });

    $("#transSendMascot")?.addEventListener("click", () => {
      if (!lastRenderedOutput) return;
      const input = $("#mascotInput");
      if (input) {
        input.value = `ช่วยแปลและอธิบายเรื่อง "${lastRenderedOutput.th} (${lastRenderedOutput.en})" ให้เข้าใจง่ายทั้งฝั่งช่างและลูกค้า: ${lastRenderedOutput.customerExplain}`;
        input.focus();
      }
      $("#studio-ai")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  window.MotorBoyTranslationLab = Object.freeze({
    MODEL_TYPE,
    DEFAULT_EXAMPLES,
    tokenize,
    detectLanguageMode,
    normalizeExamples,
    normalizeModel,
    buildModel,
    predict,
    crossValidate,
    formatTwoWayResponse,
    lookupForMascot,
    datasetHash,
    storageKeys: Object.freeze({ dataset: DATASET_KEY, model: MODEL_KEY, history: HISTORY_KEY })
  });

  bind();
})();
