# คู่มือการใช้งาน MotorBoy Studio ภาษาไทย

> คู่มือนี้อธิบายการใช้งานหน้าเว็บ, Terminal แบบปลอดภัย, เครื่องมือ, AI Labs และช่องทางสำหรับโมเดล/Agent
> สถานะและความสามารถเป็นไปตามเวอร์ชันนี้เท่านั้น เครื่องมือที่เขียนว่า **PLANNED** หรือ **UNAVAILABLE** ยังไม่สามารถรันได้

## 1. เริ่มต้นใช้งาน

### เปิดผ่านอินเทอร์เน็ต

เปิด [MotorBoy Studio Production](https://motorboy-studio-console.vercel.app) ได้จากเบราว์เซอร์สมัยใหม่ ข้อมูล catalog, Shop AI Database, โมเดล และ Project Memory ส่วนใหญ่เก็บในเบราว์เซอร์ ไม่ได้ซิงก์ขึ้นเซิร์ฟเวอร์อัตโนมัติ

### เปิดในเครื่องหรือ LAN

ต้องมี Python 3:

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

- เครื่องเดียวกับเซิร์ฟเวอร์: `http://localhost:8080`
- อุปกรณ์อื่นใน LAN: `http://IP-ของเครื่องเซิร์ฟเวอร์:8080`
- ใช้งานผ่านอินเทอร์เน็ตได้โดยไม่ต้อง build แต่ Service Worker/PWA ต้องใช้ `localhost` หรือ HTTPS
- หน้าเว็บ static เปิดได้โดยไม่ต้องมี Serverless API แต่ JavaScript/TypeScript execution, Agent และ MCP บางส่วนต้องใช้ API ที่ deploy แล้ว

## 2. พื้นที่ทำงานหลัก

| พื้นที่ | ใช้ทำอะไร |
|---|---|
| Workshop Operations | เปิดงานซ่อม, DTC/VIN เบื้องต้น, เช็กลิสต์งานอู่ |
| Developer Lab | JSON, Base64/URL, SHA-256, JavaScript/TypeScript และ Tool Registry |
| Shop AI Database | เก็บสินค้า บริการ นโยบาย และ Customer Memory ใน IndexedDB |
| AI Model Lab | เทรน Naive Bayes, Ridge Regression และดูประวัติโมเดล |
| Finance & Revenue | ดึงข้อมูลตลาดแบบ read-only, เทรนอนุกรมเวลา และ paper backtest |
| Video Teacher | สกัดเฟรมจากวิดีโอในเครื่องและเทรน visual centroid classifier |
| Grid Runner | ทดลอง Q-learning บนเกมตาราง 6×6 |
| Project Atlas | ค้นหาไฟล์ ทักษะ เครื่องมือ แหล่งข้อมูล และ Project Memory |
| Study Library | อ่านหน้าเว็บที่ผู้ใช้ส่งและอยู่ใน allowlist เพื่อสร้าง study notes |

## 3. Terminal แบบปลอดภัย

เปิด Terminal จากปุ่ม Console หรือแถบคำสั่งด้านล่าง Terminal นี้เป็น **safe UI preview** ไม่ใช่ shell ของระบบปฏิบัติการ ไม่สามารถรันคำสั่ง host, อ่านไฟล์เครื่อง หรือเปิด network socket ได้

### คำสั่งค้นคว้าคำสั่ง

| คำสั่ง | ผลลัพธ์ |
|---|---|
| `help` | แสดงคำสั่งทั้งหมด |
| `help tools` | เปิดคู่มือเครื่องมือภาษาไทย |
| `tools` | แสดงเครื่องมือหลักที่เรียกใช้ได้ |
| `tools help` | แสดง Tool Registry ทั้งหมดพร้อมสถานะ |
| `tools <id>` | ดูคำแนะนำสั้นของเครื่องมือโดยไม่เปิดเครื่องมือ |
| `tool <id>` | เปิดเครื่องมือ เช่น `tool json` |
| `tool <id> --help` | ดูวิธีใช้ อินพุต สิทธิ์ และข้อจำกัด |
| `tool help <id>` | เหมือน `tool <id> --help` |
| `help tool <id>` | เหมือน `tool <id> --help` |

การเรียก `--help` เป็นการอ่านคำแนะนำเท่านั้น ไม่เปิด dialog, ไม่เรียกเครื่องมือ และไม่รันโค้ด

ตัวอย่าง:

```text
help
tools
tools help
tool json
tool json --help
tool help typescript
help tool dtc
```

### คำสั่งอื่นที่ใช้บ่อย

| คำสั่ง | การใช้งาน |
|---|---|
| `status` | ดูสถานะโหนด เครือข่าย และ catalog |
| `repos` หรือ `ls` | ดู repository ใน catalog |
| `categories` | ดู 3 หมวดหมู่หลัก |
| `ai status` | ดูจำนวนข้อมูลใน Shop AI Database |
| `ai search <คำค้น>` | ค้นสินค้า บริการ นโยบาย หรือความจำในเครื่อง |
| `ai add` | เปิดฟอร์มเพิ่มความรู้ |
| `core antix`, `core tails`, `core shop` | เปลี่ยน Core profile |
| `open <repository>` | เปิดรายละเอียด repository |
| `sandbox <repository>` | เปิด safe sandbox profile |
| `export` | ส่งออก catalog เป็น JSON |
| `neofetch`, `date`, `whoami` | ดูข้อมูลระบบ/เวลา/ผู้ใช้แบบย่อ |
| `clear` | ล้างหน้าจอ Terminal |

## 4. คู่มือ Tools

### 4.1 เครื่องมือหลัก 9 รายการ

| ID / คำสั่ง | วิธีใช้ | ข้อจำกัดสำคัญ |
|---|---|---|
| `tool dtc` | กรอกรหัส 5 หลัก เช่น `P0300` แล้วกด Lookup | พจนานุกรมเริ่มต้น ไม่ใช่ฐานข้อมูล OEM |
| `tool vin` | กรอก VIN 17 ตัวอักษรแล้วกด Inspect | เป็น structural decode ไม่ใช่ประวัติรถหรือเจ้าของ |
| `tool json` | วาง JSON แล้วเลือก Format, Minify หรือ Validate | ไม่ใช้ `eval` และไม่อัปโหลดข้อมูล |
| `tool base64` | กรอกข้อความแล้วเลือก Base64/URL encode หรือ decode | Encoding ไม่ใช่การเข้ารหัสลับ |
| `tool hash` | กรอกข้อความหรือเลือกไฟล์ไม่เกิน 25 MB | ใช้ตรวจความเหมือนกัน ไม่ได้รับรองตัวตนผู้ส่ง |
| `tool catalog` | กด Run health check หรือ Export catalog | ไม่แก้ข้อมูล catalog |
| `tool knowledge` | พิมพ์คำค้นแล้วกด Retrieve | ค้น keyword ใน IndexedDB ของเบราว์เซอร์นี้ |
| `tool javascript` | เขียนโค้ดแล้วกด Run in QuickJS | ต้องมี API; 500 ms, 16 MB, 20,000 bytes; ไม่มี host/network/filesystem |
| `tool typescript` | เขียน TypeScript แล้วกด Transpile & run | Sucrase ตัด type เท่านั้น ไม่ type-check และไม่ resolve import |

ตัวอย่างการขอความช่วยเหลือรายเครื่องมือ:

```text
tool dtc --help
tool javascript --help
tool typescript --help
tool knowledge --help
```

### 4.2 Browser Hardware Tools

ต้องใช้ Chromium-based browser, HTTPS หรือ localhost และผู้ใช้ต้องเลือกอุปกรณ์ทุกครั้ง:

| ID | การใช้งาน | เงื่อนไข |
|---|---|---|
| `usb` | อ่าน USB descriptor | WebUSB; ไม่ claim interface หรือ control transfer |
| `serial-port` | อ่านข้อมูล serial | Web Serial, baud rate และไดรเวอร์ OS |
| `ttl` | อ่าน UART จาก USB-TTL | ตรวจแรงดัน/pinout ก่อนต่อ; ไม่ transmit |
| `ftdi` | เลือกพอร์ต FTDI vendor `0x0403` | ต้องมีไดรเวอร์; ไม่เขียน firmware |
| `ch340` | เลือกพอร์ต CH340/CH341 vendor `0x1A86` | ต้องมีไดรเวอร์; ไม่แฟลช |
| `bluetooth` | อ่าน standard GATT metadata | Web Bluetooth และอุปกรณ์ต้องอนุญาตการอ่าน |

ถ้าเห็น `UNAVAILABLE` แปลว่าเบราว์เซอร์หรืออุปกรณ์ไม่พร้อม ไม่ใช่ข้อผิดพลาดของคำสั่ง `tool <id> --help` จะยังอ่านวิธีใช้ได้

### 4.3 สถานะของ Registry

- `AVAILABLE` — มี runtime และเรียกใช้ได้
- `UNAVAILABLE` — ต้องใช้ browser API, อุปกรณ์ หรือ Serverless API ที่ยังไม่พร้อม
- `PLANNED` — มีเฉพาะ metadata ยังไม่มีการรัน

การมีรายการใน Tool Registry ไม่ได้แปลว่าเชื่อมต่อหรือรันได้จริง โดยเฉพาะ Git, Python, Java, SSH, ADB, VM และ K-Line ที่ยังเป็น metadata-only

## 5. AI และโมเดลในเบราว์เซอร์

### MotorBoy Studio AI / RCMB Mascot

- ส่งคำถามผ่าน `/api/mascot/chat` และดูสถานะที่ `/api/mascot/health`
- ใช้ข้อมูลที่เกี่ยวข้องจาก Shop AI Database เป็น context เฉพาะเมื่อเลือก/ระบบค้นเจอ
- ถ้า API ใช้ไม่ได้และไม่มี HTTP response จะ fallback ไป Local-0.1; ถ้าได้ HTTP 429/413/5xx จะแสดงข้อผิดพลาดจริง
- อย่าวางข้อมูลลับหรือข้อมูลลูกค้าระบุตัวตน เพราะบางชั้นอาจส่งคำถามออกนอกเครื่อง
- Action เช่นเปิดงานหรือออกบิลเป็นเพียงข้อเสนอ JSON ให้ช่างยืนยัน ยังไม่มีการบันทึกหรือรันจริง

### AI Model Lab

- เพิ่ม/ลบตัวอย่าง, Import/Export dataset และเทรน Naive Bayes ในเบราว์เซอร์
- ประเมินด้วย Leave-one-out เมื่อข้อมูลเพียงพอ และทดสอบคำถามใหม่
- โมเดลและประวัติเก็บใน `localStorage`; ต้อง Export JSON หากต้องการสำรอง
- เป็น intent classifier ไม่ใช่การ fine-tune LLM

### Finance & Revenue

- รองรับอนุกรมเวลาจาก CSV หรือข้อมูลตลาดแบบ read-only จาก CoinGecko, Binance, Alpha Vantage และ Twelve Data
- เทรน Ridge Regression, ทดสอบ walk-forward และทำ paper backtest
- ไม่มี order, payment หรือ trading endpoint
- ผลพยากรณ์และ backtest ไม่ใช่การรับประกันกำไรหรือคำแนะนำการลงทุน

### Video Teacher และ Grid Runner

- Video Teacher อ่านไฟล์วิดีโอในเครื่อง สกัดสี/texture features และเทรน nearest-centroid classifier; ไม่อัปโหลดวิดีโอ
- Grid Runner ใช้ Q-learning กับ state, action และ reward ของเกมตาราง; Export Q-table ได้
- ทั้งสองเป็นโมเดลทดลองขนาดเล็ก ไม่ใช่ระบบความปลอดภัยหรือการตัดสินใจอัตโนมัติ

## 6. Shop AI, Study Library และ Project Atlas

### Shop AI Database

- เก็บข้อมูลสินค้า บริการ นโยบาย และ Customer Memory ใน IndexedDB
- ใช้ `ai search <คำค้น>` หรือ `tool knowledge` เพื่อค้นแบบ keyword
- Export JSON เพื่อสำรองข้อมูล และระวังข้อมูลลูกค้าในไฟล์ export

### Study Library

- ส่งได้เฉพาะ URL เต็มที่เจ้าของอนุมัติใน `study/allowlist.json` หรือ `MOTORBOY_STUDY_ALLOWLIST_JSON`
- อ่านเพียงหน้าเดียว ไม่ค้นเว็บ, ไม่ตามลิงก์, ไม่ส่งฟอร์ม, ไม่รัน JavaScript และไม่เก็บ HTML ดิบ
- หากไม่มี Supabase ผลลัพธ์เป็น local/export mode และไม่ใช่ความจำถาวรของโมเดล
- หากต้องการความรู้ถาวรและรอบทบทวน ต้องตั้ง Supabase, apply migrations และเปิด scheduler/worker

### Project Atlas และ Memory

- ค้นหาว่าไฟล์ ทักษะ เครื่องมือ และหน่วยความจำอยู่ที่ไหน ใช้งานอย่างไร
- การค้นหาเป็น keyword scoring ไม่ใช่ vector/semantic search
- หลังเพิ่มไฟล์หรือ storage key ให้รัน `npm run atlas:build`
- Project Memory และ context pack เป็นข้อมูลที่ผู้ใช้เลือกส่งออก ไม่ได้เปิดให้โมเดลระยะไกลอ่าน browser storage โดยตรง
- อย่าวางรหัสผ่าน โทเคน private key หรือข้อมูลลูกค้าระบุตัวตนใน Memory/context pack

## 7. MCP และ Agent

### MCP สำหรับโมเดลหรือ client ภายนอก

- `POST /api/mcp` ใช้ JSON-RPC 2.0 และ `GET /api/mcp/health` ดูสถานะ
- `tools/list` คือ machine-readable help ของเครื่องมือทั้งหมด พร้อม `inputSchema`
- `tools/call` เรียกเครื่องมือแบบ read-only เช่น `motorboy_dtc_lookup`, `motorboy_project_search`, `motorboy_skill_menu`, `motorboy_ecu_file_search`
- `prompts/list` และ `prompts/get` ใช้ค้น skill prompt; `resources/read` อ่าน catalog resource
- ไม่มี shell, filesystem, environment หรือ arbitrary URL fetch

ตัวอย่าง JSON-RPC:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}
```

### Agent Runtime

- API หลัก: `/api/agent/status`, `/api/agent/run`, `/api/agent/jobs`, `/api/agent/worker`
- โมเดลเรียกได้เฉพาะ tool ที่ allowlist และไม่มี host execution
- JavaScript/TypeScript ใช้ QuickJS isolate เดียวกับ Tool Registry
- งานที่เปลี่ยนข้อมูลในอนาคตต้องมี authentication, authorization, audit และ approval gate

## 8. ความเป็นส่วนตัวและความปลอดภัย

- ข้อมูล catalog, Shop AI, โมเดล และ Project Memory ส่วนใหญ่เป็น local browser data; การล้าง site data อาจลบข้อมูล
- ใช้ Export JSON และเก็บสำเนาที่ปลอดภัยเป็นระยะ โดยเฉพาะข้อมูลร้านและ Customer Memory
- อย่าใส่ secret ใน `localStorage`, `index.html`, JavaScript ฝั่ง browser หรือไฟล์ที่ commit
- API key ของ market-data provider และ service-role key ต้องอยู่ฝั่งเซิร์ฟเวอร์เท่านั้น
- External plugin runtime ยังไม่ติดตั้ง; การมี manifest ไม่ได้แปลว่าโหลดหรือรันปลั๊กอิน
- ECU/skill content เป็น reference material; ระบบไม่ได้รัน script หรือ firmware จาก repository

## 9. การแก้ปัญหาที่พบบ่อย

| อาการ | วิธีตรวจ |
|---|---|
| `tool usb` หรือ serial ขึ้น `UNAVAILABLE` | ใช้ Chromium ผ่าน HTTPS/localhost, ตรวจ browser API, ไดรเวอร์ และอุปกรณ์ |
| JavaScript/TypeScript รันไม่ได้ | ตรวจว่า deploy มี `/api/tools/execute` และดู error จาก API; static server อย่างเดียวไม่พอ |
| `tool <id>` เปิดไม่ได้ | รัน `tool <id> --help` เพื่อดูสถานะ สิทธิ์ และข้อจำกัด |
| Study Library ปฏิเสธ URL | ตรวจ origin/path ใน allowlist และไม่ส่ง URL ที่มี credential/token |
| ข้อมูลหายหลังล้างเบราว์เซอร์ | กู้จากไฟล์ Export JSON ที่สำรองไว้เท่านั้น |
| MCP tools/list ไม่เห็นข้อมูล skill/ECU | ตรวจการตั้งค่า Supabase และสถานะ catalog sync |
| หน้าเว็บออฟไลน์แต่ API ใช้ไม่ได้ | PWA cache มีเฉพาะ app shell; API ที่ไม่ใช่ข้อมูลในเครื่องยังต้องมีเครือข่าย |

## 10. การทดสอบ

ใช้ Node.js 20 ขึ้นไป:

```bash
npm ci
npm test
```

ชุดทดสอบตรวจ UI, IndexedDB, Terminal commands, Thai tool help, QuickJS isolation, MCP/Agent boundaries, Project Atlas, Study Library, PWA และ deployment configuration รวมถึงการจำกัด Vercel functions