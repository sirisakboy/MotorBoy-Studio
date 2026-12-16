# MotorBoy shared cloud integration & data history — design

> **สถานะ: แบบออกแบบ/ข้อเสนอเท่านั้น** เอกสารนี้ไม่ได้เปลี่ยน API, migration, credential, deployment หรือข้อมูลบน cloud และยังไม่มีการ provision หรือทดสอบ Supabase/GCS ภายนอกสำหรับงานนี้

## ข้อเสนอโดยย่อ

1. ใช้ **External Integration API v1 ที่ `/api/v1` เป็นประตู API กลาง** สำหรับ MotorBoy Studio และเว็บไซต์/โปรเจกต์อื่น ไม่ให้แต่ละแอปต่อฐานข้อมูล cloud โดยตรง
2. ใช้ **Supabase Postgres เป็น source of truth ของระเบียน** และ private Google Cloud Storage เป็นที่เก็บไฟล์ตามขอบเขตเดิมของ API v1; ห้ามถือว่า replication หรือไฟล์ archive เท่ากับประวัติที่กู้คืนได้
3. เพิ่ม **ทะเบียนโปรเจกต์และสิทธิ์แบบ project-scoped**, API contract/SDK ที่ใช้ร่วมกัน และ authentication ที่เหมาะกับ client แต่ละชนิด โดยห้ามนำ API secret หรือ service-role key ไปไว้ใน browser
4. เพิ่ม **immutable record versions, tombstone, restore, idempotency และ change cursor** ให้ mutation, version history และ audit บันทึกใน transaction เดียวกัน
5. เพิ่ม **durable local outbox, conflict UI, dependency health checks และ backup/restore drills** ก่อนเปิดใช้กับข้อมูลจริง

แนวทางนี้ต่อยอด API v1 ได้ แต่ **สถานะปัจจุบันยังไม่มี record snapshot/version history หรือกลไก offline outbox ของ SDK** และการมี `revision` อย่างเดียวไม่ทำให้ย้อนกลับข้อมูลได้

## 1. สถานะของระบบใน repository

