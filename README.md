# MotorBoy Studio — Shop Server Console

หน้าเว็บ **local-first repository และ shop server command center** สำหรับแยกงาน 3 หมวดหมู่หลัก:

1. **Workshop Operations** — งานอู่ซ่อมรถ, เปิดงานซ่อม, ECU diagnostics และประวัติลูกค้า
2. **Developer Lab** — เว็บแอป, API และเครื่องมือสำหรับนักพัฒนา
3. **Shop AI Database** — ฐานข้อมูลความรู้ สต็อก หน่วยความจำลูกค้า และ AI agent ของร้าน

หน้าตาเป็น static web app/PWA ไม่มี framework และไม่มี dependency ภายนอก เปิดผ่าน LAN ได้โดยไม่ต้องต่ออินเทอร์เน็ต

## สิ่งที่ใช้งานได้จริงในเวอร์ชันนี้

- หน้า Dashboard และ workspace 3 หมวดหมู่
- ค้นหา กรอง และเรียง repository
- เพิ่ม repository metadata ลง `localStorage`
- Export metadata/catalog เป็น JSON
- สลับ Core profile: `antiX-core`, `TailsOS-core`, `Shop-AI-Core`
- Terminal Console แบบ safe command mode
- **Shop AI Database จริงบน IndexedDB:** เพิ่ม/แก้ไข/ลบ/ค้นหา สินค้า บริการ นโยบาย และ Customer Memory
- ค้นคืนความรู้ผ่าน Terminal ด้วย `ai search <คำค้น>`
- Import/Export Shop AI Database เป็น JSON พร้อมคำเตือนข้อมูลลูกค้า
- Sandbox Tools 6 ตัวที่รันได้จริงในเบราว์เซอร์: DTC Lookup, VIN Inspector, JSON Workbench, Text Encoder, SHA-256 Checksum และ Catalog Health
- แสดงสถานะ online/offline
- PWA app shell สำหรับใช้งานออฟไลน์
- Security headers และ CSP เมื่อ deploy ผ่าน Vercel

## Deployment Runtime Inventory

- Read-only endpoint: `/api/runtime-inventory`
- ตรวจเฉพาะ Node.js Serverless Function runtime ที่กำลังให้บริการ request
- รายงาน provider แบบกว้าง, Node.js major version, platform และ architecture
- ไม่อ่าน Environment Variables, secrets, filesystem, shell หรือรายการ binary บน Host
- ไม่รันคำสั่ง, ไม่ติดตั้งแพ็กเกจ และไม่เปิดช่องทาง execute code
- USB/Serial/TTL/K-Line/FTDI/CH340 ไม่สามารถเข้าถึงผ่าน Cloud Function นี้
- ผลตรวจ Runtime ของ Function ไม่ใช่หลักฐานว่าเครื่องมือ CLI ถูกติดตั้งบน Host

## Agent Runtime และ Durable Execution

- Server-side Agent Runtime รองรับโมเดลผ่าน Vercel AI Gateway/OIDC หรือ OpenAI-compatible provider
- Durable job queue บน Supabase Postgres พร้อม atomic lease, retry/backoff, idempotency และ approval gate
- Tool Execution Bridge อนุญาตเฉพาะ read-only tools 6 ตัวจาก allowlist; โมเดลสั่ง shell หรือเครื่องมืออื่นเองไม่ได้
- บันทึกผลลัพธ์, tool trace และ audit events ลงฐานข้อมูลหลังการทำงาน
- API หลัก: `/api/agent/status`, `/api/agent/run`, `/api/agent/jobs`, `/api/agent/worker`
- รายละเอียดสถาปัตยกรรมและการตั้งค่า: [docs/agent-runtime.md](docs/agent-runtime.md)

## ขอบเขตที่ยังไม่ใช่ production executor

- **Terminal ไม่ใช่ shell ของเซิร์ฟเวอร์จริง** และไม่มีสิทธิ์รันคำสั่งบนเครื่อง
- Browser Sandbox Tools รันใน browser เท่านั้น ยังไม่มี container/VM และไม่เห็น filesystem ของโฮสต์
- Codespaces, Cloudflare และ Vercel Sandbox ถูกปิดหลัง probe ไม่ผ่าน; เฉพาะ `browser-local` ที่เปิดใช้งาน
- DTC dictionary เป็นข้อมูลเริ่มต้น ไม่ใช่ฐานข้อมูล OEM ครบถ้วน; VIN เป็น structural decode ไม่ใช่ประวัติรถจากหน่วยงานภายนอก
- Shop AI Database เป็น **local IndexedDB + keyword search** ยังไม่ได้เชื่อม vector index หรือ backend ร้าน; ข้อมูลไม่ซิงก์ข้ามเครื่อง
- Repository เป็นข้อมูลตัวอย่าง ไม่ได้สร้างหรือเชื่อม Git remote จริง
- Agent Tools ปัจจุบันเป็น read-only; งานที่เปลี่ยนข้อมูลต้องผ่าน approval gate ก่อนขยายเครื่องมือในอนาคต
- Rate limit ปัจจุบันเป็นราย serverless instance; ต้องเพิ่ม distributed limiter ก่อนเปิดให้ผู้ใช้จำนวนมาก

