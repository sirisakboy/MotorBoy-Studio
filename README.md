# MotorBoy Studio — Shop Server Console

หน้าเว็บ **local-first workshop และ shop server command center** สำหรับแยกงาน 3 หมวดหมู่หลัก พร้อม Repository Vault ที่แยก Git provider (source of truth) ออกจาก Dropbox archive storage:

1. **Workshop Operations** — งานอู่ซ่อมรถ, เปิดงานซ่อม, ECU diagnostics และประวัติลูกค้า
2. **Developer Lab** — เว็บแอป, API และเครื่องมือสำหรับนักพัฒนา
3. **Shop AI Database** — ฐานข้อมูลความรู้ สต็อก หน่วยความจำลูกค้า และ AI agent ของร้าน

หน้าตาเป็น static web app/PWA สไตล์ neon open-world garage พร้อมภาพ MotorBoy ไม่มี framework หรือ build step ฝั่งเบราว์เซอร์ เปิดผ่าน LAN ได้โดยไม่ต้องต่ออินเทอร์เน็ต ส่วน Serverless API ใช้ dependency ที่ประกาศใน `package.json`

## Runtime requirement

ใช้ **Node.js 24.12.0 หรือใหม่กว่า** ทั้ง development, CI และ deployment ตาม `engines` ใน `package.json` และ `.nvmrc`

## สิ่งที่ใช้งานได้จริงในเวอร์ชันนี้

- หน้า Dashboard และ workspace 3 หมวดหมู่
- **Role-based workspace shell:** สลับ All / Owner / Technician / Developer / AI Operator เพื่อกรองเมนูและส่วนงาน พร้อม Theme packs Neon / Daylight / Pro / High Contrast และจดจำค่าที่เลือกในเบราว์เซอร์
- **Production Command Palette:** เปิดด้วย `⌘K` / `Ctrl+K` หรือ `/` ค้นหา sections, Registry tools, Terminal, Repository search, ความรู้ร้าน และคำสั่งสลับ Role/Theme พร้อม recent commands และการใช้งานด้วย keyboard
- Repository Vault อ่าน repository metadata จริงจาก GitHub/GitLab OAuth เมื่อเชื่อมต่อแล้ว; ไม่เติม seed/sample ให้เป็นรายการจริง
- Dropbox App Folder แยกจาก Git provider สำหรับดูไฟล์และอัปโหลด archive ที่ผู้ใช้เลือกเองไป `Repository Vault/Incoming`
- ไม่มี automatic Git-to-Dropbox sync หรือการอ้าง mirror; Dropbox integration จะแสดง `NOT CONFIGURED` จนกว่าจะใส่ server-side credentials และยืนยันบัญชีเจ้าของ
- Vercel ทำหน้าที่ proxy request แบบ chunked ในหน่วยความจำเท่านั้น ไม่เก็บ repository files; ไม่ใช้ Vercel Blob/Filesystem เป็นที่เก็บ archive
- local sample catalog ที่เหลือใช้เฉพาะเครื่องมือ Catalog Health/Terminal และไม่ถูกนับหรือแสดงเป็น live Git repository
- GitHub/GitLab OAuth routes และ callbacks วิ่งผ่าน consolidated `/api/catalog` handler บน Vercel; OAuth session เป็น AES-256-GCM encrypted HttpOnly cookie เพื่อไม่พึ่ง in-memory state ข้าม serverless instances
- Export metadata/catalog เป็น JSON
- สลับ Core profile: `antiX-core`, `TailsOS-core`, `Shop-AI-Core`
- Terminal Console แบบ safe command mode
- **Shop AI Database จริงบน IndexedDB:** เพิ่ม/แก้ไข/ลบ/ค้นหา สินค้า บริการ นโยบาย และ Customer Memory
- ค้นคืนความรู้ผ่าน Terminal ด้วย `ai search <คำค้น>`
- Import/Export Shop AI Database เป็น JSON พร้อมคำเตือนข้อมูลลูกค้า
- Browser Sandbox Tools 6 ตัวที่รันได้จริง: DTC Lookup, VIN Inspector, JSON Workbench, Text Encoder, SHA-256 Checksum และ Catalog Health
- Tool Registry เปิดใช้เพิ่ม 3 รายการตาม runtime ที่มีจริง: Knowledge Retriever (IndexedDB), JavaScript และ TypeScript บน QuickJS WebAssembly isolate
- Tool Registry มี 31 รายการ: 9 รายการหลักเรียกใช้ได้ตาม runtime (Browser 6, IndexedDB Knowledge Retriever และ JavaScript/TypeScript เมื่อ Serverless API พร้อม) และอีก 6 รายการเป็น Browser Hardware Tools ที่จะ AVAILABLE เมื่อ WebUSB/Web Serial/Web Bluetooth ใช้ได้จริง; รายการที่ไม่รองรับยังคง fail-closed
- Browser Hardware Tools: USB Device Inspector, Serial Port, TTL, FTDI, CH340 และ Bluetooth เปิดผ่าน device chooser ของเบราว์เซอร์เท่านั้น
- แสดงสถานะ online/offline
- PWA app shell สำหรับใช้งานออฟไลน์
- Security headers และ CSP เมื่อ deploy ผ่าน Vercel
- **AI endpoint authentication (fail-open local mode):** เมื่อตั้ง `MOTORBOY_AGENT_API_TOKEN` (>=32 อักขระ) Gemini quota endpoints (`/api/gemini/creative`, `/dev-tool`, `/eval`, `/news-digest`, `/voice-turn`) และ `/api/mascot/chat` ต้องแนบ `Authorization: Bearer <token>`; หากไม่ตั้งค่าระบบจะทำงานแบบ local-open ควบคุมด้วย IP rate limit เท่านั้น; `/api/gemini/health` และ `/api/mascot/health` ยัง public และไม่เปิดเผย secrets
- **Consolidated supplemental routes:** Owner PIN sync, K-Line, Gemini, Crypto และ News routes ถูก forward ผ่าน `/api/catalog` บน Vercel โดยไม่เพิ่มจำนวน serverless functions
- **Honest Owner Sync status:** บน Vercel API รายงาน persistence เป็น `ephemeral-serverless-file` และ `durable: false`; ยังต้องย้ายไป durable database ก่อนพึ่ง cross-session sync
- **MotorBoy Studio AI / RCMB Mascot** จาก `sirisakboy/motorboy-shop` ผ่าน `/api/mascot/chat` พร้อมแผนกคำถาม, SSE streaming, คลังความรู้ร้าน และภาษาอีสานเป็นค่าเริ่มต้นถาวรทั้ง cloud และ Local-0.1; คงศัพท์เทคนิคและตัวเลขตามมาตรฐาน
- **RCMB Isan TTS (offline, `/api/tts/*`):** วิเคราะห์คำสั่งอีสานแบบ ultrathink ในเครื่อง ใช้ SpeechSynthesis ไม่ใช้ token โมเดล; เก็บคู่ข้อความ–แผนเสียงแบบ metadata-only ต้องยินยอมก่อน บันทึกไม่มีไฟล์เสียง (ดู `docs/isan-tts-feature.md`)
- **T2T Bot Offline (`/api/t2t/*`) เป็นเส้นทางหลัก:** ตีความข้อความสั่น/ไม่เป็นทางการด้วย local rule engine ระดับ `fast` / `standard` / `ultrathink` พร้อม slot, คำถามกลับ และคำตอบระมัดระวัง; โหมด Clarify-Then-Compare (`/api/clarify/*`) เป็นทางสำรองสำหรับเทียบ cheap-local กับ expensive adapter เมื่อมี key (ดู `docs/t2t-offline-bot.md`, `docs/clarify-compare-mode.md`)
- **AI Model Lab** เทรน Naive Bayes intent classifier และ Ridge finance/revenue forecaster จริงในเบราว์เซอร์ พร้อม dataset CRUD, Import/Export, validation, ทดสอบทำนาย, paper backtest และ model history โดยไม่ส่งข้อมูลเทรนออกนอกเครื่อง
- **RCMB Media Studio — ปิดใช้งานในชุด build ปัจจุบัน:** ส่วน interface ถูกซ่อนด้วย attribute `hidden` เพราะ logic module ยังไม่ถูกส่งมอบใน repo นี้ จะคืนกลับเมื่อนำ source + tests มาครบ
- **Video Teacher** เปิดวิดีโอในเครื่อง เก็บเฟรมตาม label และเทรน visual centroid classifier จาก color/texture features 56 ค่า พร้อม LOOCV และจำแนกเฟรมปัจจุบัน
- **Grid Runner (browser Q-learning)** ฝึก agent ด้วย tabular Q-learning ในเบราว์เซอร์ (episodes, greedy play, Export Q-table); ส่วน Server Auto Curriculum worker และ LLM Game Coach panel ยังปิดไว้จนกว่า source module จะถูกส่งมอบครบ
- **Market Data Connectors** แบบ read-only สำหรับ CoinGecko, Binance, Alpha Vantage และ Twelve Data ผ่าน fixed-host server allowlist; ไม่มี order/payment/trading endpoint
- **MCP Server จริงแบบ read-only** ที่ `/api/mcp` และ health ที่ `/api/mcp/health` พร้อม `initialize`, `ping`, `tools/list`, `tools/call`, `prompts/list`, `prompts/get` และ resources โดยเมนู skill 849 รายการมาจาก Git ผ่าน Supabase
- **Plugin Inventory** ที่ `/api/plugins` แยก Built-in extension ออกจาก External plugin; ยังไม่มี external plugin runtime และไม่โหลดโค้ดปลั๊กอินภายนอก

