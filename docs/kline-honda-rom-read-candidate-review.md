# Honda ROM READ and profile-candidate review

## Decision: ROM READ remains disabled

The Studio keeps its existing fail-closed K-Line behavior. The candidate index does not establish compatibility with a live 10-hex ECU ID, and no candidate defines a verified ROM start address, read length, or calibration checksum. The separate ROM helper is not wired into the browser client or an API route.

The reviewed source implementation uses a Honda `0x7E` request whose data is `0x01 0x06` plus a 24-bit address; its port uses 24-byte blocks and address-byte order `[high, low, middle]`. The source itself describes the read command as a convention that must be verified on real hardware. Its ROM-read tests run against a virtual ECU simulator. Studio's helper therefore has local synthetic-transport unit tests only; those tests do not establish real ECU compatibility.

`core/kline/honda-rom-reader.js` is a narrow research helper for request/framing and range-validation tests. It has no ECU write, erase, recovery, or flash operation. It is deliberately not exported from `MotorBoyKLine`, and `core/kline/capabilities.js` reports `romRead.enabled: false` and `supported: false`.

## Re-review: clearing codes or resetting ECU does not enable ROM backup

DTC CLEAR and ECU reset are state-changing operations, not prerequisites for a read-only ROM capture. Neither action verifies the ROM request/response, ECU identity/profile match, address range, adapter behavior, or calibration checksum. The app has no verified DTC CLEAR or ECU-reset path, so neither command should be issued by this feature; preserve the ECU's current diagnostic state until a technician follows the appropriate vehicle-specific service procedure.

The repository has no Remap Tuner ROM-backup runtime, scan-artifact store, or real `.bin` capture. The `motorboy-ecu-tuner` brand/adapter identifier is not an implemented tuner project. No ECU hardware was connected during this review, no ROM frame was sent, and no real `.bin` was read or generated.

## Honda candidate inventory

Source: [`sirisakboy/file` profile index](https://github.com/sirisakboy/file/blob/651b64ec71415ffcabf10bb5663a33b2870ab339/MOTORBOY-STUDIO-PROFILE-INDEX.csv) at commit `651b64ec71415ffcabf10bb5663a33b2870ab339` (branch `main` when reviewed).

The Studio exposes four recent source-index rows through `GET /api/kline/profile-candidates` and the K-Line candidate panel. They are **draft inventory candidates**, not native MotorBoy Studio profiles. A `candidateRomId` is not the ECU ID returned by a live session and is never auto-matched. Inventory BIN counts and sizes are source-library statistics; they must not be used as ROM read bounds.

| Source key | Candidate ROM ID | Source BIN inventory | Source model/year claim |
| --- | --- | --- | --- |
| `MBS-DRAFT-K0FA103` | `K0FA103` | 2 files; 98,304 bytes listed | Monkey / Z 125 / 2018–2019 / 38770-K0F-A01 (unverified source claim) |
| `MBS-DRAFT-K1MA101` | `K1MA101` | 2 files; 65,536 bytes listed | No claim in the index row |
| `MBS-DRAFT-K2EA103` | `K2EA103` | 1 file; 98,304 bytes listed | No claim in the index row |
| `MBS-DRAFT-X58M101` | `X58M101` | 2 files; 65,536 bytes listed | No claim in the index row |

All four rows are marked `draft_candidate_unverified`; the source index says no native MotorBoy format was generated for them and their XDF links are not verified. No BIN or firmware file is bundled in this repository. No file size, filename, source part code, or candidate ROM ID is used to name a capture or establish compatibility.

## Current application safeguards

- ROM READ, raw `.bin` export, ROM metadata export, and raw `.bin` server upload remain disabled/unavailable.
- DTC CLEAR remains disabled. ECU WRITE, FLASH, and ROM WRITE remain unsupported and absent.
- Local diagnostic JSON export requires a real ECU ID from WebSerial. Cloud SAVE stays disabled until a dedicated private ECU-scan store, separate scopes and customer-consent flow exist; it must never write into Shop Knowledge.
- The current K-Line browser transport is Web Serial; an OBD2 Bluetooth K-Line transport has not been implemented or verified.
- Bench data remains simulation-only and cannot be used as a vehicle identity or ROM capture.
- Product and cloud-storage requirements for future scan/diagnostic work are in [`honda-diagnostic-scan-storage.md`](./honda-diagnostic-scan-storage.md).

## Evidence required before enabling ROM READ

1. Confirm the exact request, echo, response framing, address byte order, and checksum behavior on a real supported Honda ECU using a controlled read-only test.
2. Add an exact-match profile tied to the real ECU identity with an authoritative ROM start address and byte length. Do not derive these values from a candidate ID, XDF, filename, or stored BIN size.
3. Verify calibration checksum algorithm and coverage before reporting a calibration checksum. A file-transfer CRC is not a calibration checksum.
4. Add reviewed integration tests and retain the hard prohibition on DTC CLEAR, ECU WRITE, FLASH, and ROM WRITE.

Until those checks are satisfied, the helper and candidate catalog are research-only and send no ROM-read frames.
