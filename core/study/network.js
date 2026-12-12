"use strict";

const dns = require("node:dns/promises");
const { BlockList, isIP } = require("node:net");
const { Agent } = require("undici");

const MAX_DNS_ADDRESSES = 32;
const BLOCKED_IPV4 = new BlockList();
const GLOBAL_IPV6 = new BlockList();
const BLOCKED_IPV6 = new BlockList();

for (const [subnet, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
]) {
  BLOCKED_IPV4.addSubnet(subnet, prefix, "ipv4");
}

GLOBAL_IPV6.addSubnet("2000::", 3, "ipv6");
for (const [subnet, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20]
]) {
  BLOCKED_IPV6.addSubnet(subnet, prefix, "ipv6");
}

function expandIpv6(address) {
  let value = String(address || "").toLowerCase();
  if (value.includes("%") || isIP(value) !== 6) return null;

  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const ipv4 = value.slice(lastColon + 1);
    if (isIP(ipv4) !== 4) return null;
    const octets = ipv4.split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const compression = value.indexOf("::");
  let words;
  if (compression >= 0) {
    const left = value.slice(0, compression).split(":").filter(Boolean);
    const right = value.slice(compression + 2).split(":").filter(Boolean);
    const zeroCount = 8 - left.length - right.length;
    if (zeroCount < 1) return null;
    words = [...left, ...Array(zeroCount).fill("0"), ...right];
  } else {
    words = value.split(":");
  }
  if (words.length !== 8 || words.some((word) => !/^[0-9a-f]{1,4}$/.test(word))) return null;
  return words.map((word) => Number.parseInt(word, 16));
}

function mappedIpv4(address) {
  const words = expandIpv6(address);
  if (!words || !words.slice(0, 5).every((word) => word === 0) || words[5] !== 0xffff) return null;
  return [words[6] >> 8, words[6] & 0xff, words[7] >> 8, words[7] & 0xff].join(".");
}

function isPublicAddress(address) {
  const value = String(address || "");
  const family = isIP(value);
  try {
    if (family === 4) return !BLOCKED_IPV4.check(value, "ipv4");
    if (family !== 6) return false;

    const mapped = mappedIpv4(value);
    if (mapped) return isPublicAddress(mapped);
    return GLOBAL_IPV6.check(value, "ipv6") && !BLOCKED_IPV6.check(value, "ipv6");
  } catch {
    return false;
  }
}

function normalizeLookupHostname(hostname) {
  return String(hostname || "").toLowerCase().replace(/\.$/, "");
}

async function resolvePublicAddresses(hostname, { dnsLookup } = {}) {
  const lookup = typeof dnsLookup === "function" ? dnsLookup : dns.lookup;
  try {
    const result = await lookup(hostname, { all: true, verbatim: true });
    if (!Array.isArray(result) || result.length === 0 || result.length > MAX_DNS_ADDRESSES) {
      return { ok: false, error: "study_dns_resolution_failed" };
    }

    const addresses = [];
    const seen = new Set();
    for (const record of result) {
      const address = typeof record?.address === "string" ? record.address : "";
      const family = isIP(address);
      if (!family || (record.family !== undefined && Number(record.family) !== family)) {
        return { ok: false, error: "study_dns_resolution_failed" };
      }
      if (!isPublicAddress(address)) return { ok: false, error: "local_network_forbidden" };
      const key = `${family}:${address.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      addresses.push({ address, family });
    }
    if (addresses.length === 0) return { ok: false, error: "study_dns_resolution_failed" };
    return { ok: true, addresses };
  } catch {
    return { ok: false, error: "study_dns_resolution_failed" };
  }
}

function createPinnedLookup(hostname, addresses) {
  const expectedHost = normalizeLookupHostname(hostname);
  const pinned = addresses.map(({ address, family }) => ({ address, family }));
  return (requestedHost, options, callback) => {
    let lookupOptions = options;
    let done = callback;
    if (typeof lookupOptions === "function") {
      done = lookupOptions;
      lookupOptions = {};
    }
    const requested = normalizeLookupHostname(requestedHost);
    const family = Number(lookupOptions?.family) || 0;
    const candidates = pinned.filter((record) => !family || record.family === family);
    const error = requested !== expectedHost
      ? Object.assign(new Error("Unexpected hostname for pinned DNS lookup"), { code: "EHOSTUNREACH" })
      : candidates.length === 0
        ? Object.assign(new Error("No pinned address for requested family"), { code: "EAI_ADDRFAMILY" })
        : null;
    queueMicrotask(() => {
      if (error) return done(error);
      if (lookupOptions?.all) return done(null, candidates.map((record) => ({ ...record })));
      return done(null, candidates[0].address, candidates[0].family);
    });
  };
}

function createPinnedDispatcher(hostname, addresses) {
  return new Agent({
    connections: 1,
    pipelining: 0,
    maxCachedSessions: 0,
    autoSelectFamily: true,
    autoSelectFamilyAttemptTimeout: 250,
    connectTimeout: 10_000,
    connect: {
      lookup: createPinnedLookup(hostname, addresses)
    }
  });
}

module.exports = {
  MAX_DNS_ADDRESSES,
  createPinnedDispatcher,
  createPinnedLookup,
  isPublicAddress,
  resolvePublicAddresses
};
