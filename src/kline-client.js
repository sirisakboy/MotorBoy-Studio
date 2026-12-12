// Browser wrapper for @smongrot/sdk (read-only Honda K-Line diagnostics over WebSerial + Bench Self-Test)
import {
  connect,
  openWebSerial,
  FakeEcuTransport,
  core,
  SmongrotError
} from "@smongrot/sdk";
import KLINE_CAPABILITIES from "../core/kline/capabilities.js";

const BENCH_LIVE_REPLIES = Object.freeze({
  "72 07 72 17 00 0F EF": "02 15 72 17 00 0D EE 67 45 F8 0A FF FF FF FF 7D 0C 0D A8 55 28"
});

let activeSession = null;
let activeMode = "disconnected"; // "disconnected" | "webserial" | "bench"
let liveAbortController = null;

async function proxyLookupModel(ecmId) {
  if (!ecmId) return null;
  try {
    const resp = await fetch(`/api/kline/lookup-model?ecmId=${encodeURIComponent(ecmId)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data?.ok ? data.model || null : null;
  } catch {
    return null;
  }
}

function isWebSerialAvailable() {
  return Boolean(typeof navigator !== "undefined" && navigator.serial && typeof navigator.serial.requestPort === "function");
}

function stopLive() {
  if (liveAbortController) {
    try {
      liveAbortController.abort();
    } catch {
      // ignore abort cleanup error
    }
    liveAbortController = null;
  }
}

async function disconnect() {
  stopLive();
  const prev = activeSession;
  activeSession = null;
  activeMode = "disconnected";
  if (prev) {
    try {
      await prev.close();
    } catch {
      // port may already be closed
    }
  }
  return { ok: true, mode: activeMode };
}

async function connectWebSerial({ makerHint } = {}) {
  if (!isWebSerialAvailable()) {
    throw new Error("เบราว์เซอร์นี้ไม่รองรับ Web Serial API (ต้องใช้ Chrome/Edge บนคอมพิวเตอร์หรือ antiX Linux)");
  }
  await disconnect();
  const port = await navigator.serial.requestPort();
  const transport = await openWebSerial(port);
  const opts = { lookupModel: proxyLookupModel };
  if (makerHint === "keihin" || makerHint === "shindengen") opts.makerHint = makerHint;
  activeSession = await connect(transport, opts);
  activeMode = "webserial";
  return { ok: true, mode: activeMode, state: activeSession.state };
}

async function connectBench({ makerHint } = {}) {
  await disconnect();
  const fake = new FakeEcuTransport({
    bench: true,
    replies: BENCH_LIVE_REPLIES
  });
  const opts = {
    sleep: async () => {}
  };
  if (makerHint === "keihin" || makerHint === "shindengen") opts.makerHint = makerHint;
  activeSession = await connect(fake, opts);
  activeMode = "bench";
  return { ok: true, mode: activeMode, state: activeSession.state };
}

async function identify() {
  if (!activeSession) throw new Error("ยังไม่ได้เชื่อมต่อสาย K-Line หรือ Bench ECU");
  return activeSession.identify();
}

async function readDtc({ maker } = {}) {
  if (!activeSession) throw new Error("ยังไม่ได้เชื่อมต่อสาย K-Line หรือ Bench ECU");
  const opts = maker === "keihin" || maker === "shindengen" ? { maker } : undefined;
  return activeSession.dtc.read(opts);
}

async function startLive(onFrame, onEnd) {
  if (!activeSession) throw new Error("ยังไม่ได้เชื่อมต่อสาย K-Line หรือ Bench ECU");
  stopLive();
  liveAbortController = new AbortController();
  const signal = liveAbortController.signal;
  const maxBenchFrames = activeMode === "bench" ? 1 : Infinity;
  let count = 0;

  try {
    for await (const frame of activeSession.live({ signal })) {
      count += 1;
      if (typeof onFrame === "function") onFrame(frame, count);
      if (count >= maxBenchFrames) break;
      if (signal.aborted) break;
    }
    if (typeof onEnd === "function") onEnd(null, count);
  } catch (err) {
    if (!signal.aborted && typeof onEnd === "function") {
      onEnd(err, count);
    }
  } finally {
    liveAbortController = null;
  }
}

function describeDtc(code) {
  try {
    return core.describeDtc(String(code || "").trim().toUpperCase()) || null;
  } catch {
    return null;
  }
}

const DTC_THAI_BASES = Object.freeze({
  1: "เซนเซอร์แรงดันในท่อร่วมไอดี (MAP)",
  7: "เซนเซอร์อุณหภูมิเครื่องยนต์",
  8: "เซนเซอร์ตำแหน่งลิ้นเร่ง (TPS)",
  9: "เซนเซอร์อุณหภูมิอากาศไอดี",
  11: "เซนเซอร์ความเร็วรถ",
  12: "หัวฉีดเชื้อเพลิง",
  21: "เซนเซอร์ออกซิเจน (O₂)",
  23: "ฮีตเตอร์เซนเซอร์ออกซิเจน (O₂)",
  29: "วาล์วควบคุมอากาศเดินเบา",
  33: "หน่วยความจำ ECU",
  52: "เซนเซอร์ตำแหน่งเพลาข้อเหวี่ยง",
  54: "เซนเซอร์มุมเอียง/ล้มของรถ"
});
const DTC_VOLTAGE_SPLIT_CODES = new Set([1, 7, 8, 9, 54]);
const ECU_ID_PATTERN = /^[0-9A-F]{10}$/;

function describeDtcThai(code) {
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(String(code || "").trim());
  if (!match) return null;
  const codeNumber = Number(match[1]);
  const subCode = Number(match[2]);
  const label = `${codeNumber}-${subCode}`;
  const description = describeDtc(label);
  const baseMeaning = DTC_THAI_BASES[codeNumber];
  if (!description || !baseMeaning) return null;

  let meaningTh = baseMeaning;
  if (DTC_VOLTAGE_SPLIT_CODES.has(codeNumber)) {
    if (subCode !== 1 && subCode !== 2) return null;
    meaningTh += subCode === 1 ? " — สัญญาณต่ำ" : " — สัญญาณสูง";
  } else if (subCode !== 1) {
    return null;
  }

  return {
    label,
    meaning: description.meaning,
    meaningTh,
    critical: description.critical,
    benchConfirmed: description.benchConfirmed,
    translationStatus: "mapped-beta"
  };
}

function createDiagnosticProfile(report) {
  if (!report || report.mode !== "webserial" || !report.identity) return null;
  const ecuId = String(report.identity.ecmId || "").trim().toUpperCase();
  if (!ECU_ID_PATTERN.test(ecuId)) return null;

  const dateInput = report.lastReadAt || report.identityReadAt || report.connectedAt || report.at;
  const date = dateInput ? new Date(dateInput) : null;
  const readAt = date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  if (!readAt) return null;
  const model = report.identity.model;
  const bike = model?.verified === true && typeof model.model === "string" && model.model.trim()
    ? { model: model.model.trim().slice(0, 120), maker: ["keihin", "shindengen"].includes(model.maker) ? model.maker : null }
    : null;
  const latestDtc = report.dtc?.source === "real-ecu" && Array.isArray(report.dtc.codes)
    ? {
        beta: report.dtc.beta === true,
        outcome: ["faults", "clean", "unreadable", "failed"].includes(report.dtc.outcome) ? report.dtc.outcome : "unreadable",
        readAt: report.dtc.readAt || null,
        codes: report.dtc.codes.map((code) => {
          const label = String(code?.label || "").trim();
          const translation = describeDtcThai(label);
          return {
            label,
            meaning: typeof code?.meaning === "string" ? code.meaning : null,
            meaningTh: translation?.meaningTh || null,
            critical: code?.critical === true,
            translationStatus: translation ? "mapped-beta" : "unknown"
          };
        })
      }
    : null;

  return {
    schema: "motorboy.kline.diagnostic-profile.v1",
    kind: "read-only-diagnostic-profile",
    metadata: {
      ecuId,
      readAt,
      bike,
      protocol: {
        name: "Honda PGM-FI K-Line / ISO 9141",
        baudRate: 10400,
        dataBits: 8,
        parity: "none",
        stopBits: 1
      },
      source: "real-ecu-webserial",
      sdk: { name: "@smongrot/sdk", version: "0.1.3", readOnly: true }
    },
    observations: {
      latestLive: report.liveFrame || null,
      latestDtc
    },
    rom: {
      readSupported: false,
      rawBinFileName: null,
      fileSizeBytes: null,
      checksum: null,
      offsetMap: null,
      unavailableReason: KLINE_CAPABILITIES.romRead.reason
    },
    safety: {
      dtcClearEnabled: false,
      ecuWriteEnabled: false,
      ecuFlashEnabled: false,
      romWriteEnabled: false
    }
  };
}

const api = Object.freeze({
  sdkName: "@smongrot/sdk",
  sdkVersion: "0.1.3",
  readOnly: true,
  capabilities: KLINE_CAPABILITIES,
  getCapabilities: () => KLINE_CAPABILITIES,
  isWebSerialAvailable,
  getState: () => ({
    connected: Boolean(activeSession),
    mode: activeMode,
    sessionState: activeSession?.state || "closed",
    liveRunning: Boolean(liveAbortController)
  }),
  connectWebSerial,
  connectBench,
  identify,
  startLive,
  stopLive,
  readDtc,
  disconnect,
  describeDtc,
  describeDtcThai,
  createDiagnosticProfile,
  SmongrotError
});

if (typeof window !== "undefined") {
  window.MotorBoyKLine = api;
}
