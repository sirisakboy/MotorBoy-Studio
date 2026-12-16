# Honda K-Line diagnostic scans — safety and storage requirements

> **ข้อกำหนด/แบบออกแบบ ไม่ใช่การเปิดใช้งาน hardware หรือ cloud** ปัจจุบัน ROM READ ยังปิดอยู่, K-Line client ใช้ Web Serial ไม่ใช่ Bluetooth transport, และยังไม่มี private ECU Scan Storage ที่ provision/ทดสอบแล้ว

## 1. ขอบเขตปัจจุบันและสถานะจริง

- `@smongrot/sdk` ที่ใช้อยู่รองรับการระบุ ECU, live data และ DTC READ แบบ read-only ผ่าน Web Serial; Bench เป็นข้อมูลสังเคราะห์และห้ามนับเป็นข้อมูลรถจริง
- ROM-read helper เป็น research-only และทดสอบกับ synthetic transport เท่านั้น ไม่มี hardware-verified protocol หรือ exact-ECU profile ที่ยืนยัน address/length; `romRead.enabled` จึงต้องเป็น `false`
- DTC CLEAR ต้องคง disabled จนกว่าจะยืนยัน protocol ของ ECU และ adapter ที่รองรับ; WRITE, FLASH และ ROM WRITE ไม่มีในแอป
- Diagnostic JSON ที่มีอยู่ export เป็นไฟล์ในเครื่องได้เมื่ออ่าน ECU ID จริง; Cloud SAVE ถูกปิดไว้จนกว่าจะมี store แยกสำหรับ ECU scans และสิทธิ์เฉพาะ
- ห้ามส่ง scan/diagnostic JSON เข้า `shopKnowledge`, Owner PIN vault, Dropbox Vault หรือ generic knowledge search; เส้นทาง cloud save เดิมที่เขียน JSON ลง Shop Knowledge ต้องไม่ถูกเปิดกลับมา

อ้างอิงสถานะ ROM protocol: [`kline-honda-rom-read-candidate-review.md`](./kline-honda-rom-read-candidate-review.md).

## 2. READ — แหล่งข้อมูลต้องเป็น ECU จริง

1. ใช้ ECU ID ที่อ่านได้จาก response ของกล่องจริงผ่าน session/adapter ที่รองรับเท่านั้น
2. ถ้าอ่าน ECU ID ไม่ได้, รูปแบบไม่ถูกต้อง หรือ identity response ไม่สมบูรณ์ ให้หยุดขั้นตอนที่ต้องผูกกับรุ่น/กล่องนั้น แสดงว่าอ่านไม่ได้ และ **ห้ามเดา ID หรือใช้ Part Number, candidate ROM ID, รุ่นที่ lookup ได้, filename หรือ BIN inventory แทน**
3. ROM READ จะเปิดได้เมื่อผ่านทั้ง protocol review และ exact-match profile ของ ECU/adapter ที่กำหนด start address, length และขอบเขตที่ยืนยันจากแหล่งที่เชื่อถือได้ พร้อมผลทดสอบบน ECU จริงที่ควบคุมได้
4. Bench/test fixture และ unit test ยืนยันได้เฉพาะ software behavior ไม่ใช่ความเข้ากันได้กับ ECU จริง
5. timeout, ID mismatch, invalid frame/checksum, short block หรือ cancel ต้องไม่เหลือ `.bin`/scan ที่ถูกแสดงว่า complete; จะเก็บ partial bytes เพื่อ debug ก็ต้องอยู่ในสถานะ incomplete แยกต่างหากและไม่เปิดให้ SAVE เป็น capture ที่ผ่านการตรวจ

## 3. ผลอ่าน ROM — `.bin` และ `.json` เป็นคู่กัน

หลัง ROM READ ที่ผ่านการยืนยันสำเร็จ จึงสร้างไฟล์คู่กัน:

- `.bin` มีเฉพาะ bytes ที่ได้รับจาก ECU จริงตามช่วงที่ profile อนุญาต ไม่มี bytes จาก candidate, Bench, sample หรือค่าที่เดาเติม
- `.json` เป็น manifest/sidecar ที่บอก schema/version, ECU ID จาก response จริง, adapter/protocol/profile ที่ใช้, เวลาอ่าน, สถานะ `real-ecu`, ชื่อไฟล์, `fileSizeBytes`, และ **ช่วงที่อ่านจริง** เช่น `[{ startOffset, bytesReceived }]` (ระบุ offset ตาม address/response ที่ยืนยัน ไม่ใช่ช่วงที่อนุมานจากขนาด BIN ในคลัง)
- คำนวณ **SHA-256 ของ bytes ใน `.bin` จริง** เพื่อยืนยันความถูกต้องของไฟล์หลัง export/upload; บันทึก algorithm, digest และขนาดเดียวกันใน manifest
- เก็บค่า **ECU/calibration checksum แยกจาก SHA-256**; ใส่ได้ต่อเมื่อ exact profile ยืนยัน algorithm, coverage และวิธีคำนวณของรุ่นนั้น มิฉะนั้นให้ระบุ `not-verified`/`null` พร้อมเหตุผล
- checksum ของ transport/frame มีไว้ตรวจ frame ไม่ใช่หลักฐานว่า calibration checksum ของ ROM ถูกต้อง
- ตรวจ hash และ byte size ซ้ำหลัง upload/download; `.json` ต้องอ้างถึง object generation ของ `.bin` คู่เดียวกันเพื่อป้องกันการจับคู่ผิด

