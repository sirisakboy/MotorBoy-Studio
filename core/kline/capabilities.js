"use strict";

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

// Keep this contract aligned with @smongrot/sdk v0.1.3. Unsupported operations
// are deliberately absent from the client API and remain fail-closed in the UI.
module.exports = deepFreeze({
  sdk: "@smongrot/sdk",
  sdkVersion: "0.1.3",
  mode: "read-only",
  ecuIdentity: { supported: true, source: "ECU response" },
  liveDataRead: { supported: true, source: "ECU response" },
  dtcRead: { supported: true, beta: true, source: "ECU response" },
  romRead: {
    supported: false,
    enabled: false,
    reason: "The installed SDK has no ROM/calibration read protocol. No ROM bytes are available."
  },
  rawBinExport: { supported: false, enabled: false, requires: "verified real-ECU ROM read" },
  rawBinUpload: { supported: false, enabled: false, requires: "verified real-ECU ROM read" },
  diagnosticJsonExport: { supported: true, requires: "real WebSerial ECU ID" },
  diagnosticJsonServerSave: { supported: true, requires: "real WebSerial ECU ID and verified owner sign-in" },
  dtcClear: {
    supported: false,
    enabled: false,
    reason: "DTC CLEAR changes ECU state; the SDK does not implement or verify it."
  },
  ecuWrite: { supported: false, enabled: false },
  ecuFlash: { supported: false, enabled: false },
  romWrite: { supported: false, enabled: false }
});
