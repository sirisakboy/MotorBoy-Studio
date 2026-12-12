"use strict";

// Research-only Honda K-Line ROM READ helper, based on the read path in the
// sirisakboy/ecu-obd2 port. That source labels 0x01/0x06 a convention requiring
// real-hardware verification; this helper is not connected to the live client.
// It implements only the narrow 0x7E / 0x01 / 0x06 request shape and has no
// generic send API, write, erase, recovery, or flash operation.

const MAX_ROM_READ_BYTES = 1024 * 1024;
const ADDRESS_LIMIT = 0x1000000;
const ROM_READ_CHUNK_BYTES = 24;
const ROM_READ_RESPONSE_TYPE = 0x0e;

class HondaRomReadError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "HondaRomReadError";
    this.code = code;
  }
}

function parseAddress(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return NaN;
  const input = value.trim();
  if (/^0x[0-9a-f]+$/i.test(input)) return Number.parseInt(input.slice(2), 16);
  if (/^[0-9]+$/.test(input)) return Number.parseInt(input, 10);
  return NaN;
}

function validateHondaRomRange(addressInput, lengthInput) {
  const address = parseAddress(addressInput);
  const length = typeof lengthInput === "number" ? lengthInput : Number(String(lengthInput ?? "").trim());
  if (!Number.isSafeInteger(address) || address < 0 || address >= ADDRESS_LIMIT) {
    throw new HondaRomReadError("INVALID_ROM_ADDRESS", "Enter an explicit hexadecimal or decimal start address from 0 to 0xFFFFFF.");
  }
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_ROM_READ_BYTES) {
    throw new HondaRomReadError("INVALID_ROM_LENGTH", `Enter an explicit byte length from 1 to ${MAX_ROM_READ_BYTES}.`);
  }
  const endAddressExclusive = address + length;
  if (!Number.isSafeInteger(endAddressExclusive) || endAddressExclusive > ADDRESS_LIMIT) {
    throw new HondaRomReadError("ROM_RANGE_OVERFLOW", "The explicit start address and length exceed the 24-bit Honda K-Line address range.");
  }
  return Object.freeze({ address, length, endAddressExclusive });
}

function checksum8bitHonda(bytes) {
  let sum = 0;
  for (const value of bytes) sum = (sum + (Number(value) & 0xff)) & 0xff;
  return (-sum) & 0xff;
}

function buildHondaRomReadRequest(addressInput) {
  const { address } = validateHondaRomRange(addressInput, 1);
  const body = [
    0x7e,
    0x08, // total frame length: type + length + five data bytes + checksum
    0x01,
    0x06,
    (address >>> 16) & 0xff,
    address & 0xff,
    (address >>> 8) & 0xff
  ];
  return Uint8Array.from([...body, checksum8bitHonda(body)]);
}

