"use strict";

// TunerPro XDF (V5 XML) reader/editor for offline BIN work.
// Pure functions: no ECU I/O, no eval, no network. Writes only touch the
// in-memory image the caller passes in.

const { readInt, writeInt } = require("./bin-tools.js");

class XdfError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "XdfError";
    this.code = code;
  }
}

// ---- tiny tolerant XML parser ---------------------------------------------

const ENTITIES = { "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": "\"", "&apos;": "'" };
function decodeEntities(text) {
  return String(text).replace(/&(lt|gt|amp|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (m, _n, dec, hex) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return ENTITIES[m.toLowerCase()] || m;
  });
}

function parseXml(source) {
  const text = String(source || "").replace(/^\uFEFF/, "");
  const root = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const tagRe = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(text))) {
    const top = stack[stack.length - 1];
    top.text += decodeEntities(text.slice(last, m.index));
    last = tagRe.lastIndex;
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (!m[3]) continue; // comment / PI / doctype
    if (m[2]) {
      if (stack.length > 1 && top.name === m[3]) stack.pop();
      else throw new XdfError("bad_xml", `Unexpected closing tag </${m[3]}>`);
      continue;
    }
    const node = { name: m[3], attrs: {}, children: [], text: "" };
    const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(m[4] || ""))) node.attrs[a[1]] = decodeEntities(a[2] !== undefined ? a[2] : a[3]);
    top.children.push(node);
    if (!m[5]) stack.push(node);
  }
  if (stack.length !== 1) throw new XdfError("bad_xml", `Unclosed tag <${stack[stack.length - 1].name}>`);
  return root;
}

const child = (node, name) => node.children.find((c) => c.name === name);
const children = (node, name) => node.children.filter((c) => c.name === name);
const textOf = (node, name) => {
  const c = child(node, name);
  return c ? c.text.trim() : "";
};

function num(value, fallback = 0) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const n = Number(String(value).trim());
  return Number.isFinite(n) ? n : fallback;
}

// ---- safe expression evaluator (replaces eval for MATH equations) ---------

const FUNCS = {
  abs: Math.abs, sqrt: Math.sqrt, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  min: Math.min, max: Math.max, pow: Math.pow, log: Math.log, exp: Math.exp
};

function compileEquation(equation) {
  const src = String(equation || "X");
  const tokens = [];
  const re = /\s*(0x[0-9a-f]+|\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_]\w*|[-+*/%^(),])/giy;
  let pos = 0;
  let t;
  while (pos < src.length && (t = re.exec(src))) { tokens.push(t[1]); pos = re.lastIndex; }
  if (src.slice(pos).trim()) throw new XdfError("bad_equation", `Cannot parse equation: ${src}`);

  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  function primary() {
    const tok = next();
    if (tok === undefined) throw new XdfError("bad_equation", `Unexpected end of equation: ${src}`);
    if (tok === "(") { const e = expr(); if (next() !== ")") throw new XdfError("bad_equation", `Missing ) in: ${src}`); return e; }
    if (/^(0x[0-9a-f]+|\d|\.\d)/i.test(tok)) { const v = Number(tok); return () => v; }
    if (/^[A-Za-z_]/.test(tok)) {
      if (peek() === "(") {
        const fn = FUNCS[tok.toLowerCase()];
        if (!fn) throw new XdfError("bad_equation", `Unsupported function ${tok} in: ${src}`);
        next();
        const args = [];
        if (peek() !== ")") { do { args.push(expr()); } while (peek() === "," && next()); }
        if (next() !== ")") throw new XdfError("bad_equation", `Missing ) in: ${src}`);
        return (vars) => fn(...args.map((a) => a(vars)));
      }
      return (vars) => {
        if (!(tok in vars)) throw new XdfError("bad_equation", `Unknown variable ${tok} in: ${src}`);
        return vars[tok];
      };
    }
    throw new XdfError("bad_equation", `Unexpected token ${tok} in: ${src}`);
  }
  function unary() { if (peek() === "-") { next(); const e = unary(); return (v) => -e(v); } if (peek() === "+") { next(); return unary(); } return primary(); }
  function power() { const base = unary(); if (peek() === "^") { next(); const exp = power(); return (v) => Math.pow(base(v), exp(v)); } return base; }
  function term() {
    let left = power();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = next(); const right = power(); const l = left;
      left = op === "*" ? (v) => l(v) * right(v) : op === "/" ? (v) => l(v) / right(v) : (v) => l(v) % right(v);
    }
    return left;
  }
  function expr() {
    let left = term();
    while (peek() === "+" || peek() === "-") {
      const op = next(); const right = term(); const l = left;
      left = op === "+" ? (v) => l(v) + right(v) : (v) => l(v) - right(v);
    }
    return left;
  }
  const fn = expr();
  if (i !== tokens.length) throw new XdfError("bad_equation", `Trailing tokens in equation: ${src}`);
  return (x) => fn({ X: x, x });
}

