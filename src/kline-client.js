// Browser wrapper for @smongrot/sdk (read-only Honda K-Line diagnostics over WebSerial + Bench Self-Test)
import {
  connect,
  openWebSerial,
  FakeEcuTransport,
  core,
  SmongrotError
} from "@smongrot/sdk";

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
    lookupModel: proxyLookupModel,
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

const api = Object.freeze({
  sdkName: "@smongrot/sdk",
  sdkVersion: "0.1.3",
  readOnly: true,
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
  SmongrotError
});

if (typeof window !== "undefined") {
  window.MotorBoyKLine = api;
}