## Repository Vault · Git providers และ Dropbox

- กำหนด GitHub OAuth callback เป็น `/auth/callback` และ GitLab callback เป็น `/auth/gitlab/callback` บน origin ที่ใช้งานจริง
- ตั้ง `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET` และ `APP_URL` (origin canonical; สำหรับ Preview ให้กำหนด `APP_URL` ตาม environment หรือปล่อยว่าง)
- GitHub scope ใช้ `read:user repo` เพื่อให้ provider ส่งรายการ private repositories ได้; `repo` เป็น classic OAuth scope ที่ให้สิทธิ์กว้างกว่าการอ่าน และ issue creation ถูกแยกเป็น endpoint ที่ต้องยืนยัน Origin และ `confirmed: true` ก่อนเขียน
- GitLab ขอ `read_api read_user`; access/refresh token ถูกเก็บเฉพาะใน AES-GCM encrypted, HttpOnly, SameSite=Lax cookie (session สูงสุด 12 ชั่วโมง); refresh token จะถูกหมุนและบันทึกใหม่เมื่อ access token ใกล้หมดอายุ โดย token ไม่อยู่ใน localStorage หรือ response body
- OAuth callback ใช้ external same-origin script เพื่อให้เข้ากับ CSP และ COOP `same-origin-allow-popups`; ค่า OAuth client secret ต้องตั้งใน environment ของ server เท่านั้น ห้าม commit หรือส่งในแชต
- Dropbox credentials (`DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN`) อยู่ server-side; ตรวจรายการและ upload ต้องผ่าน Firebase owner token ที่ตรวจด้วย `FIREBASE_ADMIN_PROJECT_ID` และ `MOTORBOY_FIREBASE_OWNER_EMAIL`
- Vercel rewrite ส่ง `/api/dropbox`, `/api/auth/*`, `/api/git/*` และ OAuth callbacks ไป handler ที่มีอยู่โดยไม่เพิ่มจำนวน Serverless Functions เกิน Hobby limit

## MotorBoy Studio AI / RCMB Mascot

ส่วน **MotorBoy Studio AI** รวม backend มาสคอตจาก `sirisakboy/motorboy-shop` เข้ากับ Studio โดยตรง ไม่ได้ฝังหน้าเว็บของอีกระบบไว้:

