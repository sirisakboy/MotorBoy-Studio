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
- แสดงสถานะ online/offline
- PWA app shell สำหรับใช้งานออฟไลน์
- Security headers และ CSP เมื่อ deploy ผ่าน Vercel

## สิ่งที่ยังเป็น UI preview

- **Terminal ไม่ใช่ shell ของเซิร์ฟเวอร์จริง** และไม่มีสิทธิ์รันคำสั่งบนเครื่อง
- Sandbox ยังเป็น profile preview ยังไม่ได้สร้าง container หรือ VM
- Repository เป็นข้อมูลตัวอย่าง ไม่ได้สร้างหรือเชื่อม Git remote จริง
- Shop AI Database ยังไม่ได้เชื่อมฐานข้อมูล, vector index, โมเดล AI หรือ LINE OA
- ข้อมูลที่เพิ่มจะอยู่ในเบราว์เซอร์นั้น ไม่ซิงก์ข้ามเครื่อง

การเชื่อม shell หรือ AI จริงต้องมี backend แยก พร้อม authentication, authorization, audit log, command allowlist และ network isolation ห้าม expose shell เปล่า ๆ ขึ้นอินเทอร์เน็ต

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
ai status                  สถานะ Shop AI catalog
core antix                 เปลี่ยนเป็น antiX-core
core tails                 เปลี่ยนเป็น TailsOS-core
core shop                  เปลี่ยนเป็น Shop-AI-Core
open <repository>          เปิดรายละเอียด
sandbox <repository>       เปิด safe sandbox profile
export                     ส่งออก catalog เป็น JSON
neofetch                   ข้อมูลระบบแบบย่อ
clear                      ล้างหน้าจอ
```

## โครงสร้างไฟล์

```text
index.html              หน้า Dashboard, dialogs และ terminal drawer
assets/styles.css       responsive UI และ cyber console theme
assets/app.js            catalog, filters, localStorage และ safe console
manifest.webmanifest    PWA metadata
sw.js                   offline app-shell cache
icons/icon.svg          ไอคอนแอป
vercel.json             static hosting config และ security headers
```

## Deploy เป็น online mirror

สามารถ deploy เป็น static site บน Vercel หรือ Cloudflare Pages ได้โดยไม่ต้องมี build step:

- Build command: เว้นว่าง
- Output directory: `.`
- Install command: เว้นว่าง

### Online mirror ที่ deploy แล้ว

- **Production URL:** https://motorboy-studio-console.vercel.app
- **Vercel project:** `motorboy-studio-console`
- **วิธี deploy:** Direct Upload จากไฟล์ local โดยไม่รวม `README.md`, `.git` และ `.github`
- **สถานะ:** Production `READY` และตรวจหน้าเว็บ, PWA assets และ security headers แล้ว

ควรถือว่า online deployment เป็น **mirror ของหน้าเว็บ** ไม่ใช่เซิร์ฟเวอร์ร้านหรือที่เก็บข้อมูลลับ ข้อมูลจริงและ backup ต้องอยู่ local/LAN และสำเนาที่เข้ารหัสเท่านั้น

## Backup ขั้นต่ำที่แนะนำ

- เก็บ Git bundle จาก repository จริงอย่างน้อย 2 ชุด
- เข้ารหัส backup ก่อนอัปโหลด cloud
- เก็บสำเนาออฟไลน์บน USB/SSD และหมุนเวียน
- สร้าง `SHA256SUMS` และทดสอบ restore เป็นประจำ
- อย่าเก็บ token, รหัสผ่าน, private key หรือข้อมูลลูกค้าใน `localStorage` ของหน้าเว็บนี้