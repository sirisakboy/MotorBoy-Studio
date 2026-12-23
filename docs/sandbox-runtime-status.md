# Sandbox Runtime Status — Wiring Map (Phase 2)

อัปเดตจากการตรวจ `require()` จริงในโค้ด production (ไม่นับ tests)

## 1. สถานะปัจจุบัน

| ไฟล์ | บทบาท | production ใช้งาน? |
|---|---|---|
| `core/sandbox/code-runtime.js` | QuickJS isolate จำกัด memory/stack/timeout/output | ✅ เรียกผ่าน `core/agent/tools.js` → `/api/tools/execute` |
| `core/sandbox/router.js` | รายการ tool registry + policy gate | ✅ เรียกจาก `core/agent/tools.js` |
| `core/sandbox/dispatcher.js` | เลือกรuntimeระหว่าง QuickJS/Cloudflare/Codespaces | ❌ มีแต่ tests; ไม่มี HTTP caller |
| `core/sandbox/vercel-adapter.js` | adapter สำหรับ Vercel function | ❌ tests เท่านั้น |
| `core/sandbox/cloudflare-store.js` | KV/D1 quota store สำหรับ Cloudflare | ❌ tests เท่านั้น |
| `core/sandbox/codespaces-quota.js` | GitHub Codespaces quota policy | ❌ tests เท่านั้น |
| `core/sandbox/quota-policy.js` | นโยบายเพดานร่วม | ❌ tests เท่านั้น |
| `policy.json`, `cloudflare-free-policy.json`, `github-codespaces-free-policy.json` | policy payload | ❌ tests เท่านั้น |

## 2. เอกสารที่เกี่ยวข้อง

- `sandbox-runtime-architecture.md` — QuickJS production path (ตรงกับโค้ด)
- `dual-sandbox-architecture.md`, `cloudflare-sandbox-control-plane.md`, `github-codespaces-quota-telemetry.md` — สถาปัตยกรรมเป้าหมายยังไม่ต่อท่อ production; อ่านเป็น design note ได้ แต่อย่าอ้างว่ารันอยู่

## 3. ทางเลือกในอนาคต (เลือกอย่างใดอย่างหนึ่งก่อนเพิ่มโค้ด)

**A. Wire เข้าจริง (ถ้าจะรองรับ Cloudflare/Codespaces ใน production)**
- เพิ่ม adapter selection ใน `/api/tools/execute` ผ่าน env `SANDBOX_BACKEND=quickjs|cloudflare|codespaces`
- แต่ละ adapter ต้องมี contract เดียวกับ `executeTool` + integration test บนแพลตฟอร์มจริง
- ทดสอบ quota counter และ cold-start behavior ก่อนเปิด default

**B. ย้ายออกจากโครงหลัก (แนะนำตอนนี้ถ้ายังไม่มีแผน deploy)**
- ยัง test ได้ แต่ย้ายโมดูล 6 ไฟล์ + policies ไป `experimental/sandbox-multi-runtime/`
- แก้ import path ใน tests ที่เกี่ยว
- ทำเครื่องหมาย docs ว่าเป็น proposal ไม่ใช่ production path

**C. คงไว้เฉย ๆ (สถานะปัจจุบัน)**
- ยอมรับ maintenance burden; ต้องไม่เขียน README/สถาปัตยกรรมอ้างว่ารันอยู่แล้ว

## 4. ความเสี่ยงถ้าปล่อยไว้โดยไม่ตัดสินใจ

1. ผู้ดูแลเข้าใจผิดว่า quota บน Cloudflare/KV ทำงานแล้ว ทั้งที่ไม่มี caller
2. ขนาด bundle/ตรวจสอบเพิ่มขึ้นโดยไม่ใช้ประโยชน์
3. การต่อ Phase 2 durable store จะเลือกผิดชั้น (ซ้อน store ทับของเดิมที่ไม่ใช้)