- **API:** `POST /api/mascot/chat` ตอบเป็น SSE และ `GET /api/mascot/health` รายงาน source/commit, ชั้น AI ที่ตั้งค่าไว้ และ offline readiness
- **Source ที่บันทึกไว้:** upstream commit `be3a6c0e215b6242619cc39c641585433c2cdfab` ใน `vendor/motorboy-shop/SOURCE.json`; รัน `npm run build:mascot` เพื่อ bundle ใหม่หลังทบทวนการเปลี่ยนแปลงจากต้นทาง
- **AI cascade:** Gemini ฝั่งเซิร์ฟเวอร์เมื่อตั้ง `GEMINI_API_KEY` → Public AI เมื่อแผนกและสภาพเครือข่ายอนุญาต → Local-0.1 (`offline-isan`) เสมอ ชั้น Cloudflare Workers AI ของต้นทางไม่ได้ถูกอ้างว่าทำงานบน Vercel
- **Privacy:** เมื่อหลุดไปยังชั้น Public AI คำถามและบริบทที่จำเป็นอาจถูกส่งออกนอกเครื่อง ดังนั้น UI เตือนไม่ให้ใส่ข้อมูลลับ/ข้อมูลลูกค้าระบุตัวตน ปิดชั้นนี้ได้ด้วย `MOTORBOY_MASCOT_DISABLE_PUBLIC_AI=1` โดยไม่กระทบ Local-0.1
- **Department router:** แยกงานเงิน/ประเมินราคา, vision, EV, ความรู้ร้าน และช่างคุย โดยใช้กติกาจาก backend ต้นทาง
- **RCMB Brand Core v1:** ใช้ adapter `motorboy-studio` จาก `brand/rcmb/brand-core.v1.json`; health แสดง profile, server เติมบริบทแบรนด์ให้ chat และ UI ใช้ 12 pose แบบโปร่งใสที่ปรับเป็น WebP สำหรับออฟไลน์ · core ยังระบุสถานะ draft และไม่ใช่ระบบอนุญาตสิทธิ์
- **Reusable RCMB presentation SDK:** `assets/rcmb-brand.js` แยก state hooks แบบไม่ผูกกับ DOM ของ Studio, chat, storage หรือ network; `npm run --silent rcmb:adapter -- <appId>` ส่งออก adapter JSON สำหรับแต่ละแอป
- **RCMB language:** Studio uses conversational Isan as its persistent default across cloud and offline replies; see [docs/rcmb-language-policy.md](docs/rcmb-language-policy.md) for the writing rules and source limits
- **State safety:** pose `processing` ต้องมี operation ID จาก host; pose `success` ต้องมีผลสำเร็จที่ยืนยันแล้ว · คำตอบ AI อย่างเดียวไม่ทำให้แสดงว่างานสำเร็จ
- **Knowledge grounding:** ส่งเฉพาะบันทึกที่เกี่ยวข้องจาก Shop AI Database (IndexedDB) เป็น `storeContext.centralKnowledge` พร้อมจำนวนสต็อกและรายการสต็อกต่ำ ไม่ส่งฐานข้อมูลทั้งหมด
- **Offline:** ถ้าเบราว์เซอร์เรียก serverless API ไม่ได้และไม่มี HTTP response จะใช้ Local-0.1 ชุดเดียวกับ upstream ในเครื่อง แต่ HTTP 429/413/5xx จะแสดงข้อผิดพลาดจริง ไม่แปลงเป็นคำตอบ AI
- **ภาพ:** JPEG/PNG/WebP ไม่เกิน 2 MB และย่อภาพฝั่งเบราว์เซอร์ก่อนส่ง หากชั้น vision ไม่พร้อม backend จะแจ้งว่าไม่ได้วิเคราะห์ภาพ ไม่สร้างผลวิเคราะห์ปลอม
- **Action blocks:** `create_job`, `create_invoice`, `update_stock`, `schedule_calendar` และอื่น ๆ เป็นเพียงข้อเสนอที่ parse แล้วแสดงเป็น JSON ให้ช่างยืนยัน Studio ยังไม่มี API เขียนงาน/บิล/สต็อก จึงไม่มีการอ้างว่าบันทึกหรือรัน action แล้ว
- **ข้อจำกัด:** rate limit เป็นราย serverless instance, เสียง/วิดีโอ/Workers AI binding/D1 quota ยังไม่ถูกเปิดบน adapter นี้ และ Local-0.1 ใช้ฐานราคาบิลต้นทาง ไม่ใช่การประเมินราคารถคันจริง

ตั้งค่า optional ผ่าน `.env.example` และอย่าใส่ `GEMINI_API_KEY` หรือ `POLLINATIONS_API_KEY` ในไฟล์ browser

คู่มือ reuse RCMB ในโปรเจกต์อื่น: [docs/rcmb-integration.md](docs/rcmb-integration.md) — แนะนำให้คัดลอก presentation SDK + assets และใช้ adapter ของแต่ละแอป; chat API ยังเป็น same-origin ของ Studio และไม่มี public CDN/CORS contract

## Deployment Runtime Inventory

- Read-only endpoint: `/api/runtime-inventory`
- ตรวจเฉพาะ Node.js Serverless Function runtime ที่กำลังให้บริการ request
- รายงาน provider แบบกว้าง, Node.js major version, platform และ architecture
- ไม่อ่าน Environment Variables, secrets, filesystem, shell หรือรายการ binary บน Host
- รายงาน QuickJS WebAssembly และ Sucrase ที่ใช้กับ allowlisted JavaScript/TypeScript execution
- ไม่รันคำสั่ง host, ไม่ติดตั้งแพ็กเกจ และไม่อนุญาต arbitrary command execution
- USB/Serial/TTL/K-Line/FTDI/CH340 ไม่สามารถเข้าถึงผ่าน Cloud Function นี้
- ผลตรวจ Runtime ของ Function ไม่ใช่หลักฐานว่าเครื่องมือ CLI ถูกติดตั้งบน Host

## Browser Hardware Tools

ใช้ Chromium-based browser ที่เปิดเผย WebUSB, Web Serial และ Web Bluetooth ผ่าน HTTPS หรือ localhost เท่านั้น เครื่องมือจะแสดง `UNAVAILABLE` หาก API, สิทธิ์, อุปกรณ์ หรือไดรเวอร์ไม่พร้อม:

1. เปิด **Tool Registry** แล้วเลือก USB Device Inspector, Serial Port/TTL/FTDI/CH340 หรือ Bluetooth
2. กด **Select device / connect** และเลือกอุปกรณ์ใน browser chooser ทุกครั้ง
3. USB อ่าน descriptor เท่านั้น ไม่ claim interface หรือ control transfer; Serial เปิดอ่านข้อมูลเท่านั้น ไม่ transmit/เขียน ECU/แฟลช; Bluetooth อ่าน GATT metadata มาตรฐานแล้ว disconnect

