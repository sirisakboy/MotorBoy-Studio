"use strict";

// Offline BIN helpers. Pure functions only: no serial, no network, no ECU I/O.

class BinError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BinError";
    this.code = code;
  }
}

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input && input.buffer instanceof ArrayBuffer) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new BinError("invalid_input", "Expected a Uint8Array/Buffer");
}

function assertRange(bytes, address, length) {
  if (!Number.isInteger(address) || address < 0 || !Number.isInteger(length) || length < 1 || address + length > bytes.length) {
    throw new BinError("out_of_range", `Range 0x${Number(address).toString(16)}+${length} is outside the ${bytes.length}-byte image`);
  }
}

// bits: 8 | 16 | 32. lsb=true -> little endian (XDF mmedtypeflags bit 1).
function readInt(input, address, bits = 8, { signed = false, lsb = false } = {}) {
  const bytes = toBytes(input);
  if (![8, 16, 32].includes(bits)) throw new BinError("unsupported_width", `Unsupported element size: ${bits} bits`);
  const size = bits / 8;
  assertRange(bytes, address, size);
  let value = 0;
  for (let i = 0; i < size; i += 1) {
    const byte = bytes[lsb ? address + size - 1 - i : address + i];
    value = value * 256 + byte;
  }
  if (signed && value >= 2 ** (bits - 1)) value -= 2 ** bits;
  return value;
}

function writeInt(input, address, value, bits = 8, { signed = false, lsb = false } = {}) {
  const bytes = toBytes(input);
  if (![8, 16, 32].includes(bits)) throw new BinError("unsupported_width", `Unsupported element size: ${bits} bits`);
  const size = bits / 8;
  assertRange(bytes, address, size);
  const min = signed ? -(2 ** (bits - 1)) : 0;
  const max = signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BinError("value_out_of_range", `Raw value ${value} does not fit ${signed ? "signed" : "unsigned"} ${bits}-bit`);
  }
  let raw = value < 0 ? value + 2 ** bits : value;
  for (let i = 0; i < size; i += 1) {
    bytes[lsb ? address + i : address + size - 1 - i] = raw % 256;
    raw = Math.floor(raw / 256);
  }
  return value;
}

function slice(input, address, length) {
  const bytes = toBytes(input);
  assertRange(bytes, address, length);
  return bytes.subarray(address, address + length);
}

// ---- checksums -------------------------------------------------------------

let crcTable = null;
function crc32(input, start = 0, end) {
  const bytes = toBytes(input);
  const stop = end === undefined ? bytes.length : end;
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let j = 0; j < 8; j += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
      crcTable[i] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < stop; i += 1) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function crc16Modbus(input, start = 0, end) {
  const bytes = toBytes(input);
  const stop = end === undefined ? bytes.length : end;
  let c = 0xffff;
  for (let i = start; i < stop; i += 1) {
    c ^= bytes[i];
    for (let j = 0; j < 8; j += 1) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
  }
  return c & 0xffff;
}

function sum8(input, start = 0, end) {
  const bytes = toBytes(input);
  const stop = end === undefined ? bytes.length : end;
  let s = 0;
  for (let i = start; i < stop; i += 1) s = (s + bytes[i]) & 0xff;
  return s;
}

function xor8(input, start = 0, end) {
  const bytes = toBytes(input);
  const stop = end === undefined ? bytes.length : end;
  let x = 0;
  for (let i = start; i < stop; i += 1) x ^= bytes[i];
  return x;
}

// Two's-complement byte so that sum8(range) + value === 0 (mod 256).
function twosComplement8(input, start = 0, end) {
  return (0x100 - sum8(input, start, end)) & 0xff;
}

// ---- diff ------------------------------------------------------------------

// Returns contiguous changed ranges between two equal-length images.
function diff(a, b) {
  const x = toBytes(a);
  const y = toBytes(b);
  if (x.length !== y.length) throw new BinError("size_mismatch", `Image sizes differ: ${x.length} vs ${y.length}`);
  const ranges = [];
  let start = -1;
  for (let i = 0; i <= x.length; i += 1) {
    const changed = i < x.length && x[i] !== y[i];
    if (changed && start < 0) start = i;
    if (!changed && start >= 0) {
      ranges.push({ address: start, length: i - start });
      start = -1;
    }
  }
  return { changedBytes: ranges.reduce((n, r) => n + r.length, 0), ranges };
}

module.exports = {
  BinError,
  readInt,
  writeInt,
  slice,
  crc32,
  crc16Modbus,
  sum8,
  xor8,
  twosComplement8,
  diff
};