| ส่วน | มีอยู่แล้วในโค้ด | ข้อจำกัดที่ต้องไม่เข้าใจผิด |
|---|---|---|
| External API | `/api/v1` มี OpenAPI, allowlisted resources, scopes, project/tenant ID จาก credential, exact-origin CORS, rate limit และ API client ที่ `assets/motorboy-api-client.js` | API key ที่รองรับเป็น server-side credential; Firebase token path ปัจจุบันเป็น owner identity ไม่ใช่ระบบ login/authorization ทั่วไปสำหรับผู้ใช้ของทุก partner project |
| Record persistence | `integration_resources` เก็บระเบียนปัจจุบันต่อ `(project_id, resource, record_id)` และเพิ่ม `revision`; RPC `integration_write_resource` เขียน mutation กับ audit ใน transaction | ไม่มีตาราง snapshot/version ของ payload; update เขียนค่าปัจจุบันแทนค่าก่อนหน้า และ delete เอาระเบียนปัจจุบันออก จึงย้อนคืน revision เก่าไม่ได้. `PUT` ยังไม่รับ base revision จาก client—RPC เทียบ revision ที่ API เพิ่งอ่านกับค่าปัจจุบัน จึงกัน race ระหว่าง server read/write ได้ แต่ไม่กัน client ส่งสำเนาเก่ามาทับการแก้จาก request ก่อนหน้า |
| Audit | `integration_api_audit` เก็บ metadata ของ request/actor/action/outcome แบบ redacted; read และ mutation มี audit path | audit เป็นหลักฐานเหตุการณ์ ไม่ใช่ backup และไม่มี payload ครบสำหรับกู้ระเบียน |
| Private files | API v1 ออก signed upload/download ไปยัง private GCS bucket และตรวจ metadata/generation ของไฟล์ | ต้อง provision bucket แยกผ่าน `MOTORBOY_INTEGRATION_STORAGE_BUCKET`; โค้ดไม่ได้ยืนยันว่ามี object versioning, retention policy หรือ backup ของ bucket ตั้งค่าอยู่ |
| API key และ CORS | `MOTORBOY_API_KEYS_JSON` ผูก key กับ `projectId`, scopes และ rate limit; `MOTORBOY_API_CORS_ORIGINS` รับ HTTPS origin แบบ exact match | key config อยู่ใน environment ไม่ใช่ project/credential admin console; CORS allowlist ปัจจุบันเป็น global config ไม่ใช่ origin policy แยกต่อ project; CORS ไม่ใช่ authentication |
| Owner PIN sync | Express ใน `server.js` mount `/api/owner-sync/*`; default persistence เป็น `.local/owner-vault.json`; push/pull ทำ merge และเพิ่ม revision ของ vault | นี่ไม่ใช่ version history; revision เป็น counter ของ vault ทั้งก้อนและไม่ได้บังคับ expected revision ตอน push. Vercel config ปัจจุบันไม่มี function/rewrite สำหรับ Owner PIN route จึงอย่าอ้างว่าเป็น cloud history กลาง |
| Firebase/Firestore owner mirror | `assets/firebase-cloud.js` มี owner-only client ที่อ่าน/เขียนบาง collection โดยตรงจาก browser; เป็นอีกเส้นทางหนึ่ง | ไม่ได้ผ่าน API v1 และไม่ได้ให้ประวัติ snapshot/restore ตามแบบเดียวกับ API v1; ไม่ควรให้แอปภายนอกคัดลอก bundle นี้เป็น contract |
| Local backup และ Dropbox | Studio export/import `motorboy.studio.full-backup.v1` JSON แบบผู้ใช้สั่งเอง; Dropbox Vault เก็บ repository archive ที่ผู้ใช้เลือก | local export เป็น manual file (ไม่มี encryption flow ใน UI และ import จำกัด 2 MB) ไม่ใช่ managed cloud backup; Dropbox Vault ไม่ใช่ record store หรือ version history ของทุก project |
| Health/Idempotency | `/api/v1/health` รายงานสถานะการตั้งค่า dependency; preflight CORS อนุญาต header `Idempotency-Key` | health ปัจจุบันไม่ได้ทดสอบการเชื่อมต่อ DB จริง; request flow/client ยังไม่ทำ idempotency แม้อนุญาต header แล้ว |
| Honda K-Line scans | Web Serial client อ่าน ECU identity/live data/DTC แบบ read-only; Bench ถูกระบุว่าเป็น simulation | ROM READ และ DTC CLEAR ยังปิด; Bluetooth transport ยังไม่มี; Cloud SAVE ถูกปิดไว้และต้องมี private ECU scan store/scopes/consent แยก ไม่ส่งเข้า Shop Knowledge |

อ้างอิง implementation: [`docs/external-api.md`](./external-api.md), [`docs/api-v1.openapi.json`](./api-v1.openapi.json), [`migrations/0010_external_integrations.sql`](../migrations/0010_external_integrations.sql), `core/integrations/`, `core/auth/owner-pin-sync.js`, `assets/studio-modules.js`, `assets/firebase-cloud.js` และ `core/http/dropbox.js`.

## 2. ภาพรวมสถาปัตยกรรมเป้าหมาย

```text
MotorBoy Studio ─────┐
Partner website A ────┼─ Official SDK / HTTPS /api/v1
Partner service B ───┘          │
                                 ├─ Project registry + auth + scopes + origin policy
                                 ├─ Rate limit + request ID + idempotency + audit
                                 │
                    ┌────────────┴────────────┐
                    │                         │
             Supabase Postgres          Private GCS integration bucket
             current records            generic private file objects
             immutable versions         generation/version refs
             tombstones + cursors
             idempotency + audit

             Dedicated ECU scan metadata + private ECU scan bucket
             (separate scopes, consent gate, retention and audit)
                    │
                    └──── encrypted scheduled backup ────> isolated backup target

Studio local cache (IndexedDB) + durable mutation outbox
             └── sync worker → same `/api/v1`; cloud acknowledgement shown separately
```