การเปิด API ไม่ได้รับประกันว่ามีอุปกรณ์จริงต่ออยู่ และยังไม่มีการทดสอบกับ hardware จริงใน sandbox นี้ K-Line, Wi-Fi, FTP, SSH, ADB และ VM ยังไม่ถูกเปิดใช้งาน Vercel Permissions-Policy อนุญาตเฉพาะ `usb=(self)`, `serial=(self)` และ `bluetooth=(self)` โดยไม่เปิด camera, microphone, geolocation หรือ payment

## Agent Runtime และ Durable Execution

- Server-side Agent Runtime รองรับโมเดลผ่าน Vercel AI Gateway/OIDC หรือ OpenAI-compatible provider
- Durable job queue บน Supabase Postgres พร้อม atomic lease, retry/backoff, idempotency และ approval gate
- Tool Execution Bridge อนุญาตเฉพาะ read-only/local-compute tools 8 ตัวจาก allowlist; โมเดลสั่ง shell หรือเครื่องมืออื่นเองไม่ได้
- JavaScript รันใน QuickJS isolate (500 ms / 16 MB); TypeScript ตัด type ด้วย Sucrase แล้วรันแบบเดียวกัน โดยไม่ type-check และไม่ resolve modules
- Public code endpoint รับเฉพาะ `POST /api/tools/execute` สำหรับสองเครื่องมือนี้ พร้อม body/rate limits และ no-store response
- บันทึกผลลัพธ์, tool trace และ audit events ลงฐานข้อมูลหลังการทำงาน
- API หลัก: `/api/agent/status`, `/api/agent/run`, `/api/agent/jobs`, `/api/agent/worker`
- รายละเอียดสถาปัตยกรรมและการตั้งค่า: [docs/agent-runtime.md](docs/agent-runtime.md)

## External Integration API v1 และ private file delivery

มี API กลาง `/api/v1` สำหรับ browser และ server-to-server ที่ใช้ bearer token แบบแบ่ง scopes, CORS allowlist แบบระบุ origin, Supabase persistence/audit/rate limits และ signed URL สำหรับไฟล์ private (ไม่มี public write หรือ public bucket) ดู [OpenAPI](docs/api-v1.openapi.json) และ [คู่มือตั้งค่า/ตัวอย่าง client](docs/external-api.md). Honda ROM READ, DTC CLEAR, ECU WRITE/FLASH และ ROM WRITE ยังคงปิด

ข้อกำหนดความปลอดภัย/จัดเก็บสำหรับ ECU scan Honda: [Honda diagnostic scan requirements](docs/honda-diagnostic-scan-storage.md) — Web Serial ปัจจุบันยังไม่ใช่ Bluetooth transport; cloud SAVE ต้องใช้ private storage และ scopes แยก พร้อม consent สำหรับข้อมูลรถลูกค้า

แบบออกแบบสำหรับนำ API ไปใช้ร่วมกับเว็บไซต์อื่น เพิ่ม record history, cloud backup/restore และ offline sync: [MotorBoy shared cloud architecture](docs/cloud-integration-architecture.md) — เป็นข้อเสนอเท่านั้น ยังไม่ได้ provision หรือทดสอบบริการ cloud ภายนอก

## AI Model Lab, MCP และ Plugins

### Browser-local training

**AI Model Lab** เป็นตัวเทรนข้อความสำหรับจัด intent ของคำถามหน้าร้าน ใช้ Naive Bayes + token features (คำอังกฤษและ character n-gram ภาษาไทย) รันทั้งหมดในเบราว์เซอร์:

- เพิ่ม/ลบตัวอย่าง, โหลดข้อมูลเริ่มต้น, ล้าง dataset, Import/Export dataset เป็น JSON
- เทรนและประเมินด้วย Leave-one-out cross-validation เมื่อข้อมูลพอ; ถ้าข้อมูลน้อยจะแสดงว่าไม่มีชุดประเมิน ไม่สร้างตัวเลขความแม่นยำปลอม
- ทดสอบคำถามใหม่พร้อม probability, เก็บโมเดลและประวัติการเทรนใน `localStorage`, Import/Export model JSON
- แสดงคำเตือนเมื่อโมเดลถูกเทรนจาก dataset คนละชุดกับข้อมูลปัจจุบัน
- นี่คือ **intent classifier ไม่ใช่การ fine-tune LLM** และไม่มี GPU/training backend; งาน LLM fine-tune ต้องมี provider/runtime ภายนอกที่ตรวจสอบแยกต่างหาก
- ไฟล์ dataset/model อาจมีข้อมูลหรือ token ที่เรียนรู้จากข้อความร้าน ต้องเก็บไฟล์เหมือนข้อมูลภายใน

### Finance & Revenue model

โมเดลที่สองใช้ **Ridge Regression** บน lag/momentum/volatility features สำหรับอนุกรมเวลาแบบรายวัน:

- ใช้กับราคาตลาด, ยอดขาย, รายรับ หรือค่าตัวเลขอนุกรมเวลาอื่นได้; CSV รองรับ `date,value`, `timestamp,close` และชื่อคอลัมน์ revenue/sales
- API connectors: **CoinGecko** และ **Binance** เป็น public endpoint; **Alpha Vantage** และ **Twelve Data** ต้องตั้ง server-side API key ใน `ALPHAVANTAGE_API_KEY` หรือ `TWELVEDATA_API_KEY`
- Browser ส่งเฉพาะ provider/symbol/ช่วงวันไปยัง same-origin `/api/market-data`; server เลือก host/path เองจาก allowlist ไม่รับ arbitrary URL และไม่ส่ง API key กลับ browser
- เทรนด้วย 75% แรก, ทดสอบ walk-forward บน 25% หลัง และรายงาน MAE, RMSE, directional accuracy และ naive baseline
- Paper backtest เป็น long/flat พร้อม fee/slippage ที่ผู้ใช้กำหนด ไม่มี short, ไม่มีคำสั่งซื้อขายจริง และแสดงผลย้อนหลังพร้อมคำเตือน
- ประมาณการและช่วง ±1 residual standard deviation ไม่ใช่การรับประกันราคาหรือกำไร; ไม่ใช่คำแนะนำการลงทุนหรือการเงิน
- ข้อมูลอาจล่าช้า/จำกัดตาม region และแผน API ของ provider; ต้องตรวจสอบสิทธิ์ใช้งานข้อมูลก่อนเผยแพร่ต่อ

