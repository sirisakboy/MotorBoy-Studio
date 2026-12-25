"use strict";

const crypto = require("node:crypto");

const BASE32_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PRODUCT_KEY_BODY = "[0-9A-HJKMNP-TV-Z]";
const PRODUCT_KEY_PATTERN = new RegExp(`^MBK1-(?:${PRODUCT_KEY_BODY}{5}-){4}${PRODUCT_KEY_BODY}{6}$`);
const COMPACT_PRODUCT_KEY_PATTERN = new RegExp(`^MBK1${PRODUCT_KEY_BODY}{26}$`);
const DEVICE_KEY_TYPE = "android-keystore-ec-p256";
const RECEIPT_PREFIX = "mblic1";
const PRIVATE_KEY_ENV = "STUDIO_LICENSE_SIGNING_PRIVATE_KEY";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest();
}

function encodeCrockfordBase32(bytes) {
  let accumulator = 0;
  let bits = 0;
  let encoded = "";
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += BASE32_ALPHABET[(accumulator >>> bits) & 31];
      accumulator &= (1 << bits) - 1;
    }
  }
  if (bits > 0) encoded += BASE32_ALPHABET[(accumulator << (5 - bits)) & 31];
  return encoded;
}

function formatProductKeyBody(body) {
  return [body.slice(0, 5), body.slice(5, 10), body.slice(10, 15), body.slice(15, 20), body.slice(20, 26)].join("-");
}

function generateProductKey(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(16);
  if (!Buffer.isBuffer(bytes) || bytes.length !== 16) throw new TypeError("Product-key entropy source must return 16 bytes");
  const body = encodeCrockfordBase32(bytes);
  if (body.length !== 26) throw new Error("Product-key encoder returned an invalid length");
  return `MBK1-${formatProductKeyBody(body)}`;
}

function normalizeProductKey(value) {
  if (typeof value !== "string" || value.length > 80) return "";
  const compact = value.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!COMPACT_PRODUCT_KEY_PATTERN.test(compact)) return "";
  return `MBK1-${formatProductKeyBody(compact.slice(4))}`;
}

function hashProductKey(value) {
  const normalized = normalizeProductKey(value);
  return normalized ? sha256(Buffer.from(normalized, "utf8")).toString("hex") : "";
}

function decodeBase64Url(value, { minBytes = 1, maxBytes = 2048 } = {}) {
  if (typeof value !== "string" || value.length === 0 || value.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  let decoded;
  try {
    decoded = Buffer.from(value, "base64url");
  } catch {
    return null;
  }
  if (decoded.length < minBytes || decoded.length > maxBytes || decoded.toString("base64url") !== value) return null;
  return decoded;
}

function parseAndroidDevicePublicKey(encodedPublicKey) {
  const der = decodeBase64Url(encodedPublicKey, { minBytes: 64, maxBytes: 1024 });
  if (!der) return null;
  try {
    const publicKey = crypto.createPublicKey({ key: der, format: "der", type: "spki" });
    if (publicKey.asymmetricKeyType !== "ec" || publicKey.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
    const canonicalDer = publicKey.export({ format: "der", type: "spki" });
    if (!Buffer.isBuffer(canonicalDer) || !canonicalDer.equals(der)) return null;
    return {
      publicKey,
      der: canonicalDer,
      keyType: DEVICE_KEY_TYPE,
      keyHash: sha256(canonicalDer).toString("hex")
    };
  } catch {
    return null;
  }
}

function parseNonce(value) {
  const bytes = decodeBase64Url(value, { minBytes: 32, maxBytes: 32 });
  return bytes ? value : "";
}

function verifyDeviceProof(publicKey, message, signatureValue) {
  const signature = decodeBase64Url(signatureValue, { minBytes: 8, maxBytes: 128 });
  if (!signature || !publicKey) return false;
  try {
    return crypto.verify("sha256", Buffer.from(String(message), "utf8"), publicKey, signature);
  } catch {
    return false;
  }
}

function activationProofMessage(keyHash, nonce) {
  return `motorboy-product-license-activate-v1\n${String(keyHash)}\n${String(nonce)}`;
}

function checkProofMessage(licenseId, deviceKeyHash, nonce) {
  return `motorboy-product-license-check-v1\n${String(licenseId)}\n${String(deviceKeyHash)}\n${String(nonce)}`;
}

function loadLicenseSigningKey(env = process.env) {
  const value = typeof env?.[PRIVATE_KEY_ENV] === "string" ? env[PRIVATE_KEY_ENV].trim() : "";
  if (!value) return null;
  try {
    const pem = value.replace(/\\n/g, "\n");
    const privateKey = crypto.createPrivateKey(pem);
    if (privateKey.asymmetricKeyType !== "ec" || privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
    const publicKey = crypto.createPublicKey(privateKey);
    const publicDer = publicKey.export({ format: "der", type: "spki" });
    if (!Buffer.isBuffer(publicDer)) return null;
    return Object.freeze({
      privateKey,
      publicKey,
      publicKeyPem: publicKey.export({ format: "pem", type: "spki" }).toString(),
      keyId: sha256(publicDer).toString("hex").slice(0, 16)
    });
  } catch {
    return null;
  }
}

function signActivationReceipt(license, deviceKeyHash, signingKey, { now = Date.now, requestNonce } = {}) {
  if (!license || !signingKey?.privateKey || !signingKey?.keyId || !parseNonce(requestNonce)) return "";
  const instant = typeof now === "function" ? now() : now;
  const payload = {
    type: "motorboy-product-license",
    version: 1,
    kid: String(signingKey.keyId),
    licenseId: String(license.id),
    productId: String(license.product_id),
    deviceKeyId: String(deviceKeyHash),
    pairedAt: license.paired_at || null,
    issuedAt: new Date(instant).toISOString(),
    requestNonce,
    offlineAllowed: true
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const message = `${RECEIPT_PREFIX}.${encodedPayload}`;
  try {
    const signature = crypto.sign("sha256", Buffer.from(message, "utf8"), signingKey.privateKey).toString("base64url");
    return `${message}.${signature}`;
  } catch {
    return "";
  }
}

function verifyActivationReceipt(receipt, publicKey) {
  if (typeof receipt !== "string" || receipt.length > 4096 || !publicKey) return null;
  const parts = receipt.split(".");
  if (parts.length !== 3 || parts[0] !== RECEIPT_PREFIX) return null;
  const payloadBytes = decodeBase64Url(parts[1], { minBytes: 16, maxBytes: 2048 });
  const signature = decodeBase64Url(parts[2], { minBytes: 8, maxBytes: 128 });
  if (!payloadBytes || !signature) return null;
  try {
    const valid = crypto.verify("sha256", Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"), publicKey, signature);
    if (!valid) return null;
    const payload = JSON.parse(payloadBytes.toString("utf8"));
    return payload && typeof payload === "object" && payload.type === "motorboy-product-license" && payload.version === 1 && parseNonce(payload.requestNonce)
      ? payload
      : null;
  } catch {
    return null;
  }
}

module.exports = {
  BASE32_ALPHABET,
  PRODUCT_KEY_PATTERN,
  DEVICE_KEY_TYPE,
  RECEIPT_PREFIX,
  PRIVATE_KEY_ENV,
  sha256,
  generateProductKey,
  normalizeProductKey,
  hashProductKey,
  decodeBase64Url,
  parseAndroidDevicePublicKey,
  parseNonce,
  verifyDeviceProof,
  activationProofMessage,
  checkProofMessage,
  loadLicenseSigningKey,
  signActivationReceipt,
  verifyActivationReceipt
};