**Source of truth:** หลัง cutover, record read/write ของแต่ละ resource ต้องผ่าน API v1 และใช้ Postgres record แถวปัจจุบันเป็นค่าล่าสุดที่ยอมรับแล้ว ส่วน IndexedDB เป็น cache/outbox ของเครื่อง ไม่ใช่ server replica; GCS เป็นที่เก็บ binary แบบ private ไม่ใช่ที่เก็บ record metadata

## 3. Integration plane — ทำให้แอปอื่นเรียกใช้ได้อย่างปลอดภัย

### 3.1 Project registration และ tenancy

เพิ่มทะเบียน project ฝั่ง server/database เช่น `integration_projects` โดยมีอย่างน้อย `project_id` ที่ immutable, ชื่อ/เจ้าของ, สถานะ active/disabled, origins ที่อนุญาต, API versions, retention policy และวันที่สร้าง/แก้ไข

- API ต้อง derive `projectId` จาก credential หรือ verified membership เสมอ ห้ามเชื่อ `projectId` ที่ส่งมาใน body/query
- ทุก query, version, file metadata, download, change cursor, rate limit และ quota ต้องถูก partition ด้วย project เดียวกัน
- Project ID เป็นชื่ออ้างอิง ไม่ใช่ secret และไม่ใช่หลักฐาน authorization
- credential ควรมี project, scopes, expiry/rotation/revocation และ limit; เริ่มต้นอาจคง key hash ใน server-side configuration ตาม API v1 ก่อน แล้วค่อยเพิ่ม owner admin UI เมื่อมี requirement ชัดเจน

### 3.2 Authentication และ scopes แยกตาม client

| Client | แนวทาง | ข้อห้าม/หมายเหตุ |
|---|---|---|
| Backend ของ partner | ออก API key แยกต่อ integration/project, ให้ scopes เท่าที่ต้องใช้ และอ่าน secret จาก secret manager ฝั่ง server | ห้ามใส่ token ใน URL, log, Git หรือ browser bundle; rotate/revoke แยกได้ |
| Browser ของเว็บไซต์ | ใช้ short-lived delegated user token ผ่าน OAuth/OIDC Authorization Code + PKCE หรือ Firebase/Supabase Auth ที่ server ตรวจ membership และ project scopes | ไม่ใช้ `MOTORBOY_API_KEYS_JSON` หรือ service-role key ใน JavaScript; Firebase owner token path ปัจจุบันยังไม่ใช่ delegated project login |
| Owner/Studio ภายใน | รักษา owner flow ปัจจุบันระหว่างช่วง migration แล้วเรียก API v1 ด้วย server-verified identity | owner-wide identity/scopes ไม่แจกให้ partner app; แผน migration ต้องเลือก data path หลักเดียว |

ต้องตัดสินผู้ให้บริการ delegated identity ก่อนเขียน implementation; อย่าถือว่า Firebase client ที่มีอยู่เปิดให้ external project ใช้ได้ทันที

### 3.3 Origin/CORS และ contract

- เก็บ exact HTTPS origins ต่อ project; รองรับ local development แยกจาก production ด้วย allowlist ชัดเจน ห้าม wildcard/subdomain pattern ที่กว้าง
- Preflight ตรวจว่า origin เป็น origin ที่ลงทะเบียนไว้; request จริงตรวจซ้ำว่า origin ตรงกับ project ของ credential และ authorization ผ่าน scopes
- CORS เป็น browser policy เท่านั้น: server-to-server ไม่มี `Origin` ได้ จึงต้องตรวจ credential, project และ scopes ในทุก request อยู่ดี
- คง `/api/v1` และ OpenAPI เป็น contract กลาง; เพิ่ม endpoint แบบ backward-compatible และเปลี่ยน version เฉพาะเมื่อมี breaking change
- ยกระดับ `assets/motorboy-api-client.js` เป็น SDK ที่ versioned สำหรับ browser/Node โดยรับ `getAccessToken()` จาก host app, รองรับ `AbortSignal`, typed errors, retries ตาม policy, history/sync methods และไม่มี UI/storage coupling
- SDK ไม่เก็บ credential ลง `localStorage`/IndexedDB; การแชร์ SDK ไม่ได้แปลว่าแชร์ data หรือ owner identity ข้าม project

