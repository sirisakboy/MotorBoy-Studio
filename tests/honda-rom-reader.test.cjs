const test = require("node:test");
const assert = require("node:assert/strict");

const {
  HondaRomReader,
  buildHondaRomReadRequest,
  checksum8bitHonda,
  crc32,
  parseHondaRomReadResponse,
  validateHondaRomRange
} = require("../core/kline/honda-rom-reader.js");

function makeResponse(payload, { type = 0x0e, corruptChecksum = false } = {}) {
  const body = [type, 2 + 1 + payload.length, ...payload];
  const checksum = checksum8bitHonda(body) ^ (corruptChecksum ? 0x01 : 0);
  return Uint8Array.from([...body, checksum]);
}

function createSimulatedTransport({ romLength = 0x10000, corruptChecksum = false, echo = true } = {}) {
  const rom = Uint8Array.from({ length: romLength }, (_value, index) => (index * 17 + 9) & 0xff);
  const queued = [];
  const writes = [];
  const addresses = [];
  return {
    rom,
    writes,
    addresses,
    async drain() {
      queued.length = 0;
    },
    async write(bytes) {
      const request = Uint8Array.from(bytes);
      writes.push(request);
      assert.equal(request[0], 0x7e);
      assert.equal(request[2], 0x01);
      assert.equal(request[3], 0x06);
      const address = (request[4] << 16) | (request[6] << 8) | request[5];
      addresses.push(address);
      const payload = address < rom.length
        ? rom.slice(address, Math.min(address + 24, rom.length))
        : Uint8Array.from([0xff, 0xff]);
      const response = makeResponse(payload, { corruptChecksum });
      const echoBytes = echo === "mismatch"
        ? Uint8Array.from(request, (byte, index) => index === 0 ? byte ^ 0x01 : byte)
        : echo ? request : [];
      queued.push(...echoBytes, ...response);
    },
    async readSome(maxBytes) {
      return Uint8Array.from(queued.splice(0, maxBytes));
    }
  };
}

test("Honda ROM READ request uses the 0x7E/0x01/0x06 form and tested 24-bit address order", () => {
  const request = buildHondaRomReadRequest(0x123456);
  assert.deepEqual(Array.from(request), [0x7e, 0x08, 0x01, 0x06, 0x12, 0x56, 0x34, 0xd7]);
  assert.equal(checksum8bitHonda(request), 0);
});

test("Honda ROM response parser validates response type, declared frame length, and checksum", () => {
  assert.deepEqual(Array.from(parseHondaRomReadResponse([0x0e, 0x05, 0x11, 0x22, 0xba])), [0x11, 0x22]);
  assert.throws(() => parseHondaRomReadResponse([0x0f, 0x05, 0x11, 0x22, 0xba]), { code: "ROM_READ_BAD_TYPE" });
  assert.throws(() => parseHondaRomReadResponse([0x0e, 0x06, 0x11, 0x22, 0xba]), { code: "ROM_READ_BAD_LENGTH" });
  assert.throws(() => parseHondaRomReadResponse([0x0e, 0x05, 0x11, 0x22, 0xbb]), { code: "ROM_READ_BAD_CHECKSUM" });
});

test("Honda ROM reader reconstructs a multi-frame range through a synthetic transport only", async () => {
  const transport = createSimulatedTransport();
  const reader = new HondaRomReader(transport, { retries: 0 });
  const progress = [];
  const got = await reader.readRom(0x1234, 30, { onProgress: (done, total) => progress.push([done, total]) });

  assert.deepEqual(Array.from(got), Array.from(transport.rom.slice(0x1234, 0x1234 + 30)));
  assert.deepEqual(transport.addresses, [0x1234, 0x124c]);
  assert.deepEqual(progress, [[24, 30], [30, 30]]);
  assert.ok(transport.writes.every((frame) => frame[0] === 0x7e && frame[2] === 0x01 && frame[3] === 0x06 && frame.length === 8));
  assert.ok(transport.writes.every((frame) => checksum8bitHonda(frame) === 0));
});

test("Honda ROM reader rejects an unexpected request echo and invalid response checksum", async () => {
  const mismatchedEcho = createSimulatedTransport({ echo: "mismatch" });
  await assert.rejects(
    () => new HondaRomReader(mismatchedEcho, { retries: 0 }).readRom(0, 1),
    { code: "ROM_READ_ECHO_MISMATCH" }
  );

  const badChecksum = createSimulatedTransport({ corruptChecksum: true });
  await assert.rejects(
    () => new HondaRomReader(badChecksum, { retries: 0 }).readRom(0, 1),
    { code: "ROM_READ_BAD_CHECKSUM" }
  );
});

test("Honda ROM reader discards incomplete captures and sends no request for an aborted read", async () => {
  const transport = createSimulatedTransport({ romLength: 16 });
  await assert.rejects(
    () => new HondaRomReader(transport, { retries: 0 }).readRom(0, 24),
    { code: "ROM_READ_SHORT_BLOCK" }
  );

  const abortedTransport = createSimulatedTransport();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => new HondaRomReader(abortedTransport, { retries: 0 }).readRom(0, 1, { signal: controller.signal }),
    { code: "ROM_READ_ABORTED" }
  );
  assert.equal(abortedTransport.writes.length, 0);
});

test("Honda ROM read range validation rejects absent, invalid, and overflowing bounds", () => {
  assert.deepEqual(validateHondaRomRange("0x1234", "32"), {
    address: 0x1234,
    length: 32,
    endAddressExclusive: 0x1254
  });
  assert.throws(() => validateHondaRomRange(-1, 1), { code: "INVALID_ROM_ADDRESS" });
  assert.throws(() => validateHondaRomRange(0x1000000, 1), { code: "INVALID_ROM_ADDRESS" });
  assert.throws(() => validateHondaRomRange(0, 0), { code: "INVALID_ROM_LENGTH" });
  assert.throws(() => validateHondaRomRange(0, 1024 * 1024 + 1), { code: "INVALID_ROM_LENGTH" });
  assert.throws(() => validateHondaRomRange(0xfffff0, 32), { code: "ROM_RANGE_OVERFLOW" });
});

test("CRC32 helper reports file-integrity checks without treating them as calibration checksums", () => {
  assert.equal(crc32(Buffer.from("123456789", "ascii")), "CBF43926");
});