API ตัวอย่าง:

```text
GET /api/market-data?providers=1
GET /api/market-data?provider=coingecko&symbol=bitcoin&days=180
GET /api/market-data?provider=binance&symbol=BTCUSDT&days=180
```

### Video Teacher และ Grid Runner

**Video Teacher** เป็นการเรียนรู้จากภาพแบบเล็กและตรวจสอบได้ ไม่ใช่โมเดล deep video understanding:

- เปิดไฟล์วิดีโอ local ไม่เกิน 250 MB ด้วย browser decoder; ไม่มีการอัปโหลดและไม่อ่านเสียง
- ผู้ใช้กำหนด label เก็บเฟรมปัจจุบันหรือสุ่มสูงสุด 12 เฟรมต่อครั้ง และเก็บได้สูงสุด 96 เฟรมใน `localStorage`
- สกัดคุณลักษณะสีเฉลี่ย 4×4 เซลล์และ grayscale histogram รวม 56 ค่า แล้วเทรน nearest-centroid classifier
- ประเมิน Leave-one-out และแสดง relative visual similarity ไม่ใช่ semantic confidence; ไม่ได้อ้างว่ารู้จักวัตถุ เข้าใจเนื้อเรื่อง หรือวิเคราะห์ภาพถ่ายเพื่อระบุตัวบุคคล
- ใช้สอนหมวดภาพง่าย ๆ เช่น engine/brake/normal ได้ แต่ไม่ควรใช้เป็นระบบความปลอดภัยหรือการตัดสินใจอัตโนมัติ

**Grid Runner** เป็น tabular Q-learning demo ที่รันในเบราว์เซอร์ เริ่มจากบอร์ด preset 5 ด่าน (6×6 ถึง 15×15) แล้วสร้างด่าน procedural ต่อเมื่อผ่าน:

- Agent เรียนรู้ตาราง Q จาก state ตำแหน่ง, 4 actions และ reward ของ goal/step/สิ่งกีดขวาง; ไม่มีการฝังเส้นทางเฉลยล่วงหน้า
- ฝึกครั้งละ 100–2,000 episodes, ดูนโยบาย greedy เล่นจริง, เล่นเองด้วยปุ่มลูกศร/คีย์บอร์ด และ Export Q-table JSON
- แสดง average reward 100 episodes ล่าสุดและ episode success rate; Q-table กับสถิติอยู่ใน `localStorage`
- **Server Auto Curriculum** ฝึก self-play เบื้องหลัง 30 นาทีต่อรอบ ทุก 12 ชม. ผ่านแล้วจะถอดด่านออกจากวงเลือก บันทึก hash และสร้างด่านใหม่ที่ solvable และไม่ซ้ำ; ห้ามสร้างเกมเดิมที่ผ่านแล้ว
- หากครบ 30 นาทียังไม่ผ่าน ระบบจะคง Q-table และด่านเดิมไว้เพื่อทดลองต่อในรอบ 12 ชม. ถัดไป
- รันได้ด้วย Node worker บน persistent disk หรือ cron + Supabase บน serverless จึงทำงานได้แม้ปิดเบราว์เซอร์
- **LLM Game Coach** ใช้ Gemini วิเคราะห์สถานะตารางและเลือก action ที่ valid ได้ พร้อม fallback ไป Q-learning; ไม่ได้อ้างว่าเข้าใจเกมภายนอกหรือกติการซ่อนไว้
- Q-table ไม่ใช่ LLM และไม่ได้ fine-tune โมเดลภาษา; LLM Coach ใช้ Gemini แยกสำหรับวิเคราะห์สถานะตารางเท่านั้น ไม่เชื่อมต่อหรือควบคุมเกมภายนอก เกมออนไลน์ API แข่งขัน หรือระบบเดิมพัน
- **Server Auto Curriculum (backend) — ยังไม่เปิดในชุดนี้:** ฝั่งเบราว์เซอร์ของ Grid Runner (Q-learning, episodes, Export Q-table) ใช้งานได้; ส่วน persistent server worker/LLM Coach panel ถูกซ่อนไว้รอ source module ที่ครบถ้วน

### MCP Server

- `POST /api/mcp` ใช้ JSON-RPC 2.0 สำหรับ MCP methods: `initialize`, `ping`, `tools/list`, `tools/call`, `prompts/list`, `prompts/get`, `resources/list`, `resources/templates/list`, `resources/read` และรับ notification โดยไม่ส่ง response body
- `GET /api/mcp/health` รายงานชื่อ server, protocol version, transport, capabilities และรายชื่อเครื่องมือ
- Tools: `motorboy_studio_status`, `motorboy_dtc_lookup`, `motorboy_model_lab_info`, `motorboy_project_index`, `motorboy_project_search`, `motorboy_study_knowledge_search`, `motorboy_study_source_list`, `motorboy_skill_menu`, `motorboy_skill_catalog_search`, `motorboy_skill_catalog_get`, `motorboy_ecu_file_search`, `motorboy_ecu_file_get`, `motorboy_catalog_status`
- **Skill menu เป็น MCP prompts** — `prompts/list` แบ่งหน้า 100 รายการ และ `prompts/get` ส่ง instruction markdown พร้อม provenance, commit, SHA-256 และ `execution_policy=disabled`; ไม่รัน script จาก repository
- **Resources** — `motorboy://catalog/status`, `motorboy://skills/menu`, `motorboy://skills/{id}`, `motorboy://ecu/{id}`
- Git เป็น canonical ของ skill/ECU; Supabase เก็บ metadata/hash/provenance เท่านั้น ดู [docs/catalog-sync.md](docs/catalog-sync.md)
- จำกัด request 64 KB, rate limit และอ่านอย่างเดียวเท่านั้น ไม่มี shell/filesystem/environment/customer data/arbitrary URL fetch
- Endpoint นี้ไม่มี authentication และเหมาะกับข้อมูลสาธารณะ/อ่านอย่างเดียว หากเพิ่มเครื่องมือที่แตะข้อมูลร้านหรือเขียนข้อมูลต้องเพิ่ม authn/authz, audit และ approval ก่อน

### Plugin Inventory

