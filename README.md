# MotorBoy Studio — Shop Server Console

ศูนย์ควบคุมงาน Workshop, Developer Lab และ Shop AI Database ของ MotorBoy

Frontend เป็น Static PWA แบบ Vanilla JS ส่วน Backend ใช้ Vercel Node.js Functions และ PostgreSQL (`pg`) โดยไม่เปิด Shell จริงให้ AI

## Current capabilities

- Dashboard, workspace 3 หมวด, repository catalog, filters และ local metadata
- Safe Terminal UI สำหรับคำสั่งจำลองเท่านั้น
- PWA app shell และ offline assets
- Security headers / CSP
- Backend API สำหรับ Tool Registry และ Mechanic Knowledge แบบเริ่มต้น

## Backend API foundation

| Method | Route | Auth | Function |
|---|---|---|---|
| GET | `/api/health` | No | ตรวจ readiness และ PostgreSQL connectivity |
| GET | `/api/v1/tools` | Bearer | ส่ง OpenAI-compatible function schemas |\n| POST | `/api/v1/tools/execute` | Bearer | เรียกใช้เฉพาะ Tools ที่อยู่ใน allowlist |
| POST | `/api/v1/knowledge/search` | Bearer | ค้นเอกสารที่เผยแพร่แล้วด้วย PostgreSQL full-text search |
| POST | `/api/v1/knowledge/documents` | Tool Bearer | บันทึกเอกสารเป็น Draft พร้อม Audit Log |\n| GET | `/api/v1/knowledge/review-queue` | Review key | อ่านคิวเอกสารรอตรวจ |\n| POST | `/api/v1/knowledge/review` | Review key | อนุมัติหรือปฏิเสธเอกสาร |

เอกสารใหม่จะเป็น `draft` เท่านั้น ไม่ถูกนำไปตอบคำถามจนกว่าจะมีขั้นตอนตรวจสอบและอนุมัติ ระบบไม่มี endpoint สำหรับรัน Shell, SQL ที่ผู้ใช้ส่งมา หรือคำสั่ง ECU

## Mechanic database

Migration: `database/migrations/001_initial_schema.sql`

ตารางเริ่มต้น:
- Vehicle: `vehicle_brands`, `vehicle_models`
- ECU/Sensor: `ecu_profiles`, `sensor_specs`
- Diagnostics: `diagnostic_trouble_codes`, `repair_procedures`
- Knowledge: `knowledge_documents`, `knowledge_chunks`
- Governance: `tool_registry`, `audit_logs`

Search รุ่นแรกเป็น PostgreSQL full-text search ยังไม่ใช่ semantic RAG และยังไม่มี embeddings/pgvector

## Configure Vercel

ตั้งค่าที่ Vercel Project Settings → Environment Variables:

- `DATABASE_URL`: PostgreSQL connection string
- `MOTORBOY_TOOL_API_KEY`: secret สำหรับ server-to-server Bearer authentication\n- `MOTORBOY_KNOWLEDGE_REVIEW_KEY`: secret แยกสำหรับเจ้าหน้าที่ตรวจและเผยแพร่ความรู้ ห้ามให้ AI หรือ Shop client ใช้
- `MOTORBOY_ALLOWED_ORIGINS`: exact origins แบบ comma-separated สำหรับ client ข้ามโดเมน (ไม่ต้องตั้งสำหรับ same-origin)

ขั้นตอน:
1. สร้าง PostgreSQL แยกสำหรับ development, staging และ production
2. ใช้ migration role แยกจาก application role แล้วตรวจและ apply `database/migrations/001_initial_schema.sql`
3. กำหนด application DB role ให้มีเฉพาะสิทธิ์ที่ API ต้องใช้
4. ตั้ง Secrets ทั้งสองค่าใน Vercel เท่านั้น ห้ามใส่ใน HTML, JavaScript, localStorage หรือ Git
5. ตรวจ `/api/health` ให้รายงาน `status: ok`
6. เชื่อม MotorBoy Shop ด้วย server-side request เท่านั้น

**สำคัญ:** Vercel Production URL ที่มีอยู่เดิมเคยถูก deploy เป็น static mirror ด้วย Direct Upload การเพิ่ม API ใน GitHub branch นี้ยังไม่ทำให้ Production มี Backend จนกว่า Vercel Project จะเชื่อม Git branch/repository หรือ deploy ผ่าน Vercel CLI พร้อม Functions และ Environment Variables

## Local development and checks

ต้องใช้ Node.js 20+ และ PostgreSQL สำหรับทดสอบ API แบบครบวงจร

```bash
npm install
npm run check
npm test
npm run audit
```

Frontend app shell สามารถเปิดผ่าน local server ได้:

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

## Security boundaries and known limits

- Auth รุ่นแรกใช้ shared Bearer key ชุดเดียว ยังไม่ใช่ multi-tenant identity หรือ per-tool scoped credentials
- CORS ยอมรับ same-origin และ exact origins ที่กำหนดไว้เท่านั้น
- API response ใช้ `Cache-Control: no-store`; Service Worker ไม่ cache `/api/*`
- Knowledge writes เป็น Draft; ไม่มี auto-publish
- ยังไม่มี semantic embeddings, model provider, LINE OA, customer memory, ingestion pipeline หรือ background worker
- ยังไม่มี persistent rate limiter; ควรเพิ่มที่ API gateway/edge ก่อนเปิดให้ client จำนวนมาก
- Terminal และ Sandbox ในหน้าเว็บยังเป็น UI preview ไม่มี host shell หรือ container จริง

รายละเอียดเพิ่มเติม: `docs/backend-architecture.md` และ `docs/motorboy-shop-integration.md`

## Repository layout

```text
api/                         Vercel API routes
lib/api/                     Auth, CORS and PostgreSQL pool
database/migrations/         PostgreSQL schema migrations
tests/                       Node security unit tests
docs/                        Architecture and operational notes
assets/                      Static UI
index.html                   Console shell
sw.js                        Offline app-shell cache only
vercel.json                  Hosting and security headers
```
