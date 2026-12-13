const test = require("node:test");
const assert = require("node:assert/strict");

const bin = require("../core/ecu/bin-tools.js");
const xdf = require("../core/ecu/xdf-engine.js");

const XDF = `<?xml version="1.0" encoding="ISO-8859-1"?>
<XDFFORMAT version="1.60">
  <XDFHEADER>
    <deftitle>Synthetic test definition</deftitle>
    <BASEOFFSET offset="16" subtract="1" />
  </XDFHEADER>
  <XDFTABLE uniqueid="0x1" flags="0x30">
    <title>Fuel &amp; Test MAP</title>
    <XDFAXIS id="x" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x110" mmedelementsizebits="8" mmedcolcount="3" />
      <units>RPM</units><indexcount>3</indexcount><decimalpl>0</decimalpl>
      <MATH equation="X*100"><VAR id="X" /></MATH>
    </XDFAXIS>
    <XDFAXIS id="y" uniqueid="0x0">
      <units>TPS</units><indexcount>2</indexcount>
      <LABEL index="0" value="10" /><LABEL index="1" value="50" />
    </XDFAXIS>
    <XDFAXIS id="z" uniqueid="0x0">
      <EMBEDDEDDATA mmedaddress="0x120" mmedelementsizebits="8" mmedmajorstridebits="-1" mmedminorstridebits="-1" />
      <units>ms</units><decimalpl>1</decimalpl>
      <MATH equation="X*0.1"><VAR id="X" /></MATH>
    </XDFAXIS>
  </XDFTABLE>
  <XDFCONSTANT uniqueid="0x2">
    <title>Rev limiter</title>
    <EMBEDDEDDATA mmedaddress="0x140" mmedelementsizebits="16" mmedtypeflags="0x02" />
    <units>rpm</units><decimalpl>0</decimalpl>
    <MATH equation="X*2"><VAR id="X" /></MATH>
  </XDFCONSTANT>
  <XDFCONSTANT uniqueid="0x3">
    <title>Temp offset</title>
    <EMBEDDEDDATA mmedaddress="0x150" mmedelementsizebits="8" mmedtypeflags="0x01" />
    <MATH equation="(X-40)/2"><VAR id="X" /></MATH>
  </XDFCONSTANT>
</XDFFORMAT>`;

// File address = xdf address - 16 (BASEOFFSET subtract).
function makeImage() {
  const img = new Uint8Array(0x200);
  img.set([5, 10, 20], 0x100);                 // x axis raw -> 500,1000,2000 rpm
  img.set([10, 20, 30, 40, 50, 60], 0x110);    // z raw -> 1.0..6.0 ms
  img.set([0x10, 0x27], 0x130);                // 0x2710 little-endian = 10000 -> 20000?  (X*2)
  img[0x140] = 0xf6;                           // signed -10 -> (-10-40)/2 = -25
  return img;
}

test("parseXdf reads header, base offset, tables and constants", () => {
  const def = xdf.parseXdf(XDF);
  assert.equal(def.title, "Synthetic test definition");
  assert.deepEqual(def.baseOffset, { offset: 16, subtract: true });
  assert.equal(def.tables.length, 1);
  assert.equal(def.constants.length, 2);
  assert.equal(def.tables[0].title, "Fuel & Test MAP");
  assert.equal(def.find("rev limiter").kind, "constant");
});

test("readTable applies base offset, axis math and static labels", () => {
  const def = xdf.parseXdf(XDF);
  const t = xdf.readTable(def, def.tables[0], makeImage());
  assert.equal(t.rows, 2);
  assert.equal(t.cols, 3);
  assert.deepEqual(t.xAxis, [500, 1000, 2000]);
  assert.deepEqual(t.yAxis, [10, 50]);
  assert.deepEqual(t.raw, [[10, 20, 30], [40, 50, 60]]);
  assert.deepEqual(t.values, [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(t.span, { address: 0x110, length: 6 });
});

test("writeCell edits the in-memory image through inverse math", () => {
  const def = xdf.parseXdf(XDF);
  const img = makeImage();
  const out = xdf.writeCell(def, def.tables[0], img, 1, 2, 7.5);
  assert.deepEqual(out, { address: 0x115, raw: 75, value: 7.5 });
  assert.equal(img[0x115], 75);
  assert.equal(xdf.readTable(def, def.tables[0], img).values[1][2], 7.5);
  assert.throws(() => xdf.writeCell(def, def.tables[0], img, 0, 0, 99), { code: "value_out_of_range" });
  assert.throws(() => xdf.writeCell(def, def.tables[0], img, 5, 0, 1), { code: "bad_cell" });
});

test("constants honour endianness, signedness and offset", () => {
  const def = xdf.parseXdf(XDF);
  const img = makeImage();
  const rev = xdf.readConstant(def, def.find("Rev limiter"), img);
  assert.equal(rev.raw, 0x2710);
  assert.equal(rev.value, 20000);
  const temp = xdf.readConstant(def, def.find("Temp offset"), img);
  assert.equal(temp.raw, -10);
  assert.equal(temp.value, -25);
  xdf.writeConstant(def, def.find("Rev limiter"), img, 21000);
  assert.equal(bin.readInt(img, 0x130, 16, { lsb: true }), 10500);
});

test("equation evaluator is safe and strict", () => {
  assert.equal(xdf.compileEquation("(X-128)/2+max(1,2)^2")(130), 5);
  assert.equal(xdf.compileEquation("-X*0x10")(2), -32);
  assert.throws(() => xdf.compileEquation("process.exit()"), { code: "bad_equation" });
  assert.throws(() => xdf.compileEquation("X +")(1), { code: "bad_equation" });
  assert.throws(() => xdf.compileEquation("Y*2")(1), { code: "bad_equation" });
});

test("parseXdf rejects non-XDF and malformed input", () => {
  assert.throws(() => xdf.parseXdf("<foo/>"), { code: "not_xdf" });
  assert.throws(() => xdf.parseXdf("<XDFFORMAT><XDFTABLE></XDFFORMAT>"), { code: "bad_xml" });
});

test("bin-tools: checksums, bounds and diff", () => {
  const data = Uint8Array.from([1, 2, 3, 4]);
  assert.equal(bin.crc32(Uint8Array.from(Buffer.from("123456789"))), 0xcbf43926);
  assert.equal(bin.crc16Modbus(Uint8Array.from(Buffer.from("123456789"))), 0x4b37);
  assert.equal(bin.sum8(data), 10);
  assert.equal(bin.xor8(data), 4);
  assert.equal((bin.sum8(data) + bin.twosComplement8(data)) & 0xff, 0);
  assert.throws(() => bin.readInt(data, 3, 16), { code: "out_of_range" });
  assert.throws(() => bin.writeInt(data, 0, 300, 8), { code: "value_out_of_range" });
  const b = Uint8Array.from(data);
  b[1] = 9; b[3] = 9;
  assert.deepEqual(bin.diff(data, b), { changedBytes: 2, ranges: [{ address: 1, length: 1 }, { address: 3, length: 1 }] });
  assert.throws(() => bin.diff(data, Uint8Array.from([1])), { code: "size_mismatch" });
});