- `GET /api/plugins` อ่าน manifest จาก `plugins/registry.json`
- Built-in extension ปัจจุบัน: Local Model Lab, Market Data Connectors, Video + Game Learning Labs, QuickJS Sandbox, RCMB Mascot, Project Atlas, Allowlisted Study Library และ Git-backed Skill + ECU Catalog
- `externalPluginRuntime` เป็น `not-installed` และ `externalPlugins` เป็นรายการว่าง — ไม่มี external plugin loader, sandbox หรือการรันโค้ดปลั๊กอินจากระยะไกล
- การเพิ่ม manifest ไม่ได้แปลว่าโหลดหรือรันปลั๊กอิน; การรันโค้ดภายนอกต้องมี runtime ที่แยกสิทธิ์และผ่านการตรวจสอบก่อน

## Project Atlas, Search และ Memory

**Project Atlas** คือดัชนีกลางที่ตอบว่า “อะไรอยู่ที่ไหน รันที่ไหน และโมเดลควรใช้อย่างไร” โดยแยกเป็น `file`, `data`, `skill`, `tool` และ `memory`:

- `atlas/project-index.json` เก็บ curated metadata, stable ID, `modelUse`, permission/privacy และขั้นตอนของ skill
- `npm run atlas:build` สร้าง `inventory.files` จาก path/ขนาดไฟล์ใน repository และ `inventory.storageKeys` จากคีย์ `motorboy.studio.*` ใน browser modules โดยไม่เก็บเนื้อหาไฟล์หรือค่าความจำ
- ค้นได้จากหน้า **Project Atlas**, `GET /api/atlas`, MCP tools `motorboy_project_index`/`motorboy_project_search` และ Agent tools `project_index`/`project_search`
- การค้นหาเป็น deterministic keyword scoring ไม่ใช่ vector/semantic search และไม่มีการอ่านเนื้อหาไฟล์ผ่าน API; เมื่อไม่มีคำค้น overview จะแสดงเฉพาะรายการ curated เพื่อไม่ให้รายการไฟล์กลบ resource สำคัญ
- ต้องรัน `npm run atlas:build` หลังเพิ่มไฟล์หรือ storage key; test จะตรวจว่าคีย์ที่ค้นพบมี owner, privacy และ model-access metadata ครบ

### Memory boundaries

| Memory | ที่อยู่ | โมเดลเข้าถึงได้อย่างไร |
|---|---|---|
| Project Memory | IndexedDB `motorboy-project-memory/memories` หรือ localStorage fallback | ค้นใน Atlas และ Export context pack |
| Shop AI Knowledge | IndexedDB `motorboy-shop-ai/knowledge` | ค้นในเครื่อง; ใส่ใน context pack ได้เมื่อผู้ใช้ติ๊ก opt-in เพราะอาจมีข้อมูลลูกค้า |
| Model artifacts/history | `localStorage` ของแต่ละ Model Lab | ดู inventory และ Export JSON รายโมเดล |
| Agent durable jobs/traces/audit | Supabase Postgres เมื่อตั้งค่าและยืนยันตัวตนแล้ว | ผ่าน authenticated agent APIs เท่านั้น; ไม่มี public bulk export |
| Mascot chat context | session ปัจจุบันและ excerpt ที่เลือกจาก Shop AI | ไม่ใช่ permanent chat memory และไม่ถูก sync เป็น Project Memory อัตโนมัติ |

`motorboy.project-context.v1` เป็น **snapshot ที่ผู้ใช้เลือกส่งออก** ไม่ใช่การเปิดให้โมเดลระยะไกลอ่าน browser storage โดยตรง และไม่ควรถือเป็น durable server-side memory. อย่าวาง password, token, private key หรือข้อมูลลูกค้าระบุตัวตนใน memory หรือ context pack

## Study Library: สอนโมเดลจากลิงก์ที่อนุญาต

**Study Library** ให้ผู้ใช้ส่ง URL เพื่ออ่านหน้าเว็บและ compile เป็น study notes ที่โมเดลค้นใช้ภายหลังได้ แต่ทำงานแบบ **allowlist-only**; ไม่มีโหมดเปิดอ่าน URL ตามใจผู้ใช้:

- `study/allowlist.json` เริ่มต้นเป็น allowlist ว่าง จึงปิดการดึงหน้าเว็บไว้ก่อน; เจ้าของต้องกำหนด `mode: "allowlist-only"`, HTTPS origins และ path prefixes ที่เชื่อถือได้ หรือใช้ `MOTORBOY_STUDY_ALLOWLIST_JSON`
- ผู้ใช้ส่งได้เฉพาะ URL เต็มที่ตรง origin/path แบบ exact allowlist; โมเดลไม่สามารถค้นลิงก์เอง ค้นเว็บเอง เดา URL หรือขอ URL นอก allowlist
- อ่านด้วย `GET` เพียงหน้าเดียวต่อคำขอ; ทุก redirect ถูกปฏิเสธ, ไม่ตาม `<a>`, sitemap หรือ pagination; ไม่ส่งฟอร์ม ไม่ใช้ cookie/session ไม่รัน JavaScript และไม่เก็บ HTML ดิบ
- หน้าเว็บเป็น untrusted input — prompt สั่งให้โมเดลไม่ทำตามคำสั่งที่ฝังในหน้าเว็บ และสรุปเฉพาะข้อความที่ดึงได้
- จำกัด HTTPS, domain hostname (ไม่รับ IP literal/local hosts), ตรวจ A/AAAA ทุกคำตอบก่อนส่งคำขอและ pin socket ไปยัง IP สาธารณะที่ตรวจแล้ว (รวมถึงปฏิเสธ DNS ที่มีทั้ง public/private IP), content type เป็น HTML/text, ขนาด 1.5 MB, timeout 15 วินาทีรวม DNS/การเชื่อมต่อ/อ่าน body, rate limit และบล็อก URL ที่มี credential หรือ query ที่ดูเหมือน token
- `POST /api/study/run` ต้องผ่าน allowlist เช่นเดียวกัน; ถ้าไม่มี Supabase จะติดป้าย `durable: false` และไม่ใช่ความจำถาวรของโมเดล; เก็บใน localStorage/Export JSON ได้เท่านั้น

### ความรู้ถาวรและการรัน 24/7