// ---- XDF model --------------------------------------------------------------

function parseEmbedded(node) {
  const e = child(node, "EMBEDDEDDATA");
  if (!e) return null;
  const flags = num(e.attrs.mmedtypeflags, 0);
  const bits = num(e.attrs.mmedelementsizebits, 8);
  return {
    address: num(e.attrs.mmedaddress, 0),
    bits,
    signed: Boolean(flags & 1),
    lsb: Boolean(flags & 2),
    rowCount: num(e.attrs.mmedrowcount, 0),
    colCount: num(e.attrs.mmedcolcount, 0),
    majorStrideBits: num(e.attrs.mmedmajorstridebits, -1),
    minorStrideBits: num(e.attrs.mmedminorstridebits, -1)
  };
}

function parseAxis(node) {
  const labels = children(node, "LABEL").map((l) => ({ index: num(l.attrs.index, 0), value: l.attrs.value }));
  const math = child(node, "MATH");
  return {
    id: node.attrs.id || "",
    embedded: parseEmbedded(node),
    indexCount: num(textOf(node, "indexcount"), 0),
    units: textOf(node, "units"),
    decimals: num(textOf(node, "decimalpl"), 2),
    equation: math ? math.attrs.equation || "X" : "X",
    labels
  };
}

function parseXdf(source) {
  const root = parseXml(source);
  const fmt = root.children.find((c) => c.name === "XDFFORMAT");
  if (!fmt) throw new XdfError("not_xdf", "Missing <XDFFORMAT> root (only TunerPro V5 XML XDF is supported)");
  const header = child(fmt, "XDFHEADER");
  const base = header ? child(header, "BASEOFFSET") : null;
  const baseOffset = { offset: num(base && base.attrs.offset, 0), subtract: num(base && base.attrs.subtract, 0) === 1 };

  const tables = children(fmt, "XDFTABLE").map((t) => {
    const axes = Object.fromEntries(children(t, "XDFAXIS").map((a) => [a.attrs.id, parseAxis(a)]));
    if (!axes.z || !axes.z.embedded) throw new XdfError("bad_table", `Table "${textOf(t, "title")}" has no z axis data`);
    return { kind: "table", id: t.attrs.uniqueid || "", title: textOf(t, "title"), description: textOf(t, "description"), axes };
  });
  const constants = children(fmt, "XDFCONSTANT").map((c) => {
    const math = child(c, "MATH");
    const embedded = parseEmbedded(c);
    if (!embedded) throw new XdfError("bad_constant", `Constant "${textOf(c, "title")}" has no data`);
    return {
      kind: "constant", id: c.attrs.uniqueid || "", title: textOf(c, "title"), description: textOf(c, "description"),
      embedded, units: textOf(c, "units"), decimals: num(textOf(c, "decimalpl"), 2),
      equation: math ? math.attrs.equation || "X" : "X"
    };
  });
  return {
    title: header ? textOf(header, "deftitle") : "",
    baseOffset,
    tables,
    constants,
    find(title) {
      const key = String(title).toLowerCase();
      return tables.find((t) => t.title.toLowerCase() === key) || constants.find((c) => c.title.toLowerCase() === key) || null;
    }
  };
}

function fileAddress(xdf, address) {
  const { offset, subtract } = xdf.baseOffset;
  return subtract ? address - offset : address + offset;
}

// ---- layout / spans -----------------------------------------------------------

function tableLayout(xdf, table) {
  const z = table.axes.z.embedded;
  const cols = (table.axes.x && table.axes.x.indexCount) || z.colCount || 1;
  const rows = (table.axes.y && table.axes.y.indexCount) || z.rowCount || 1;
  const elem = z.bits / 8;
  const minor = z.minorStrideBits > 0 ? z.minorStrideBits / 8 : elem;
  const major = z.majorStrideBits > 0 ? z.majorStrideBits / 8 : cols * minor;
  const base = fileAddress(xdf, z.address);
  return { rows, cols, elem, minor, major, base, bits: z.bits, signed: z.signed, lsb: z.lsb };
}

function cellAddress(layout, row, col) {
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || row >= layout.rows || col >= layout.cols) {
    throw new XdfError("bad_cell", `Cell [${row},${col}] is outside ${layout.rows}x${layout.cols}`);
  }
  return layout.base + row * layout.major + col * layout.minor;
}

// Byte span covered by a table/constant, for highlighting in a BIN viewer.
function span(xdf, def) {
  if (def.kind === "constant") {
    return { address: fileAddress(xdf, def.embedded.address), length: def.embedded.bits / 8 };
  }
  const l = tableLayout(xdf, def);
  const last = cellAddress(l, l.rows - 1, l.cols - 1);
  return { address: l.base, length: last + l.elem - l.base };
}