## 4. Data durability plane — version, retention และ disaster recovery

### 4.1 Record history ที่กู้คืนได้

เพิ่ม migration (เช่น `0011_integration_history.sql`) สำหรับ immutable table เช่น `integration_resource_versions` และเพิ่ม write RPC ให้ทำใน transaction เดียวกัน:

1. ตรวจ project/scope, schema และ `expectedRevision` ของ record ปัจจุบัน
2. สร้าง snapshot สำหรับ revision ที่ยอมรับ (create/update/delete/restore) พร้อม operation, schema version, checksum, actor/principal, request ID และ timestamp
3. ปรับ current row หรือสร้าง tombstone สำหรับ delete
4. เขียน audit และ idempotency result/change sequence
5. commit ทั้งหมดพร้อมกัน; หาก dependency ใดล้มเหลว mutation ต้องไม่แสดงว่า cloud บันทึกแล้ว

API ที่เสนอ (ชื่อสุดท้ายค่อยยืนยันใน OpenAPI):

```text
GET  /api/v1/resources/{resource}/{id}/versions?limit=50&cursor=...
POST /api/v1/resources/{resource}/{id}/restore
     { "targetRevision": 12, "expectedCurrentRevision": 18 }
GET  /api/v1/changes?cursor=...
```

เพิ่ม scopes เช่น `history:read`, `history:restore`, `sync:read` ตามความต้องการจริง การ restore ต้องสร้าง revision ใหม่จาก snapshot ที่เลือก ไม่แก้หรือลบประวัติเดิม; หาก revision ปัจจุบันเปลี่ยนระหว่างทางให้ตอบ `409` และให้ client เลือกใหม่

เมื่อเปิด history ครั้งแรก ให้สร้าง **baseline snapshot จากค่าปัจจุบัน** ของแต่ละ record เท่านั้น หมายเลข revision เก่าไม่มี payload ย้อนหลัง จึงกู้ประวัติก่อนวันเปิดใช้ไม่ได้

### 4.2 Idempotency, transaction และ audit

ใช้ `Idempotency-Key` ที่ client สร้างและคงเดิมตลอดการ retry สำหรับ mutation; เก็บผลลัพธ์และ hash ของ request ต่อ project/principal/key ใน Postgres:

- key เดิม + payload เดิม → คืนผลเดิม ไม่สร้าง record version ซ้ำ
- key เดิม + payload ต่าง → `409 idempotency_key_reused`
- idempotency row, record write, version, tombstone/change และ mutation audit ต้อง commit/rollback ร่วมกัน
- audit ยังคง redacted และเก็บเฉพาะ metadata เท่าที่จำเป็น; ไม่บันทึก bearer token, API secret, private key, file content หรือข้อความลูกค้าเต็ม

### 4.3 ไฟล์และ backup

