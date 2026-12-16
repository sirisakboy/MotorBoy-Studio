"use strict";

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

// One shared, fail-closed capability contract for the browser and server.
// ROM protocol research is kept separate from @smongrot/sdk and is not exposed
// to the live client until both its ECU behavior and profile bounds are proven.
module.exports = deepFreeze({
  sdk: "@smongrot/sdk",
  sdkVersion: "0.1.3",
  mode: "read-only",
  ecuIdentity: { supported: true, source: "real ECU response" },
  liveDataRead: { supported: true, source: "real ECU response" },
  dtcRead: { supported: true, beta: true, source: "real ECU response" },
  romRead: {
    supported: false,
    enabled: false,
    researchHelperAvailable: true,
    protocolResearch: {
      requestData: "0x01 0x06 <24-bit address> in a 0x7E Honda frame",
      responseType: "0x0E (as implemented by the external port)",
      upstreamValidation: "external source labels the read command a convention that must be verified on real hardware",
      localValidation: "unit tests use a synthetic transport only; no ECU hardware test was performed",
      profileGeometry: "no exact-match candidate defines a verified start address, length, or calibration checksum"
    },
    requires: [
      "independent hardware confirmation of the exact request/response",
      "a verified exact-ECU profile with confirmed ROM address and length",
      "verified calibration-checksum metadata before claiming checksum validity"
    ],
    autoProfileMatch: false,
    reason: "ROM READ remains disabled: the available read routine is a simulator-tested convention and the candidate index supplies no verified per-ECU read range."
  },
  rawBinExport: { supported: false, enabled: false, requires: "verified real-ECU ROM read and exact-profile bounds" },
  rawBinUpload: { supported: false, enabled: false, reason: "No raw ROM upload endpoint; raw .bin must remain local to the user." },
  romMetadataJsonExport: { supported: false, enabled: false, requires: "verified real-ECU ROM read and exact-profile bounds" },
  diagnosticJsonExport: { supported: true, requires: "real WebSerial ECU ID" },
  diagnosticJsonServerSave: {
    supported: false,
    enabled: false,
    reason: "Cloud save remains disabled until dedicated private ECU-scan storage, separate access scopes, and explicit customer-consent gates are implemented; diagnostic data must never be written to Shop Knowledge."
  },
  profileCatalog: {
    sourceRepo: "https://github.com/sirisakboy/file",
    sourceIndex: "MOTORBOY-STUDIO-PROFILE-INDEX.csv",
    sourceRef: "651b64ec71415ffcabf10bb5663a33b2870ab339",
    status: "unverified source-inventory candidates; no native MotorBoy Studio profile is available",
    candidateCount: 4,
    nativeProfileCount: 0,
    autoMatch: false,
    romReadRangeInference: false,
    binaryCopiesInStudio: 0
  },
  dtcClear: {
    supported: false,
    enabled: false,
    reason: "DTC CLEAR changes ECU state; no verified clear protocol is integrated."
  },
  ecuWrite: { supported: false, enabled: false },
  ecuFlash: { supported: false, enabled: false },
  romWrite: { supported: false, enabled: false }
});