ห้าม expose shell เปล่า ๆ ขึ้นอินเทอร์เน็ต การรันคำสั่งบน host ต้องมี executor แยกพร้อม authentication, authorization, audit log, allowlist, quota และ network isolation

## รันในเครื่องหรือเครือข่าย LAN

ต้องมี Python 3:

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

เปิดที่เครื่อง:

```text
http://localhost:8080
```

เปิดจากอุปกรณ์อื่นใน LAN:

```text
http://IP-ของเครื่องเซิร์ฟเวอร์:8080
```

เว็บทั้งหมดโหลดจาก LAN ได้แม้อินเทอร์เน็ตหลุด แต่ Service Worker/PWA ต้องใช้ `localhost` หรือ HTTPS ตามกติกาของเบราว์เซอร์

## Terminal commands

```text
help                       ดูคำสั่งทั้งหมด
status                     สถานะโหนด เครือข่าย และ catalog
repos                      แสดง repository
categories                 แสดง 3 หมวดหมู่หลัก
ai status                  สถานะ Shop AI Database
ai search <คำค้น>          ค้นความรู้ในเครื่อง
ai add                     เปิดฟอร์มเพิ่มความรู้
core antix                 เปลี่ยนเป็น antiX-core
core tails                 เปลี่ยนเป็น TailsOS-core
core shop                  เปลี่ยนเป็น Shop-AI-Core
open <repository>          เปิดรายละเอียด
sandbox <repository>       เปิด safe sandbox profile
tools                      แสดงเครื่องมือที่รันได้ใน browser sandbox
tool <id>                  เปิด dtc, vin, json, base64, hash หรือ catalog
export                     ส่งออก catalog เป็น JSON
neofetch                   ข้อมูลระบบแบบย่อ
clear                      ล้างหน้าจอ
```

## ทดสอบการทำงาน

ใช้ Node.js 20 ขึ้นไป:

```bash
npm ci
npm test
```

ชุดทดสอบใช้ JSDOM และ `fake-indexeddb` จำลองเบราว์เซอร์ ตรวจการค้นหา/กรอง/เรียง repository, เพิ่มข้อมูลลง localStorage, CRUD และ Import ของ Shop AI Database บน IndexedDB, ค้นผ่าน `ai search`, เปิดรายละเอียด, สลับ Core, safe console, PWA และ Sandbox Tools ทั้ง 6 ตัว รวมถึง SHA-256 ที่เทียบกับค่ามาตรฐาน

## โครงสร้างไฟล์

```text
index.html              หน้า Dashboard, dialogs และ terminal drawer
assets/styles.css       responsive UI และ cyber console theme
assets/app.js            catalog, filters, localStorage และ safe console
manifest.webmanifest    PWA metadata
sw.js                   offline app-shell cache
icons/icon.svg          ไอคอนแอป
api/agent/              serverless Agent Runtime, jobs และ worker
core/agent/             provider, runtime, tool bridge และ durable store
core/sandbox/           sandbox policy/router/quota guardrails
migrations/             Supabase/Postgres durable queue schema
vercel.json             security headers และ scheduled worker
```

## Deploy เป็น online mirror

สามารถ deploy เป็น static site บน Vercel หรือ Cloudflare Pages ได้โดยไม่ต้องมี build step:

- Build command: เว้นว่าง
- Output directory: `.`
- Install command: เว้นว่าง

### Online mirror ที่ deploy แล้ว

- **Production URL:** https://motorboy-studio-console.vercel.app
- **Vercel project:** `motorboy-studio-console`
- **วิธี deploy:** เชื่อม GitHub repository `sirisakboy/MotorBoy-Studio` กับ Vercel
- **Production branch:** `main` — push แล้ว auto deploy; branch/PR อื่นสร้าง preview deployment
- **สถานะ:** Production `READY` และตรวจหน้าเว็บ, PWA assets และ security headers แล้ว

ควรถือว่า online deployment เป็น **mirror ของหน้าเว็บ** ไม่ใช่เซิร์ฟเวอร์ร้านหรือที่เก็บข้อมูลลับ ข้อมูลจริงและ backup ต้องอยู่ local/LAN และสำเนาที่เข้ารหัสเท่านั้น

## Backup ขั้นต่ำที่แนะนำ

- เก็บ Git bundle จาก repository จริงอย่างน้อย 2 ชุด
- เข้ารหัส backup ก่อนอัปโหลด cloud
- เก็บสำเนาออฟไลน์บน USB/SSD และหมุนเวียน
- สร้าง `SHA256SUMS` และทดสอบ restore เป็นประจำ
- อย่าเก็บ token, รหัสผ่าน, private key หรือข้อมูลลูกค้าใน `localStorage` ของหน้าเว็บนี้