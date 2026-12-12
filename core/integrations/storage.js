"use strict";

const { getFirebaseAdminBucket, resolveFirebaseAdminOptions } = require("./firebase-admin");
const { sha256 } = require("./auth");

const UPLOAD_TTL_MS = 5 * 60_000;
const DOWNLOAD_TTL_MS = 60_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = Object.freeze(new Set([
  "image/avif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf"
]));

function storageStatus(env = process.env) {
  const firebase = resolveFirebaseAdminOptions(env);
  const bucket = typeof env.MOTORBOY_INTEGRATION_STORAGE_BUCKET === "string"
    ? env.MOTORBOY_INTEGRATION_STORAGE_BUCKET.trim()
    : "";
  return Object.freeze({
    configured: Boolean(firebase.ok && bucket),
    bucketConfigured: Boolean(bucket),
    identityConfigured: firebase.ok
  });
}

function safeFileName(value) {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .replace(/[\\/\u0000-\u001f\u007f]/g, "_")
    .replace(/^\.+$/, "")
    .slice(0, 120);
}

function createIntegrationStorage({ env = process.env, bucketProvider = getFirebaseAdminBucket } = {}) {
  async function getBucket() {
    return bucketProvider(env);
  }

  async function createUploadPolicy({ objectPath, contentType, sizeBytes, projectId, fileId, principalFingerprint }) {
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) return { ok: false, reason: "file_type_not_allowed" };
    if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
      return { ok: false, reason: "file_size_not_allowed" };
    }
    const bucketResult = await getBucket();
    if (!bucketResult.ok) return bucketResult;
    const projectHash = sha256(projectId).toString("hex").slice(0, 32);
    const principalHash = sha256(principalFingerprint).toString("hex").slice(0, 32);
    const metadataFields = {
      "x-goog-meta-motorboy-project": projectHash,
      "x-goog-meta-motorboy-file": fileId,
      "x-goog-meta-motorboy-principal": principalHash,
      "x-goog-meta-motorboy-version": "v1"
    };
    const file = bucketResult.bucket.file(objectPath);
    const expiresAt = Date.now() + UPLOAD_TTL_MS;
    try {
      const [policy] = await file.generateSignedPostPolicyV4({
        expires: new Date(expiresAt),
        conditions: [["content-length-range", sizeBytes, sizeBytes]],
        fields: {
          "Content-Type": contentType,
          "Cache-Control": "private, no-store",
          ...metadataFields
        }
      });
      if (!policy?.url || typeof policy.url !== "string" || !policy.fields || typeof policy.fields !== "object") {
        return { ok: false, reason: "storage_upload_policy_invalid" };
      }
      return {
        ok: true,
        upload: {
          method: "POST",
          url: policy.url,
          fields: policy.fields,
          expiresAt: new Date(expiresAt).toISOString()
        },
        verification: { projectHash, principalHash }
      };
    } catch {
      return { ok: false, reason: "storage_upload_signing_failed" };
    }
  }

  async function getObjectMetadata(objectPath) {
    const bucketResult = await getBucket();
    if (!bucketResult.ok) return bucketResult;
    try {
      const [metadata] = await bucketResult.bucket.file(objectPath).getMetadata();
      return { ok: true, metadata };
    } catch (error) {
      if (Number(error?.code) === 404 || error?.code === "ENOENT") return { ok: false, reason: "storage_object_not_found" };
      return { ok: false, reason: "storage_metadata_unavailable" };
    }
  }

  async function readObjectPrefix(objectPath, maxBytes = 32) {
    const bucketResult = await getBucket();
    if (!bucketResult.ok) return bucketResult;
    const boundedBytes = Math.max(8, Math.min(64, Math.floor(Number(maxBytes) || 32)));
    try {
      const chunks = [];
      let total = 0;
      const stream = bucketResult.bucket.file(objectPath).createReadStream({ start: 0, end: boundedBytes - 1 });
      for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const remaining = boundedBytes - total;
        if (remaining > 0) chunks.push(buffer.subarray(0, remaining));
        total += buffer.length;
      }
      return { ok: true, prefix: Buffer.concat(chunks).subarray(0, boundedBytes) };
    } catch {
      return { ok: false, reason: "storage_prefix_unavailable" };
    }
  }

  async function signDownload(objectPath, contentType, generation) {
    const bucketResult = await getBucket();
    if (!bucketResult.ok) return bucketResult;
    const expiresAt = Date.now() + DOWNLOAD_TTL_MS;
    try {
      const [url] = await bucketResult.bucket.file(objectPath).getSignedUrl({
        action: "read",
        version: "v4",
        expires: new Date(expiresAt),
        responseType: contentType,
        responseDisposition: 'attachment; filename="motorboy-file"',
        ...(generation ? { queryParams: { generation: String(generation) } } : {})
      });
      if (typeof url !== "string" || !url.startsWith("https://")) {
        return { ok: false, reason: "storage_download_url_invalid" };
      }
      return { ok: true, url, expiresAt: new Date(expiresAt).toISOString() };
    } catch {
      return { ok: false, reason: "storage_download_signing_failed" };
    }
  }

  async function deleteObject(objectPath) {
    const bucketResult = await getBucket();
    if (!bucketResult.ok) return bucketResult;
    try {
      await bucketResult.bucket.file(objectPath).delete({ ignoreNotFound: true });
      return { ok: true };
    } catch {
      return { ok: false, reason: "storage_delete_failed" };
    }
  }

  return Object.freeze({
    status: storageStatus(env),
    createUploadPolicy,
    getObjectMetadata,
    readObjectPrefix,
    signDownload,
    deleteObject
  });
}

module.exports = {
  UPLOAD_TTL_MS,
  DOWNLOAD_TTL_MS,
  MAX_FILE_BYTES,
  ALLOWED_CONTENT_TYPES,
  storageStatus,
  safeFileName,
  createIntegrationStorage
};