- คง private file bucket แยกจาก `ecu-files`; metadata ของไฟล์อยู่ใน Postgres และ object ยังคง private พร้อม signed URL อายุสั้น
- ไฟล์ที่แก้ไขให้สร้าง file/version record ใหม่หรือ pin GCS generation; อย่า overwrite แล้วคาดหวังว่า record history จะย้อน binary ให้ได้
- เปิดใช้ object versioning/soft-delete/retention ของ bucket เมื่อยืนยัน feature, ราคา และ restore semantics แล้ว; ตรวจ generation/hash ตอน restore/download
- แยก bucket สำหรับ integration uploads ออกจาก **backup target**; backup identity ต้องไม่มีสิทธิ์เปลี่ยนข้อมูลแอป และ upload identity ไม่ควรลบ backup
- Postgres กับ GCS ไม่มี transaction ร่วมกัน จึงต้องมี file state machine และ durable storage-job/outbox: upload เป็น `pending → verified/uploaded`; delete เป็น `delete_pending → GCS delete (idempotent) → tombstone/completed`. บันทึก job + metadata/history/audit ใน DB transaction ก่อน แล้ว worker ทำ side effect และ retry; reconciler หา expired pending/orphan objects, แจ้งเตือน และซ่อมสถานะได้ การลบ object ก่อน commit DB แล้วเกิด DB failure ต้องไม่ทำให้ metadata แสดงไฟล์ที่ใช้ไม่ได้โดยไม่มี recovery path
- ตั้ง Supabase PITR/managed backup ตามแผนที่รองรับ และส่ง encrypted database backup เป็นระยะไปยัง failure domain แยก (เช่น bucket/project แยก) พร้อม checksum, retention lock ตาม policy และบันทึกผล backup
- restore drill ต้องกู้ DB และ object generation ที่อ้างถึงใน environment แยก แล้วตรวจ row count, revision, checksum, audit continuity และสิทธิ์ private access

### 4.4 ECU scans — storage และ authorization แยกเฉพาะ

Honda K-Line scan ไม่ใช่ `shopKnowledge` และไม่ควรใช้ generic `/files` scopes แทน scan authorization:

- สร้าง resource/table `ecu_scans` + artifact metadata และ private bucket แยกจาก integration files, knowledge store และ backup bucket; ใช้ scan-specific scopes เช่น `ecu-scan:read/write/delete`
- ต้องมี ECU ID จาก response จริงและ scan ที่ผ่าน protocol/profile gate; ถ้าไม่มี ID ห้ามเดา/ใช้ Part Number แทน; Bench/synthetic data ห้ามเข้าคลัง scan รถจริง
- เมื่อ ROM READ ผ่านการยืนยันแล้ว ให้เก็บ `.bin` คู่กับ `.json` sidecar ที่มี file size, ช่วง offset ที่อ่านได้จริง, SHA-256 ของ bytes และ ECU/calibration checksum เฉพาะกรณีที่ algorithm ของ profile ยืนยันแล้ว
- Cloud SAVE ต้องตรวจ consent ของรถลูกค้า, project membership และสิทธิ์ read/write/delete ทุกครั้ง; metadata/object access ต้องไม่สืบทอดสิทธิ์จาก Shop Knowledge และไม่มี public URL
- แยก retention/purge/audit ของ scan data จาก knowledge/record history; backup ของ scan store ต้องเข้ารหัสและอยู่ใน policy ที่อนุมัติ
- DTC READ แปลเฉพาะ mapping ยืนยันแล้ว; unknown แสดง raw code; DTC CLEAR ปิดจน protocol ของ ECU/adapter ผ่าน validation และมี user confirmation. WRITE/FLASH/ROM WRITE ไม่มีเส้นทางใช้งานในแอป
- สถานะโค้ดปัจจุบัน: ROM READ/DTC CLEAR ปิด, client เป็น Web Serial ไม่ใช่ Bluetooth, และ Cloud SAVE ถูกปิดไว้จนกว่าจะมี store/scopes/consent แยก

รายละเอียด gates, consent, sidecar และ acceptance tests: [Honda diagnostic scan requirements](./honda-diagnostic-scan-storage.md).

### 4.5 ความหมายที่แยกจากกัน

