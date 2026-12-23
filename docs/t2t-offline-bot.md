# T2T Bot Offline (หลัก) และ Online Clarify-Compare (สำรอง)

## สถาปัตยกรรมการใช้งาน

```
ผู้ใช้พิมพ์ดิบ
   │
   ▼
POST /api/t2t/interpret  (local rule engine, ultrathink, ไม่ใช้ token)
   │  ├─ normalize
   │  ├─ intent scoring
   │  ├─ slots: vehicle / part / symptom / side / urgent / entities
   │  ├─ ambiguity + follow-up questions
   │  ├─ safety policy
   │  └─ model-ready clean prompt
   ▼
local-ready / needs_clarification + conservative local reply
   │  (ผู้ใช้เลือกเองเมื่อต้องการเทียบโมเดลใหญ่)
   ▼
POST /api/clarify/compare  (online fallback; expensive adapter ต้องมี GEMINI_API_KEY)
```

Offline เป็น default path; online ไม่รันอัตโนมัติและไม่ใช้ token จนกว่าจะกดปุ่มส่งต่อ

## ระดับการคิด (ทำงานในเครื่อง ไม่ใช่ LLM reasoner)

| Level | Passes | ใช้เมื่อ |
|---|---|---|
| `fast` | normalize | ข้อความสั้น ต้องการ clean prompt ทันที |
| `standard` | normalize + intent + slots | ปรับคำสั่งทั่วไป |
| `ultrathink` (ค่าเริ่มต้น) | เพิ่ม ambiguity/safety/clean-prompt trace | งานช่าง/ราคา/เปรียบเทียบที่ต้องกันการแต่งข้อมูล |

## Slots และความพร้อมตอบ

- `vehicle`, `part`, `symptom`, `side`, `urgent`, `entities`
- `readiness = local_ready` เมื่อไม่มี critical slot ค้าง; มิฉะนั้น `needs_clarification` พร้อมคำถามกลับ
- `confidence`: high / medium / medium-low / low จากจำนวนหลักฐานและ slot ที่ขาด

## ความปลอดภัยเชิงเนื้อหา

- ตอบได้เฉพาะขั้นระเบียบคำและข้อควรระวังเบื้องต้น (`not_a_licensed_mechanical_diagnosis`)
- เคสด่วนข้างทางเตือนให้จอดปลอดภัยก่อนแตะกลไก
- ห้ามเดาราคา/รุ่น/สาเหตุใน local reply; clean prompt มีกติกานี้ซ้ำกับโมเดลปลายทาง

## Routes

| Route | ผลลัพธ์ |
|---|---|
| `POST /api/t2t/interpret` | `{result: trace, slots, missingSlots, questions, localReply, cleanPrompt, safety, readiness}` |
| `POST /api/t2t/reply` | เดียวกับ interpret |
| `GET /api/t2t/fallback` | รายงานปลายทางสำรองคือ `/api/clarify/compare` |
| `GET /api/t2t/health` | สถานะ local engine และระดับที่รองรับ |

## ต่อยอดอนาคต

- ถ้าเพิ่มโมเดลเล็กจริงในภายหลัง ให้เป็นอะแดปเตอร์ภายใต้ local/offline set แยกจาก expensive online path
- Trace นี้ใช้เป็น fixture ทดสอบพฤติกรรมเมื่อสลับโมเดลปลายทาง โดยไม่ต้องเรียก network ใน CI