// ---- physical <-> raw ----------------------------------------------------------

function makeConverter(equation, bits, signed) {
  const forward = compileEquation(equation);
  const f0 = forward(0);
  const f1 = forward(1);
  const slope = f1 - f0;
  const min = signed ? -(2 ** (bits - 1)) : 0;
  const max = signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1;
  const linear = Number.isFinite(slope) && slope !== 0 && Math.abs(forward(max) - (f0 + slope * max)) < 1e-9 * Math.max(1, Math.abs(slope * max));
  return {
    toPhysical: forward,
    toRaw(physical) {
      if (!Number.isFinite(physical)) throw new XdfError("bad_value", "Value must be a finite number");
      let raw;
      if (linear) raw = Math.round((physical - f0) / slope);
      else {
        let best = min; let bestErr = Infinity;
        for (let r = min; r <= max; r += 1) { const err = Math.abs(forward(r) - physical); if (err < bestErr) { bestErr = err; best = r; } }
        raw = best;
      }
      if (raw < min || raw > max) throw new XdfError("value_out_of_range", `Value ${physical} is outside the representable range`);
      return raw;
    }
  };
}

const round = (v, d) => { const p = 10 ** Math.max(0, d); return Math.round(v * p) / p; };

function readAxisValues(xdf, axis, bin, count) {
  if (axis.embedded) {
    const e = axis.embedded;
    const conv = makeConverter(axis.equation, e.bits, e.signed);
    const step = e.minorStrideBits > 0 ? e.minorStrideBits / 8 : e.bits / 8;
    const base = fileAddress(xdf, e.address);
    return Array.from({ length: count }, (_v, i) => round(conv.toPhysical(readInt(bin, base + i * step, e.bits, e)), axis.decimals));
  }
  const labels = [...axis.labels].sort((a, b) => a.index - b.index).map((l) => (Number.isFinite(Number(l.value)) ? Number(l.value) : l.value));
  return Array.from({ length: count }, (_v, i) => (i < labels.length ? labels[i] : i));
}

function readTable(xdf, table, bin) {
  const l = tableLayout(xdf, table);
  const z = table.axes.z;
  const conv = makeConverter(z.equation, l.bits, l.signed);
  const raw = [];
  const values = [];
  for (let r = 0; r < l.rows; r += 1) {
    const rawRow = []; const valRow = [];
    for (let c = 0; c < l.cols; c += 1) {
      const rv = readInt(bin, cellAddress(l, r, c), l.bits, { signed: l.signed, lsb: l.lsb });
      rawRow.push(rv);
      valRow.push(round(conv.toPhysical(rv), z.decimals));
    }
    raw.push(rawRow); values.push(valRow);
  }
  return {
    title: table.title, rows: l.rows, cols: l.cols, units: z.units,
    xAxis: table.axes.x ? readAxisValues(xdf, table.axes.x, bin, l.cols) : [],
    yAxis: table.axes.y ? readAxisValues(xdf, table.axes.y, bin, l.rows) : [],
    xUnits: table.axes.x ? table.axes.x.units : "", yUnits: table.axes.y ? table.axes.y.units : "",
    raw, values, span: span(xdf, table)
  };
}

// Edits the in-memory image only. Returns { address, raw, value }.
function writeCell(xdf, table, bin, row, col, physical) {
  const l = tableLayout(xdf, table);
  const conv = makeConverter(table.axes.z.equation, l.bits, l.signed);
  const raw = conv.toRaw(physical);
  const address = cellAddress(l, row, col);
  writeInt(bin, address, raw, l.bits, { signed: l.signed, lsb: l.lsb });
  return { address, raw, value: round(conv.toPhysical(raw), table.axes.z.decimals) };
}

function readConstant(xdf, constant, bin) {
  const e = constant.embedded;
  const conv = makeConverter(constant.equation, e.bits, e.signed);
  const address = fileAddress(xdf, e.address);
  const raw = readInt(bin, address, e.bits, e);
  return { title: constant.title, address, raw, value: round(conv.toPhysical(raw), constant.decimals), units: constant.units };
}

function writeConstant(xdf, constant, bin, physical) {
  const e = constant.embedded;
  const conv = makeConverter(constant.equation, e.bits, e.signed);
  const raw = conv.toRaw(physical);
  const address = fileAddress(xdf, e.address);
  writeInt(bin, address, raw, e.bits, e);
  return { address, raw, value: round(conv.toPhysical(raw), constant.decimals) };
}

module.exports = {
  XdfError, parseXml, parseXdf, compileEquation,
  fileAddress, tableLayout, span,
  readTable, writeCell, readConstant, writeConstant
};