## 4. DTC READ และผลวิเคราะห์ก่อนซ่อม

- อ่าน DTC จาก ECU จริงเท่านั้น; บันทึก raw code/reply, ผลลัพธ์, เวลา, adapter/protocol และสถานะการอ่าน
- แปลเฉพาะ mapping ที่มีแหล่งยืนยันและรองรับ ECU/protocol นั้น; code ที่ไม่อยู่ใน mapping แสดงรหัสดิบพร้อมสถานะ `unknown` โดยไม่สร้างคำแปลหรือ severity เอง
- แยก `faults`, `clean`, `unreadable` และ `failed`; ไม่มี response หรือ payload เสียหายห้ามแสดงแทนว่า “ไม่มีโค้ดเสีย”
- Bench DTC แสดงได้เฉพาะในโหมด simulation และไม่บันทึกเป็นผลจากรถจริง
- ตัววิเคราะห์อาการให้แยก **สิ่งที่ ECU รายงาน**, **การตีความจากข้อมูลยืนยัน**, และ **ข้อเสนอให้ช่างตรวจต่อ** ออกจากกัน; DTC หนึ่งรายการไม่ใช่คำยืนยันว่าชิ้นส่วนนั้นเสีย
- ประเมินราคาก่อนซ่อมให้แสดงแหล่งราคา/ข้อมูลสต็อก, สมมติฐานค่าแรง/อะไหล่, ช่วงราคาและเวลาที่อ้างอิง พร้อมระบุว่าเป็น estimate ที่ช่างต้องตรวจทาน ไม่รับประกันราคาสุดท้าย; ห้ามสร้างราคา/อะไหล่จาก DTC ที่ไม่รู้จักหรือ Part Number ที่ยังไม่ยืนยัน

## 5. DTC CLEAR / ECU RESET — แยกจาก ROM backup และปิดไว้จนผ่าน gate

- DTC CLEAR หรือ ECU reset ไม่ใช่ prerequisite สำหรับ ROM backup และไม่ช่วยยืนยัน protocol, ROM range, ECU identity หรือ adapter; ห้ามใช้เป็นขั้นตอนปลดล็อก ROM READ
- การ clear/reset เปลี่ยน state ของ ECU และอาจทำให้ข้อมูลวิเคราะห์ปัจจุบันสูญหาย; ควรเก็บ DTC/raw response ก่อน และดำเนินการตาม service procedure เฉพาะรุ่นด้วยเครื่องมือที่ยืนยันแล้วนอก workflow นี้
- ปุ่มต้อง disabled โดย default และ API/client ไม่มี clear method ที่เรียกได้ หากยังไม่ได้ยืนยันวิธี clear สำหรับคู่ **ECU profile + adapter/transport** ที่ตรงกัน
- หลัง protocol ผ่านการ review แล้ว ยังต้อง preview กล่อง/adapter, รหัสที่จะได้รับผล และคำเตือนผลกระทบ พร้อมให้ผู้ใช้กดยืนยันอย่างชัดเจนทันทีก่อนส่งคำสั่ง
- หากยกเลิก, profile ไม่ตรง, identity หาย หรือ adapter เปลี่ยน ให้ไม่ส่ง clear frame; หลัง clear ที่ได้รับอนุญาตให้ READ DTC ซ้ำและรายงานผลจริง ไม่กล่าวว่า clear สำเร็จจากการส่งคำสั่งอย่างเดียว

## 6. SAVE — ECU Scan Storage แยกจาก Knowledge Base

การ SAVE บน cloud ต้องรอทั้ง **ผล scan ที่ผ่าน gate**, **private scan storage**, **สิทธิ์แยก**, และ **consent ที่ชัดเจน** ครบก่อน:

### แยก data plane และสิทธิ์