เมื่อตั้งค่า Supabase และ apply `migrations/0004_study_knowledge.sql`:

- `study_sources` เก็บคิวและรอบทบทวน, `study_knowledge` เก็บ summary/key points/facts/glossary/review questions/source URL/content hash, และ `study_runs` เก็บประวัติ
- เปิด RLS และไม่มี anon/authenticated policy; เฉพาะ service role บน server เรียก RPC ได้
- Agent tools `study_knowledge_search` และ `study_source_list` รวมถึง MCP tools `motorboy_study_knowledge_search`/`motorboy_study_source_list` ให้โมเดลดึงความรู้เดิมโดยไม่ต้องออกอินเทอร์เน็ต
- Worker `/api/study/worker` ต้องใช้ bearer secret เดียวกับ agent worker; `vercel.json` มี cron สำรองวันละครั้งสำหรับ Hobby และ `migrations/0005_study_scheduler.sql` เป็นตัวเลือก pg_cron ทุก 15 นาทีสำหรับรอบทบทวนรายชั่วโมง
- Worker จะศึกษาเฉพาะ source ที่ถึง `next_study_at`, ใช้ lease กันงานชนกัน, และข้ามหน้าที่ content hash ไม่เปลี่ยน จึงรัน 24/7 ได้โดยไม่เรียกโมเดลซ้ำทุกครั้ง
- การรัน 24/7 ต้องมี scheduler อย่างน้อยหนึ่งตัวและ Supabase ที่ใช้งานได้จริง; หน้าเว็บที่เปิดค้างไว้ไม่จำเป็น และ local/export mode ไม่ใช่หน่วยความจำรวมของโมเดล; ถ้าต้องการรอบทบทวนทุก 1 ชั่วโมงบน Hobby ให้ใช้ pg_cron ไม่พึ่ง Vercel Hobby cron ที่จำกัดรายวัน
- ควร allowlist เฉพาะหน้าสาธารณะที่ไม่มีข้อมูลลับ เพราะผลสรุปอาจถูกเปิดผ่าน read-only Study Knowledge API

## ขอบเขตที่ยังไม่ใช่ production executor

- **Terminal ไม่ใช่ shell ของเซิร์ฟเวอร์จริง** และไม่มีสิทธิ์รันคำสั่งบนเครื่อง
- Browser Sandbox Tools รันใน browser เท่านั้น ยังไม่มี container/VM และไม่เห็น filesystem ของโฮสต์
- Codespaces, Cloudflare และ Vercel Sandbox ถูกปิดหลัง probe ไม่ผ่าน; เฉพาะ `browser-local` ที่เปิดใช้งาน
- DTC dictionary เป็นข้อมูลเริ่มต้น ไม่ใช่ฐานข้อมูล OEM ครบถ้วน; VIN เป็น structural decode ไม่ใช่ประวัติรถจากหน่วยงานภายนอก
- Shop AI Database เป็น **local IndexedDB + keyword search** ยังไม่ได้เชื่อม vector index หรือ backend ร้าน; ข้อมูลไม่ซิงก์ข้ามเครื่อง
- Repository เป็นข้อมูลตัวอย่าง ไม่ได้สร้างหรือเชื่อม Git remote จริง
- Agent Tools ปัจจุบันไม่เปลี่ยนแปลงข้อมูลหรือเข้าถึง host; งานที่เปลี่ยนข้อมูลต้องผ่าน approval gate ก่อนขยายเครื่องมือในอนาคต
- QuickJS endpoint ต้องมี Serverless Function; การเสิร์ฟแบบ static-only ยังคงใช้งานได้เฉพาะ browser tools, Browser Hardware Tools ที่เบราว์เซอร์รองรับ และ Knowledge Retriever
- Rate limit ปัจจุบันเป็นราย serverless instance; ต้องเพิ่ม distributed limiter ก่อนเปิดให้ผู้ใช้จำนวนมาก
- Vercel Hobby จำกัด 12 Serverless Functions ต่อ Deployment; `api/catalog.js` และ `api/study.js` รวม endpoint ที่เกี่ยวข้องไว้ด้วย `vercel.json` rewrites โดย URL สาธารณะเดิมยังใช้ได้ (`/api/atlas`, `/api/market-data`, `/api/plugins`, `/api/study/*`, `/api/mcp/health`)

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

ชุดทดสอบใช้ JSDOM และ `fake-indexeddb` จำลองเบราว์เซอร์ ตรวจรายการ/กรอง/เรียง live Git provider repositories และยืนยันว่า legacy sample metadata ที่เก็บใน localStorage ไม่ถูกแสดงเป็น Git repository จริง, CRUD และ Import ของ Shop AI Database บน IndexedDB, ค้นผ่าน `ai search`, เปิดรายละเอียด, สลับ Core, safe console, PWA และ Browser Sandbox Tools ทั้ง 6 ตัว รวมถึง SHA-256 ที่เทียบกับค่ามาตรฐาน ทดสอบ Tool Registry 9 รายการหลัก, Browser Hardware Tools แบบ feature-detect และ mocked device chooser, QuickJS isolation, timeout, memory limit, TypeScript transpile และ public API boundary รวมถึง Project Atlas search, file/storage inventory, Project Memory บน IndexedDB, context-pack privacy, MCP/Agent project discovery และ RCMB SDK state-safety/adapter-export checks

## โครงสร้างไฟล์

