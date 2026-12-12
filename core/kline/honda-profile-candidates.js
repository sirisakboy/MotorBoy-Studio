"use strict";

// Metadata-only entries transcribed from sirisakboy/file's MotorBoy Studio
// profile index. They are research candidates, not Studio-compatible profiles.
// In particular, candidateRomId is not the ECU ID returned by a live session.
const SOURCE_REPO = "https://github.com/sirisakboy/file";
const SOURCE_BRANCH = "main";
const SOURCE_REF = "651b64ec71415ffcabf10bb5663a33b2870ab339";
const SOURCE_INDEX_PATH = "MOTORBOY-STUDIO-PROFILE-INDEX.csv";
const SOURCE_INDEX_URL = `${SOURCE_REPO}/blob/${SOURCE_REF}/${SOURCE_INDEX_PATH}`;

const SHARED_GAPS = "Verify ECU label, vehicle model/year/market, ROM identity, read method, checksum, XDF mapping, and MotorBoy Studio support against authoritative documentation or hardware.";
const NATIVE_FORMAT_STATUS = "not_generated_no_schema_or_vendor_documentation";
const XDF_STATUS = "not_verified_do_not_infer_from_filename_or_size";

const CANDIDATES = Object.freeze([
  Object.freeze({
    profileKey: "MBS-DRAFT-K0FA103",
    profileStatus: "draft_candidate_unverified",
    candidateRomId: "K0FA103",
    romIdStatus: "candidate_from_local_BIN_scan",
    sourcePathGroup: "2021 S6 (source-folder label only)",
    inventoryBinFileCount: 2,
    inventoryBinSizesBytes: Object.freeze([98304]),
    uniqueSha256Count: 2,
    sourceModelPartYearClaims: Object.freeze(["Monkey / Z 125 / 2018-2019 / 38770-K0F-A01"]),
    motorboyNativeFormatStatus: NATIVE_FORMAT_STATUS,
    xdfLinkStatus: XDF_STATUS,
    verificationGaps: SHARED_GAPS,
    romReadRange: null
  }),
  Object.freeze({
    profileKey: "MBS-DRAFT-K1MA101",
    profileStatus: "draft_candidate_unverified",
    candidateRomId: "K1MA101",
    romIdStatus: "candidate_from_local_BIN_scan",
    sourcePathGroup: "2021 S6 (source-folder label only)",
    inventoryBinFileCount: 2,
    inventoryBinSizesBytes: Object.freeze([65536]),
    uniqueSha256Count: 1,
    sourceModelPartYearClaims: Object.freeze([]),
    motorboyNativeFormatStatus: NATIVE_FORMAT_STATUS,
    xdfLinkStatus: XDF_STATUS,
    verificationGaps: SHARED_GAPS,
    romReadRange: null
  }),
  Object.freeze({
    profileKey: "MBS-DRAFT-K2EA103",
    profileStatus: "draft_candidate_unverified",
    candidateRomId: "K2EA103",
    romIdStatus: "candidate_from_local_BIN_scan",
    sourcePathGroup: "2021 S6 (source-folder label only)",
    inventoryBinFileCount: 1,
    inventoryBinSizesBytes: Object.freeze([98304]),
    uniqueSha256Count: 1,
    sourceModelPartYearClaims: Object.freeze([]),
    motorboyNativeFormatStatus: NATIVE_FORMAT_STATUS,
    xdfLinkStatus: XDF_STATUS,
    verificationGaps: SHARED_GAPS,
    romReadRange: null
  }),
  Object.freeze({
    profileKey: "MBS-DRAFT-X58M101",
    profileStatus: "draft_candidate_unverified",
    candidateRomId: "X58M101",
    romIdStatus: "candidate_from_local_BIN_scan",
    sourcePathGroup: "2021 S6 (source-folder label only)",
    inventoryBinFileCount: 2,
    inventoryBinSizesBytes: Object.freeze([65536]),
    uniqueSha256Count: 1,
    sourceModelPartYearClaims: Object.freeze([]),
    motorboyNativeFormatStatus: NATIVE_FORMAT_STATUS,
    xdfLinkStatus: XDF_STATUS,
    verificationGaps: SHARED_GAPS,
    romReadRange: null
  })
]);

function copyCandidate(candidate) {
  return {
    ...candidate,
    inventoryBinSizesBytes: [...candidate.inventoryBinSizesBytes],
    sourceModelPartYearClaims: [...candidate.sourceModelPartYearClaims]
  };
}

function getHondaProfileCandidates() {
  return CANDIDATES.map(copyCandidate);
}

function findHondaProfileCandidate(profileKey) {
  const candidate = CANDIDATES.find((entry) => entry.profileKey === profileKey);
  return candidate ? copyCandidate(candidate) : null;
}

module.exports = Object.freeze({
  SOURCE_REPO,
  SOURCE_BRANCH,
  SOURCE_REF,
  SOURCE_INDEX_PATH,
  SOURCE_INDEX_URL,
  CANDIDATES,
  findHondaProfileCandidate,
  getHondaProfileCandidates
});