- ใช้ตาราง/record namespace สำหรับ `ecu_scans`/`ecu_scan_artifacts` และ private bucket สำหรับ ECU scan โดยเฉพาะ แยกจาก `shopKnowledge`, generic integration files และ backup bucket
- เก็บ `.bin` กับ `.json` เป็น artifacts ที่ผูกกับ `scanId`, `projectId`, file size, SHA-256, storage generation, ECU ID, read ranges และสถานะตรวจสอบ; metadata กับ object path ไม่เผยแพร่สาธารณะ
- กำหนด scopes แยก เช่น `ecu-scan:read`, `ecu-scan:write`, `ecu-scan:delete`; ไม่สืบทอดสิทธิ์จาก `shop:read/write`, `customer:read/write` หรือ `files:*` โดยอัตโนมัติ
- ตรวจ project/workshop membership และ authorization ฝั่ง server ทุกครั้ง; ใช้ signed URL อายุสั้นเฉพาะ object/version ที่อนุญาต ห้าม public bucket, permanent URL, browser service key หรือ credential ใน bundle
- audit ระบุ actor, project, scan ID, การอ่าน/บันทึก/ดาวน์โหลด/ลบและผลลัพธ์ โดยไม่บันทึก payload, token หรือข้อมูลลูกค้าเต็ม

### Consent ของรถลูกค้า

- ก่อน upload ข้อมูลจากรถลูกค้า ให้ขอและบันทึกการอนุญาตอย่างชัดเจน ระบุผู้ปฏิบัติงาน, เวลา, วัตถุประสงค์, ขอบเขตข้อมูลและ vehicle/customer reference ที่จำเป็น
- ถ้าไม่มี consent, consent ไม่ครอบคลุม cloud save, หรือสิทธิ์ผู้ปฏิบัติงานไม่ผ่าน ให้ปฏิเสธ upload; ห้ามแอบส่งผ่าน knowledge sync, backup mirror หรือ public AI
- เก็บข้อมูลระบุตัวบุคคลให้น้อยที่สุด; ไม่ใส่ชื่อ/เบอร์โทร/VIN ใน object path หรือ filename และไม่เก็บเกินวัตถุประสงค์ที่อนุญาต
- กำหนด retention, deletion และคำขอลบสำหรับ ECU scans แยกจาก knowledge/record history; backup ของ scan storage ต้องเข้ารหัสและอยู่ใน policy ที่อนุมัติ ไม่ใช่เปิดสิทธิ์อ่านให้ผู้ใช้ทั่วไปของร้าน

### API ที่ควรเพิ่มเมื่ออนุมัติ implementation

```text
POST   /api/v1/ecu-scans                 ตรวจ consent/scope และออก upload capability แบบจำกัดสำหรับ .bin/.json
POST   /api/v1/ecu-scans/{scanId}/complete ตรวจ byte size, SHA-256, ECU/scan metadata และ generation
GET    /api/v1/ecu-scans                 แสดงเฉพาะ scans ของ project ที่มีสิทธิ์
GET    /api/v1/ecu-scans/{scanId}        metadata เท่าที่ scope อนุญาต
GET    /api/v1/ecu-scans/{scanId}/files/{artifact}/download  signed URL อายุสั้นของ generation ที่ยืนยันแล้ว
DELETE /api/v1/ecu-scans/{scanId}        soft-delete/retention workflow และ audit
```

ในปัจจุบัน **ยังไม่มี route หรือ bucket ดังกล่าว** จึงต้องคงปุ่ม Cloud SAVE ปิดไว้และให้ local JSON export แสดงชัดว่าเป็นไฟล์ในเครื่องเท่านั้น

## 7. Acceptance tests ก่อนเปิดใช้

- อ่าน ECU ID ไม่ได้/ID ไม่ตรง → ไม่มี ROM request ต่อ, ไม่มีการ fallback ไป Part Number/candidate และไม่มี capture ถูกตั้งเป็น complete
- DTC unknown → raw code คงอยู่, ไม่มีคำแปล; response timeout/bad payload ไม่เท่ากับ clean
- ROM capture ใช้เฉพาะ verified profile/range; hash SHA-256 ตรงกับ bytes จริง; file size/ranges ตรง; ECU checksum ว่างจนกว่า algorithm จะผ่าน review; incomplete read สร้างไฟล์สำเร็จไม่ได้
- DTC CLEAR unverified, profile/adapter mismatch หรือผู้ใช้ไม่ยืนยัน → ส่ง 0 clear frames; WRITE/FLASH/ROM WRITE ไม่มีเส้นทางเรียก
- SAVE ไม่มี consent/scope, scan เป็น Bench/incomplete, hash ไม่ตรง หรือ storage ไม่พร้อม → fail closed; `.bin`/`.json` ไม่ถูกเขียนใน Shop Knowledge หรือ bucket ทั่วไป
- project อื่นอ่าน list/metadata/file URL ไม่ได้; upload/download ทุกครั้งตรวจ scope, consent, size, hash, generation และ audit
- UI แยกสถานะ local export, pending upload และ cloud-saved อย่างชัดเจน; ห้ามแสดง cloud success ก่อน server ยืนยันทั้งสอง artifacts
