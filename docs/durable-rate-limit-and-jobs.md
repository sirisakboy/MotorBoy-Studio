# Durable Rate Limit และ Job Store — Design Note (Phase 2)

สถานะปัจจุบัน: rate limit buckets และ job leases เก็บในหน่วยความจำของ instance (`core/agent/http.js`, `core/integrations/rate-limit.js`, `api/mascot/chat.js`, `core/sandbox/*`). บน Vercel/Cloudflare หลาย instance และ cold ทำให้ (1) จำนวน request นับแยกกัน (2) อัตรารีเซ็ตเมื่อ instance เย็น (3) agent/study job lease ไม่ข้าม instance

เป้าหมาย: ทดแทน state ที่ต้องแชร์ได้โดยไม่เพิ่มค่าใช้จ่าย และยัง fallback ได้เมื่อ store ไม่พร้อม

## 1. ความต้องการ

| ข้อมูล | TTL | ความถี่เขียน | ทางเลือกที่เสนอ |
|---|---|---|---|
| Rate-limit counter ต่อ token/IP | 60–600 วินาที | สูง (ทุก request) | Upstash Redis (`INCR` + `EXPIRE`) หรือ Supabase row `(key, count, reset_at)` |
| Agent job lease/heartbeat | 240–900 วินาที | ปานกลาง | Supabase table `agent_jobs` (migration 0002 มีโครงแล้ว) |
| Study source claim/lease | 240 วินาที | ปานกลาง | Supabase table `study_sources` (migration 0004/0005) |
| Mascot/AI quota daily budget | 24 ชั่วโมง | ต่ำ–ปานกลาง | Supabase row ต่อ actor/วัน |

## 2. รูปแบบ architecture

```
HTTP handler
  └─ quota/rate policy layer (core/integrations/quota-store.js ใหม่)
       ├─ สำเร็จ: durable store (Redis/Supabase)
       └─ ล้มเหลว: in-memory fallback + log warning (never open-unlimited;
                    จำกัดด้วย local ceiling เดิม)
```

หลักการ:
1. ทุก store adapter implement interface เดียว: `increment(key, windowMs, limit)`, `claim(scope, owner, leaseMs)`, `heartbeat(id)`, `release(id, status)`
2. local memory เป็น fallback เท่านั้น ไม่ใช่แหล่งความจริงเมื่อ store ตั้งค่า
3. key ต้องผ่าน hash SHA-256 (ไม่เก็บ raw IP/token ใน key)
4. ทน partition ได้: store timeout 800ms แล้ว fallback; ไม่ block request นาน
5. ทดสอบด้วย fake adapter ก่อนต่อบัญชีจริง (มี pattern เดียวกับ test ปัจจุบัน)

## 3. Migration ตัวอย่าง (Supabase)

```sql
create table if not exists public.api_rate_counters (
  key_hash text primary key,
  count integer not null default 1,
  reset_at timestamptz not default now() + interval '60 seconds'
);
create index if not exists idx_rate_reset on public.api_rate_counters (reset_at);
```

ลบแถวหมดอายุผ่าน cron/statement; ไม่ควรให้ request path ทำ cleanup ใหญ่

## 4. ขั้นการทำต่อ (ไม่ผูกกับโค้ดในเฟสนี้)

1. `core/integrations/quota-store.js` adapter interface + in-memory adapter (เขียน unit test)
2. Supabase adapter ใช้ client ที่มี (`core/integrations/store.js`) + migration ใหม่ `0011_rate_counters.sql`
3. เปลี่ยน 3 จุดที่ใช้ Map buckets ปัจจุบันทีละจุด (integrations → mascot → agent worker)
4. พิสูจน์บน staging: สอง instance คู่กัน แล้วทดสอบ 429 ร่วมกัน
5. เก็บ local dev: เมื่อไม่มี `SUPABASE_URL` ใช้ memory adapter ตามเดิม

## 5. ปฏิเสธทางเลือกที่ไม่เหมาะตอนนี้

- ไม่ใช่ database transaction ทุก request สำหรับ rate counter (latency/cost สูงเกิน)
- ไม่ฝัง IP/token ดิบใน Redis key
- ไม่ลบ in-memory fallback จนกว่า staging จะผ่าน 1 สัปดาห์