```text
index.html              หน้า Dashboard, dialogs และ terminal drawer
assets/styles.css       responsive neon open-world garage theme
assets/app.js            catalog, filters, localStorage และ safe console
assets/model-lab.js       browser-local intent trainer, MCP check และ plugin inventory
assets/finance-lab.js      ridge time-series model, forecast, paper backtest และ market-data UI
assets/vision-lab.js       local video-frame feature extraction และ visual centroid trainer
assets/game-engine.js       shared deterministic grid engine, Q-learning และ level generator
assets/game-lab.js          browser Game Lab, Browser Auto fallback และ LLM Coach UI
core/game/*                persistent server curriculum, storage, worker และ Gemini coach
assets/atlas.js           Project Atlas, Project Memory และ context-pack export
atlas/project-index.json  curated resource map + generated file/storage inventory
core/http/atlas.js        read-only project search implementation
core/http/market-data.js   fixed-host read-only market/revenue connectors
core/http/plugins.js       built-in/external plugin inventory implementation
core/http/study/           Study Library endpoint implementations
api/catalog.js            consolidated /api/atlas, /api/market-data, /api/plugins, /api/dropbox
core/http/dropbox.js       owner-authenticated Dropbox App Folder handler
api/study.js              consolidated /api/study/* dispatcher
scripts/build-atlas.mjs   deterministic Atlas inventory builder
assets/hardware-tools.js  WebUSB, Web Serial และ Web Bluetooth adapters
assets/mascot.js         MotorBoy Studio AI mascot chat และ context bridge
assets/mascot-offline.js  Local-0.1 จาก upstream สำหรับ offline fallback
assets/rcmb-brand.js     portable presentation SDK (state hooks; no chat/API calls)
assets/mascot/           RCMB avatar, AI-layer art และ 12 optimized brand poses
brand/rcmb/brand-core.v1.json  machine-readable shared identity, Studio adapter, and states
scripts/export-rcmb-adapter.mjs  emit one app-specific RCMB integration manifest
core/mascot/brand.js     validate adapter, enrich chat context, and publish safe health metadata
api/mascot/             Vercel mascot health/chat endpoints
api/mcp.js              read-only MCP tools, prompts, resources, and health route
supabase/functions/studio-catalog-sync/  Git -> Supabase skill/ECU sync
migrations/0008_skill_mcp.sql            skill menu/prompt/resource RPCs
migrations/0009_catalog_sync_scheduler.sql  private sync config + pg_cron
docs/catalog-sync.md    sync architecture, operations, and verification
plugins/registry.json   plugin manifest inventory (no external code loader)
core/mascot/            bundled upstream mascot backend
vendor/motorboy-shop/   pinned TypeScript source และ adapter notes
scripts/build-mascot-backend.mjs  deterministic esbuild bundle
assets/motorboy-neon-*.jpg MotorBoy neon key art สำหรับ hero และ gallery
assets/fonts/          Barlow Condensed แบบ self-hosted พร้อม SIL OFL license
manifest.webmanifest    PWA metadata
sw.js                   offline app-shell cache
icons/icon.svg          ไอคอนแอป
api/agent/              serverless Agent Runtime, jobs และ worker
api/tools/execute.js    allowlisted public code-execution endpoint
core/agent/             provider, runtime, tool bridge และ durable store
core/sandbox/           sandbox policy/router/quota + QuickJS code runtime
migrations/             Supabase/Postgres durable queue schema
vercel.json             security headers, public API rewrites และ scheduled workers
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

### Android WebView APK

- โปรเจกต์ Android แบบ WebView อยู่ใน `android/` และเปิด `https://motorboy-studio-console.vercel.app/` โดยตรง ไม่ bundle สำเนาเว็บไซต์

#### Download ⬇️

- **ดาวน์โหลด APK จาก tagged release ล่าสุด:** [MotorBoy Studio WebView debug APK](https://github.com/sirisakboy/MotorBoy-Studio/releases/latest/download/motorboy-studio-webview-debug.apk)
- **ดู release และ tag ทั้งหมด:** [GitHub Releases](https://github.com/sirisakboy/MotorBoy-Studio/releases)
- แต่ละ release จะมี APK และไฟล์ตรวจ SHA-256 (`motorboy-studio-webview-debug.apk.sha256`); ตอนนี้ยังไม่มี release tag จึงใช้ลิงก์ direct download ได้หลัง publish release แรกเท่านั้น ระหว่างนี้เปิด [Android APK workflow runs](https://github.com/sirisakboy/MotorBoy-Studio/actions/workflows/build-android-webview-apk.yml) แล้วดาวน์โหลด artifact จาก run ล่าสุด
- วิธีปล่อย release: อัปเดต `versionCode`/`versionName` ใน `android/app/build.gradle` แล้ว push tag ที่ตรงกับ `versionName` เช่น `v1.0.0`; workflow ตรวจ tag และแนบ APK กับ checksum ให้อัตโนมัติ
- Build จาก branch, Pull Request หรือ `workflow_dispatch` ยังดาวน์โหลดเป็น Actions artifact (`motorboy-studio-webview-debug-apk`) และเก็บ 30 วัน

- Workflow ไม่ ping/ตรวจ URL หลัง deploy; เว็บที่เปลี่ยนบน production จะแสดงใน APK ครั้งถัดไปที่เปิดแอปโดยไม่ต้อง rebuild
- APK ที่ workflow สร้างและแนบ release เป็น **debug-signed สำหรับติดตั้งทดสอบ** ไม่ใช่ Play Store release; การเผยแพร่ Play Store ต้องตั้ง release signing key ใน GitHub Secrets และห้าม commit keystore
- URL เปลี่ยนได้ที่ `WEB_APP_URL` ใน `android/app/build.gradle`; โฟลเดอร์ Android ถูกกันออกจาก Vercel deployment ด้วย `.vercelignore`
- Android WebView มี popup สำหรับ OAuth และ file picker พื้นฐาน; GitHub/GitLab/Google อาจจำกัดการล็อกอินใน embedded WebView และยังไม่ได้ยืนยันด้วยบัญชีจริง ใช้เว็บไซต์ใน Chrome หาก OAuth ใช้งานไม่ได้

ควรถือว่า online deployment เป็น **mirror ของหน้าเว็บ** ไม่ใช่เซิร์ฟเวอร์ร้านหรือที่เก็บข้อมูลลับ ข้อมูลจริงและ backup ต้องอยู่ local/LAN และสำเนาที่เข้ารหัสเท่านั้น

## Backup ขั้นต่ำที่แนะนำ

- เก็บ Git bundle จาก repository จริงอย่างน้อย 2 ชุด
- เข้ารหัส backup ก่อนอัปโหลด cloud
- เก็บสำเนาออฟไลน์บน USB/SSD และหมุนเวียน
- สร้าง `SHA256SUMS` และทดสอบ restore เป็นประจำ
- อย่าเก็บ token, รหัสผ่าน, private key หรือข้อมูลลูกค้าใน `localStorage` ของหน้าเว็บนี้
## การ Hugging Face

```bash
pip install huggingface_hub
huggingface-cli login
python scripts/push-brain-to-hub.py --folder ./exports/brain --repo-id sirisakboy/motorboy-studio-character
```
