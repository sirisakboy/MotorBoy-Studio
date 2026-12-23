"use strict";

// Seed Isan (Northeastern Thai) lexicon for the offline TTS analysis pipeline.
// Scope of this feature: Isan only. Latin/OEM identifiers are preserved
// verbatim by the pipeline; English glosses here are helper metadata only.
//
// Fields:
//   w       written form as it appears in user text (longest-first match)
//   gloss   central-Thai meaning
//   en      short English gloss for metadata
//   rtgs   pronunciation hint used for prosody/voice tuning (RTGS-ish, not IPA)
//   kind    particle | pronoun | verb | noun | adjective | number | polite
const ENTRIES = [
  // Particles / discourse markers
  { w: "บ่เป็นไร", gloss: "ไม่เป็นไร", en: "no problem", rtgs: "bo pen lai", kind: "polite" },
  { w: "ขอบใจใหญ่", gloss: "ขอบใจมาก", en: "thanks a lot", rtgs: "khop thai yai", kind: "polite" },
  { w: "บ่เคย", gloss: "ไม่เคย", en: "never", rtgs: "bo khoei", kind: "adjective" },
  { w: "บ่ได้", gloss: "ไม่ได้", en: "cannot", rtgs: "bo dai", kind: "particle" },
  { w: "บ่ดี", gloss: "ไม่ดี", en: "not good", rtgs: "bo di", kind: "adjective" },
  { w: "บ่", gloss: "ไม่ / ไม่ใช่", en: "no/not", rtgs: "bo", kind: "particle" },
  { w: "ได๋ใหม่", gloss: "ได้ไหม", en: "can I / question", rtgs: "dai mai", kind: "particle" },
  { w: "สิ", gloss: "จะ (อนาคต)", en: "will", rtgs: "si", kind: "particle" },
  { w: "กะ", gloss: "ก็ / แล้วก็", en: "then/also", rtgs: "ka", kind: "particle" },
  { w: "นะซิ", gloss: "นะสิ", en: "please then", rtgs: "na si", kind: "polite" },
  { w: "เด้อ", gloss: "เถอะ", en: "softener", rtgs: "doe", kind: "polite" },
  { w: "แน่", gloss: "แน่ ๆ / แน่จริง", en: "surely", rtgs: "nae", kind: "particle" },
  { w: "หนิ", gloss: "นี่หนิ (ชี้)", en: "this here", rtgs: "ni", kind: "particle" },
  { w: "แป๊บเดียว", gloss: "แป๊บเดียว / สักครู่", en: "a moment", rtgs: "paep diao", kind: "adjective" },

  // Pronouns / social register
  { w: "เจ้า", gloss: "คุณ / เธอ (สุภาพ)", en: "you (polite)", rtgs: "chao", kind: "pronoun" },
  { w: "เพิ่น", gloss: "เขา/ท่าน (สุภาพ)", en: "they/him respectful", rtgs: "phen", kind: "pronoun" },
  { w: "มัน", gloss: "มัน / เขา (กลาง ๆ)", en: "it/he", rtgs: "man", kind: "pronoun" },
  { w: "เฮา", gloss: "พวกเรา", en: "we", rtgs: "hao", kind: "pronoun" },
  { w: "เขา", gloss: "เขา", en: "he/she", rtgs: "khao", kind: "pronoun" },

  // Common verbs
  { w: "อยู่", gloss: "อยู่", en: "stay/be at", rtgs: "yu", kind: "verb" },
  { w: "กิน", gloss: "กิน / ทาน", en: "eat", rtgs: "kin", kind: "verb" },
  { w: "ไป", gloss: "ไป", en: "go", rtgs: "pai", kind: "verb" },
  { w: "มา", gloss: "มา", en: "come", rtgs: "ma", kind: "verb" },
  { w: "ออก", gloss: "ออก (ไป/นอก)", en: "exit/out", rtgs: "ok", kind: "verb" },
  { w: "เข้า", gloss: "เข้า (ไปใน)", en: "enter", rtgs: "khao", kind: "verb" },
  { w: "ได้ยิน", gloss: "ได้ยิน", en: "hear", rtgs: "dai yin", kind: "verb" },
  { w: "เห็น", gloss: "เห็น", en: "see", rtgs: "hen", kind: "verb" },
  { w: "วัด", gloss: "วัดค่า", en: "measure", rtgs: "wat", kind: "verb" },
  { w: "ตรวจเช็ค", gloss: "ตรวจเช็ค", en: "inspect", rtgs: "truat chek", kind: "verb" },
  { w: "ซ่อม", gloss: "ซ่อม", en: "repair", rtgs: "som", kind: "verb" },
  { w: "เบิก", gloss: "เบิก (คลัตช์/ชิ้นส่วน)", en: "release/clutch in", rtgs: "boek", kind: "verb" },

  // Nouns — everyday
  { w: "เฮือน", gloss: "บ้าน", en: "house", rtgs: "huean", kind: "noun" },
  { w: "บ้าน", gloss: "บ้าน", en: "home", rtgs: "ban", kind: "noun" },
  { w: "หนอง", gloss: "หนองน้ำ", en: "marsh/pond", rtgs: "nong", kind: "noun" },
  { w: "โนน", gloss: "เนินดิน", en: "hillock", rtgs: "non", kind: "noun" },
  { w: "กุด", gloss: "บึง/หลุม", en: "pond/hollow", rtgs: "kut", kind: "noun" },
  { w: "ตาด", gloss: "น้ำตก", en: "waterfall", rtgs: "tat", kind: "noun" },
  { w: "ธาตุ", gloss: "พระธาตุ", en: "stupa", rtgs: "that", kind: "noun" },
  { w: "ฮ้อง", gloss: "ห้อง", en: "room", rtgs: "hong", kind: "noun" },
  { w: "ตังค์", gloss: "เงิน", en: "money", rtgs: "tang", kind: "noun" },
  { w: "ค่าซ่อม", gloss: "ค่าซ่อม", en: "repair cost", rtgs: "kha som", kind: "noun" },
  { w: "ราคา", gloss: "ราคา", en: "price", rtgs: "ra kha", kind: "noun" },
  { w: "บาท", gloss: "บาท", en: "baht", rtgs: "bat", kind: "number" },
  { w: "สตางค์", gloss: "สตางค์", en: "satang", rtgs: "sa tang", kind: "number" },
  { w: "มื้อเช้า", gloss: "อาหารเช้า", en: "breakfast", rtgs: "mueo sao", kind: "noun" },
  { w: "เที่ยง", gloss: "กลางวัน / เที่ยง", en: "noon", rtgs: "thiang", kind: "noun" },
  { w: "เย็น", gloss: "เย็น (เวลา/อากาศ)", en: "evening/cool", rtgs: "yen", kind: "adjective" },
  { w: "ค่ำ", gloss: "ค่ำคืน", en: "nightfall", rtgs: "kham", kind: "noun" },
  { w: "เดือน", gloss: "เดือน", en: "month", rtgs: "duean", kind: "noun" },
  { w: "ปี", gloss: "ปี", en: "year", rtgs: "pi", kind: "number" },
  { w: "วัน", gloss: "วัน", en: "day", rtgs: "wan", kind: "noun" },
  { w: "พรุ่งนี้", gloss: "วันพรุ่งนี้", en: "tomorrow", rtgs: "phung ni", kind: "noun" },

  // Nouns — motorcycle workshop vocabulary
  { w: "เครื่องยนต์", gloss: "เครื่องยนต์", en: "engine", rtgs: "khruang yot", kind: "noun" },
  { w: "น้ำมัน", gloss: "น้ำมันเชื้อเพลิง/หล่อลื่น", en: "fuel/oil", rtgs: "nam man", kind: "noun" },
  { w: "หัวเทียน", gloss: "หัวเทียน", en: "spark plug", rtgs: "hua thian", kind: "noun" },
  { w: "คาร์บู", gloss: "คาร์บิวเรเตอร์", en: "carburetor", rtgs: "khae bu", kind: "noun" },
  { w: "ท่อ", gloss: "ท่อไอเสีย", en: "exhaust pipe", rtgs: "tho", kind: "noun" },
  { w: "โซ่", gloss: "โซ่ขับ", en: "chain", rtgs: "cho", kind: "noun" },
  { w: "สเตอร์", gloss: "สเตอร์/สปรอกเก็ต", en: "sprocket", rtgs: "sto", kind: "noun" },
  { w: "คลัช", gloss: "คลัตช์", en: "clutch", rtgs: "khat", kind: "noun" },
  { w: "เบรก", gloss: "เบรก", en: "brake", rtgs: "brek", kind: "noun" },
  { w: "ผ้าเบรก", gloss: "ผ้าเบรก", en: "brake pad", rtgs: "pha brek", kind: "noun" },
  { w: "ยาง", gloss: "ยางนอก/ใน", en: "tyre/tube", rtgs: "yang", kind: "noun" },
  { w: "แบตเตอรี่", gloss: "แบตเตอรี่", en: "battery", rtgs: "bae tto ri", kind: "noun" },
  { w: "ไฟเลี้ยว", gloss: "ไฟเลี้ยว", en: "turn signal", rtgs: "fai liao", kind: "noun" },
  { w: "ไมล์", gloss: "มาตรวัดระยะ", en: "odometer", rtgs: "mai", kind: "noun" },
  { w: "เกียร์", gloss: "เกียร์", en: "gear", rtgs: "kia", kind: "noun" },
  { w: "คันเกียร์", gloss: "คันเกียร์", en: "gear lever", rtgs: "khan kia", kind: "noun" },
  { w: "ล้อ", gloss: "ล้อ", en: "wheel", rtgs: "lo", kind: "noun" },
  { w: "สายพาน", gloss: "สายพาน", en: "drive belt", rtgs: "sai phan", kind: "noun" },

  // Adjectives / quantities
  { w: "สบายดี", gloss: "สบายดี", en: "well/comfortable", rtgs: "sa bai di", kind: "adjective" },
  { w: "คัก", gloss: "ติด/คั้ง/แน่น", en: "stuck/tight", rtgs: "khat", kind: "adjective" },
  { w: "โต", gloss: "ใหญ่/โต", en: "big", rtgs: "to", kind: "adjective" },
  { w: "น้อย", gloss: "น้อย", en: "few/little", rtgs: "noi", kind: "adjective" },
  { w: "หลาย", gloss: "มาก/หลาย", en: "many", rtgs: "lai", kind: "adjective" },
  { w: "เท่าไร", gloss: "เท่าไร", en: "how much", rtgs: "thao rai", kind: "adjective" },
  { w: "กี่", gloss: "กี่", en: "how many", rtgs: "ki", kind: "number" },
  { w: "ช้า", gloss: "ช้า", en: "slow", rtgs: "cha", kind: "adjective" },
  { w: "เร็ว", gloss: "เร็ว", en: "fast", rtgs: "reo", kind: "adjective" }
];

const BY_WORD = new Map(ENTRIES.map((entry) => [entry.w, entry]));
const SORTED_MATCHERS = [...ENTRIES].sort((a, b) => b.w.length - a.w.length);

function lookup(word) {
  return BY_WORD.get(word) || null;
}

module.exports = { ENTRIES, SORTED_MATCHERS, lookup };