| กลไก | ใช้ทำอะไร | ป้องกันการลบ/เสียหายได้แค่ไหน |
|---|---|---|
| Replication / mirror | คัดลอกสถานะปัจจุบันให้พร้อมใช้อีกจุด | อาจคัดลอกการลบหรือ corruption ไปด้วย ไม่ใช่ history/backup |
| Version history | ดู/คืนค่าระเบียน revision ก่อนหน้า | กู้ระดับ record ได้ภายใน retention แต่ไม่แทนการกู้ DB ทั้งระบบ |
| Backup / PITR | กู้ระบบจากความเสียหาย, credential compromise หรือ service incident | ต้องแยก failure domain และทดสอบ restore จึงนับว่าใช้ได้ |
| Audit | ตรวจว่าใคร/credential ใดทำอะไร เมื่อไร และผลเป็นอย่างไร | ช่วยตรวจสอบ ไม่ควรคาดหวังว่าจะกู้ payload จาก audit |

## 5. Resilience — offline, retry และ conflict

### 5.1 Local outbox และ sync

เพิ่ม IndexedDB outbox ใน Studio SDK/adapter; แต่ละ operation บันทึก `mutationId`, project/resource/record, operation, `baseRevision`, payload, เวลา, attempts, `nextRetryAt` และสถานะ ก่อนเริ่มส่งขึ้น cloud

- UI แยกสถานะ **Saved on this device**, **Pending sync**, **Cloud saved**, **Conflict**, **Needs attention**; ห้ามแสดง cloud success ก่อน API ตอบรับ
- sync worker ส่งรายการตามลำดับต่อ record ใช้ idempotency key เดิม และจัดเก็บ cursor ล่าสุดหลัง apply response สำเร็จ
- retry network/`5xx` ด้วย exponential backoff + jitter และเคารพ `Retry-After`; `401` ต้องต่ออายุ/ให้ login ใหม่; `403`, invalid payload และ `409` ไม่ retry แบบเดิมซ้ำไม่รู้จบ
- เก็บรายการที่ retry ไม่ได้ใน failed/dead-letter state พร้อมปุ่มตรวจ/ส่งใหม่/ส่งออก; อย่าทิ้ง mutation เงียบ ๆ เมื่อแท็บปิดหรือผู้ใช้ sign out
- ใช้ cursor/sequence สำหรับ change feed พร้อม tombstones เพื่อไม่พลาดการ update/delete ขณะ pagination; offset ปัจจุบันไม่ใช่ sync cursor
- IndexedDB ไม่ใช่ encrypted vault โดยอัตโนมัติ; ห้ามเก็บ credential ใน queue และกำหนดข้อจำกัด offline สำหรับ customer-sensitive data จนกว่าจะมีการประเมิน local encryption/key lifecycle

### 5.2 Conflict policy

- ใช้ optimistic concurrency `baseRevision` และ `409 revision_conflict`; client ดึง current + base version แล้วแสดง diff ให้ผู้ใช้เลือก merge/ใช้ server/ส่ง local เป็นสำเนา
- auto-merge ได้เฉพาะ field ที่นิยามว่า merge ได้อย่างปลอดภัย เช่น set ของ completed-step IDs; ห้าม last-write-wins กับจำนวน stock, ราคา/ต้นทุน, customer memory หรือสถานะอนุมัติ
- ใช้ atomic operation/API เฉพาะสำหรับตัวเลขที่ต้อง increment/decrement; ห้ามอ่านค่าเก่าแล้วบวก/ลบใน browser ก่อนเขียนทับ
- delete ใช้ tombstone เพื่อให้ client อื่น sync การลบและ restore ได้; ลบถาวรเมื่อ retention/privacy policy อนุญาตเท่านั้น

### 5.3 Degraded mode และ health

- เมื่อ cloud ใช้ไม่ได้: เปิด cache พร้อมป้าย stale/offline; queue เฉพาะ mutation ที่อนุญาต; ปิด action ที่ต้องการ server confirmation หรืออาจก่อผลซ้ำ/ผลทางการเงิน
- กำหนด live/readiness checks แยกกัน; readiness ตรวจ dependency ที่จำเป็นจริง (DB, และ Storage เมื่อเรียก file feature) แบบ timeout สั้นและไม่เปิดเผย secret/bucket path
- เพิ่ม metrics/alerts สำหรับ error rate, `409`, rate-limit, outbox อายุสูงสุด, sync lag, storage-signing failure, audit failure และอายุ backup ล่าสุด
- ทุก request มี `requestId` ให้เชื่อม client error, server log และ audit ได้ โดยไม่ log credential/payload ลับ

