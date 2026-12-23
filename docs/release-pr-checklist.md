# Release / PR Checklist (MotorBoy Studio — fix branch)

## 1. Gates ท้องถิ่น (ต้องเขียวก่อน PR)

```bash
npm run lint            # syntax walker
npm run lint:eslint     # ESLint errors = 0 (warnings ต้องไม่เพิ่ม)
npm run check:migrations
npm test                # serial; ห้ามปั้นกลับ concurrent
npm run build
node --test tests/server-boot.test.cjs
```

ปลายทางล่าสุดที่ยืนยันใน worktree นี้: tests **349+ ผ่าน**, ESLint **0 errors 0 warnings** หลังเก็บ dead code, migration OK, build OK.

## 2. ไฟล์และโครงสร้างสำคัญใหม่

| พื้นที่ | ไฟล์หลัก |
|---|---|
| Offline Isan TTS | `core/tts/pipeline.js`, `core/tts/isan-lexicon.js`, `core/tts/corpus-store.js`, `core/tts/routes.js`, `assets/rcmb-tts.js` |
| T2T Offline หลัก | `core/t2t-bot/interpreter.js`, `core/t2t-bot/routes.js`, `assets/t2t-offline.js` |
| Online สำรอง compare | `core/clarify/*`, `assets/clarify-compare.js` |
| Docs | `docs/isan-tts-feature.md`, `docs/t2t-offline-bot.md`, `docs/clarify-compare-mode.md`, `docs/dependency-audit.md` |

ทุก route ใหม่รวมใน consolidated `/api/catalog`; ไม่เพิ่ม Vercel function count.

## 3. Environment variables (Vercel Project Settings)

| Variable | จำเป็นเมื่อ | หมายเหตุ |
|---|---|---|
| `GEMINI_API_KEY` | ต้องการ expensive voice/chat/เทียบ | ไม่ตั้งได้: expensive รายงาน unavailable อย่างตรงไปตรงมา |
| `MOTORBOY_AGENT_API_TOKEN` (≥32 chars) | เปิด quota gate แบบมี credential | ไม่ตั้ง = fail-open local + IP rate limit |
| `CRON_SECRET` | Agent/study worker cron | Vercel Cron ต้องส่ง `x-cron-shared-secret` ตรงค่า |
| `OWNER_SESSION_SECRET` | Owner PIN sync session | ≥32 chars; AES-GCM cookie |
| `TRUST_FORWARDED_FOR` | หลังพร็อกซีที่ควบคุมเองเท่านั้น | ค่าเริ่มต้น `false` |
| `TTS_CORPUS_DIR` | override ที่เก็บ JSONL | default `data/tts-corpus/`; Vercel filesystem ephemeral — ย้าย durable store ก่อนพึ่งข้าม instance |

## 4. Post-deploy smoke (production URL)

- `GET /` 200
- `GET /api/tts/health` → `{dialect:"isan", offline:true}`
- `GET /api/t2t/health` → `{mode:"t2t-offline", online:false}`
- `GET /api/clarify/health` → adapters list
- `POST /api/t2t/interpret` ด้วยข้อความซ่อม → มี trace, slots, readiness
- `POST /api/tts/plan` → `provider:null`, `offline:true`
- Cron worker endpoints 401 เมื่อไม่มี secret; 200 เมื่อส่ง header ถูกต้อง

## 5. Privacy / data

- TTS corpus: ไม่รับฟิลด์เสียง; text เก็บเป็น SHA-256 เว้นแต่ consent + keep-text
- T2T offline: ไม่ส่งข้อความไป network; ปุ่มออนไลน์สำรองทำงานเฉพาะเมื่อกด
- CSP `connect-src 'self'` ครอบคลุม same-origin endpoints; ไม่เปิด wildcard

## 6. Rollback

- revert commit บน branch ก่อน redeploy; static shell และ cache name (`motorboy-studio-v37`) จะ invalidated เอง
- ไม่มี schema migration ผูกกับฟีเจอร์ใหม่นี้; JSONL corpus เป็น append-only และ gitignore
- ถ้า expensive adapter error หลังตั้ง key: ลบ key ชั่วคราว ระบบจะกลับเป็น local-only โดยไม่ crash

## 7. Backlog หลัง PR

1. ย้าย corpus/rate-limit ไป durable store (`docs/durable-rate-limit-and-jobs.md`)
2. ขยาย Isan lexicon และตาราง override เสียงจากรีวิว rating จริง
3. เพิ่ม cheap hosted model เป็นอะแดปเตอร์ที่สองแยกจาก expensive
4. Supabase TS typecheck (`docs/supabase-deploy-runbook.md`)
5. Frontend split slice แรกตาม `docs/frontend-modularization-plan.md`