function bytesEqual(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function concatBytes(left, right) {
  const result = new Uint8Array(left.length + right.length);
  result.set(left, 0);
  result.set(right, left.length);
  return result;
}

async function readExactly(transport, count, timeoutMs, signal) {
  const chunks = [];
  let collected = 0;
  const deadline = Date.now() + timeoutMs;
  while (collected < count) {
    if (signal?.aborted) throw new HondaRomReadError("ROM_READ_ABORTED", "ROM READ was cancelled; no partial .bin was created.");
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new HondaRomReadError("ROM_READ_TIMEOUT", "Timed out while waiting for the Honda ECU response.");
    const chunk = await transport.readSome(count - collected, remainingMs);
    if (!chunk || chunk.length === 0) {
      throw new HondaRomReadError("ROM_READ_TIMEOUT", "Timed out while waiting for the Honda ECU response.");
    }
    const bounded = Uint8Array.from(chunk).subarray(0, count - collected);
    chunks.push(bounded);
    collected += bounded.length;
  }
  return chunks.length === 1 ? Uint8Array.from(chunks[0]) : chunks.reduce(concatBytes, new Uint8Array(0));
}

function parseHondaRomReadResponse(frame) {
  const bytes = Uint8Array.from(frame || []);
  if (bytes.length < 3) throw new HondaRomReadError("ROM_READ_BAD_FRAME", "ECU ROM READ response is shorter than a complete frame.");
  if (bytes[0] !== ROM_READ_RESPONSE_TYPE) {
    throw new HondaRomReadError("ROM_READ_BAD_TYPE", `Unexpected Honda ROM READ response type 0x${bytes[0].toString(16).padStart(2, "0")}.`);
  }
  if (bytes[1] !== bytes.length) {
    throw new HondaRomReadError("ROM_READ_BAD_LENGTH", "Honda ROM READ response length byte does not match the received frame.");
  }
  if (checksum8bitHonda(bytes) !== 0) {
    throw new HondaRomReadError("ROM_READ_BAD_CHECKSUM", "Honda ROM READ response frame checksum is invalid.");
  }
  return bytes.subarray(2, bytes.length - 1);
}

class HondaRomReader {
  constructor(transport, { timeoutMs = 1200, retries = 1 } = {}) {
    if (!transport || typeof transport.write !== "function" || typeof transport.readSome !== "function") {
      throw new TypeError("HondaRomReader needs a raw-byte write/readSome transport.");
    }
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000) {
      throw new RangeError("timeoutMs must be between 100 and 10000.");
    }
    if (!Number.isSafeInteger(retries) || retries < 0 || retries > 2) {
      throw new RangeError("retries must be between 0 and 2.");
    }
    this.transport = transport;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
  }

  async readChunk(address, expectedBytes, signal) {
    const request = buildHondaRomReadRequest(address);
    let lastError = null;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        if (signal?.aborted) throw new HondaRomReadError("ROM_READ_ABORTED", "ROM READ was cancelled; no partial .bin was created.");
        await this.transport.drain?.();
        await this.transport.write(request);

        const echo = await readExactly(this.transport, request.length, this.timeoutMs, signal);
        if (!bytesEqual(echo, request)) {
          throw new HondaRomReadError("ROM_READ_ECHO_MISMATCH", "The K-Line request echo did not match the ROM READ request.");
        }

        const header = await readExactly(this.transport, 2, this.timeoutMs, signal);
        const frameLength = header[1];
        if (frameLength < 3 || frameLength > 255) {
          throw new HondaRomReadError("ROM_READ_BAD_LENGTH", `Invalid Honda ROM READ response frame length: ${frameLength}.`);
        }
        const remainder = await readExactly(this.transport, frameLength - 2, this.timeoutMs, signal);
        const payload = parseHondaRomReadResponse(concatBytes(header, remainder));
        if (payload.length < expectedBytes) {
          throw new HondaRomReadError("ROM_READ_SHORT_BLOCK", `ROM READ block at 0x${address.toString(16)} returned ${payload.length} bytes; ${expectedBytes} were requested.`);
        }
        return Uint8Array.from(payload.subarray(0, expectedBytes));
      } catch (error) {
        lastError = error;
        await this.transport.drain?.();
        if (error?.code === "ROM_READ_ABORTED" || attempt >= this.retries) throw error;
      }
    }
    throw lastError || new HondaRomReadError("ROM_READ_FAILED", "Honda ROM READ failed.");
  }

  async readRom(addressInput, lengthInput, { onProgress, signal } = {}) {
    const range = validateHondaRomRange(addressInput, lengthInput);
    const result = new Uint8Array(range.length);
    let offset = 0;
    while (offset < range.length) {
      if (signal?.aborted) throw new HondaRomReadError("ROM_READ_ABORTED", "ROM READ was cancelled; no partial .bin was created.");
      const requestedBytes = Math.min(ROM_READ_CHUNK_BYTES, range.length - offset);
      const block = await this.readChunk(range.address + offset, requestedBytes, signal);
      result.set(block, offset);
      offset += requestedBytes;
      if (typeof onProgress === "function") onProgress(offset, range.length);
    }
    return result;
  }
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes || []) {
    crc ^= Number(value) & 0xff;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0").toUpperCase();
}

module.exports = Object.freeze({
  ADDRESS_LIMIT,
  MAX_ROM_READ_BYTES,
  ROM_READ_CHUNK_BYTES,
  HondaRomReadError,
  HondaRomReader,
  buildHondaRomReadRequest,
  checksum8bitHonda,
  crc32,
  parseHondaRomReadResponse,
  validateHondaRomRange
});