## 6. Retention และเป้าหมายการกู้คืนที่เสนอ

ตัวเลขต่อไปนี้เป็น **ค่าเริ่มต้นสำหรับพิจารณา ไม่ได้ตั้งค่าไว้จริง**; ต้องยืนยันกับเจ้าของข้อมูล, ค่าใช้จ่าย, cloud plan และข้อกำหนด privacy ก่อน provision:

| ข้อมูล | ค่าเริ่มต้นที่เสนอ | หมายเหตุ |
|---|---|---|
| Record versions | เก็บทุก revision 90 วัน และเก็บอย่างน้อย 50 revision ล่าสุดต่อ record (เลือกช่วงที่เก็บได้นานกว่า) | project ปรับได้; version ปัจจุบันไม่หมดอายุ; ทำ quota/alert ก่อน hard cap |
| Deleted record restore | restore ได้ 30 วัน แล้วลบ snapshot payload ตาม policy; เก็บ tombstone metadata เท่าที่จำเป็นต่อ audit/sync | คำขอลบข้อมูลส่วนบุคคลตาม policy มีสิทธิ์ purge เร็วกว่านี้ |
| Audit metadata | 365 วัน | redacted และแยกจาก record payload |
| DB backup | PITR อย่างน้อย 7 วันถ้าแผน Supabase รองรับ + encrypted daily 30 วัน + monthly 12 เดือนใน failure domain แยก | ตัวเลขสุดท้ายขึ้นกับราคา/แผน/ข้อกำหนดและการทดสอบ |
| Deleted/noncurrent file object | soft-delete/restore window 30 วัน ถ้าเปิด object versioning ได้ | ตรวจการลบจริงและค่า storage lifecycle ก่อนใช้ |

เป้าหมายเริ่มต้นที่เสนอสำหรับระบบ shared service: **RPO ≤ 15 นาที, RTO ≤ 4 ชั่วโมง** สำหรับเหตุขัดข้องระดับฐานข้อมูล โดยถือว่ายังเป็นเป้าหมาย ไม่ใช่ SLA จนกว่าจะตรวจ plan, ตั้ง backup/PITR, วัดเวลาและผ่าน restore drill

## 7. แผน rollout แบบไม่เสี่ยงข้อมูล

### Phase 0 — ตัดสินใจและสำรวจ cloud (ยังไม่เขียนข้อมูล)

- ยืนยัน project owner/ผู้ใช้ปลายทาง, delegated login, resource ที่จะแชร์ และข้อมูลที่ห้ามออกจาก local
- อนุมัติ retention, soft-delete, privacy purge, RPO/RTO, region, budget และผู้รับผิดชอบ incident
- ตรวจ environment/config และแผน Supabase/GCP จากเจ้าของระบบโดยไม่ส่ง service secret ไป browser; ทดสอบใน staging แยกจาก production
- เลือก pilot 1 project และ resource ความเสี่ยงต่ำ เช่น `creativeAssets` หรือ `workbenchProgress`; customer memory และข้อมูล stock/การเงินยังไม่อยู่ใน pilot แรก

### Phase 1 — Provision และ baseline

- สร้าง/ตรวจ Supabase schema และ private bucket สำหรับ integration โดยไม่ใช้ `ecu-files`; ตั้ง service identity least-privilege, secrets, exact origins และ monitoring
- ตรวจ live DB/storage connectivity จริง; เปลี่ยน health/readiness ให้แยก configuration จาก dependency probe
- export/snapshot ฐานเดิมที่เกี่ยวข้องและตรวจ checksum/count; สร้าง baseline version จาก state ปัจจุบันเมื่อเปิด history

### Phase 2 — API history/idempotency/change feed

- เพิ่ม migration สำหรับ project registry/retention, record versions, tombstones/change cursor และ idempotency ledger
- ทำให้ write RPC บันทึก current row + version + audit + idempotency/change event เป็น transaction เดียว
- เพิ่ม version list/restore และทดสอบ project isolation, scope, delete/restore และ retry ซ้ำ
- ห้าม dual-write ไป Supabase กับ Firestore/Owner PIN พร้อมกันใน production; ให้ทำ export/import ที่ตรวจ checksum ก่อน cutover

### Phase 3 — SDK/outbox และ pilot

- เพิ่ม SDK ที่มี auth provider interface, memory-only token, outbox, cursor sync, retry และ conflict UI
- ทดสอบ offline→online, ปิดแท็บ, token expiry, retry หลัง timeout, replay idempotency, concurrent `409`, deletion tombstone และ cloud dependency outage
- เปิด pilot แบบ opt-in; แสดงสถานะ local/cloud ชัดเจนและเก็บ metrics โดยไม่เก็บ content ลับ

### Phase 4 — ขยายและกู้คืน

- ลงทะเบียน project ทีละรายการ, อนุมัติ origin/scopes/retention แยก, เพิ่ม quota/rate limit ตามความเสี่ยง
- ทดสอบ cross-tenant access ถูกปฏิเสธทั้ง record/history/file/cursor; restore record และ backup ทั้งระบบใน environment แยก
- ตรวจ alert/backup freshness และซ้อม restore ตามรอบก่อนรับข้อมูลลูกค้าหรือเปิดใช้กับธุรกิจหลัก
- ปิดเส้นทาง legacy ตามลำดับหลังยืนยัน data reconciliation และ rollback plan; Dropbox Vault คงเป็น archive เฉพาะขอบเขตเดิม ไม่ผูกเป็นฐาน record

## 8. เกณฑ์ก่อนเปิด production

- OpenAPI/SDK ครอบคลุม auth, project scopes, origins, idempotency, versions, restore, cursor และ error semantics
- Automated tests ผ่าน: tenant isolation ทุก operation, scope/CORS, race conflict, duplicate request, restore as new revision, tombstone propagation, pagination/cursor และ fail-closed เมื่อ DB/GCS/audit ไม่พร้อม
- Staging ทดสอบจริงด้วย project แยก: DB migration, private upload/download, backup export, restore DB + object generation และ access policy
- มี dashboard/alert, runbook สำหรับ failed sync/conflict/backup restore และ owner ที่รับผิดชอบ
- ไม่มี API/service credentials ใน browser bundle, IndexedDB, logs หรือ repository; ทุกหน้าแจ้งได้ว่า local-only หรือ cloud-acknowledged

## 9. เรื่องที่ต้องอนุมัติก่อน implementation

1. จะให้ external site เป็น owner-only tools หรือรองรับผู้ใช้/สมาชิกของแต่ละ project ด้วย delegated login?
2. pilot จะเป็นเว็บไซต์/โปรเจกต์ใด และเริ่มจาก resource ใด?
3. ยอมรับ retention ที่เสนอ (90 วัน history, 30 วัน restore, 365 วัน audit) หรือมี policy/legal requirement ต่างออกไป?
4. RPO ≤15 นาที / RTO ≤4 ชั่วโมงเหมาะกับต้นทุนและความสำคัญของข้อมูลหรือไม่?
5. ยืนยันให้ Supabase + private GCS เป็น cloud data plane ต่อไปหรือไม่ และใครอนุมัติ/ดูแล cloud project กับ restore drill?

จนกว่าจะได้คำตอบและทดสอบ staging ให้ถือว่าเอกสารนี้เป็นแบบสถาปัตยกรรมเท่านั้น; ห้ามสื่อสารว่ามี cloud history, cloud backup หรือ restore service เปิดใช้งานแล้ว
