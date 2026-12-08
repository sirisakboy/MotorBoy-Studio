"use strict";

const { createHash, createHmac, randomUUID } = require("node:crypto");

function createSandboxControlPlaneClient(options = {}) {
  const {
    baseUrl,
    controlSecret,
    adminSecret,
    fetchImpl = globalThis.fetch,
    now = () => Date.now(),
    makeNonce = randomUUID
  } = options;

  if (typeof baseUrl !== "string" || !baseUrl.startsWith("https://")) {
    throw new TypeError("A valid HTTPS control-plane baseUrl is required");
  }
  if (typeof controlSecret !== "string" || controlSecret.length < 32) {
    throw new TypeError("A controlSecret of at least 32 characters is required");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");

  async function request(method, path, payload, admin = false) {
    if (!path.startsWith("/v1/")) throw new TypeError("Invalid control-plane path");
    const secret = admin ? adminSecret : controlSecret;
    if (typeof secret !== "string" || secret.length < 32) {
      throw new TypeError(admin ? "An adminSecret of at least 32 characters is required" : "Invalid control secret");
    }
    const verb = method.toUpperCase();
    const body = verb === "GET" ? "" : JSON.stringify(payload ?? {});
    const timestamp = String(now());
    const nonce = makeNonce();
    const bodyHash = createHash("sha256").update(body).digest("hex");
    const canonical = [timestamp, nonce, verb, path, bodyHash].join("\n");
    const signature = createHmac("sha256", secret).update(canonical).digest("hex");
    const response = await fetchImpl(new URL(path, baseUrl), {
      method: verb,
      headers: {
        "x-mb-timestamp": timestamp,
        "x-mb-nonce": nonce,
        "x-mb-signature": signature,
        ...(verb === "GET" ? {} : { "content-type": "application/json" })
      },
      ...(verb === "GET" ? {} : { body })
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("Control plane returned an invalid response");
    }
    if (!response.ok) {
      const error = new Error(result.error || "Control plane request failed");
      error.status = response.status;
      error.code = result.error || "control_plane_error";
      if (result.resource) error.resource = result.resource;
      if (result.cap !== undefined) error.cap = result.cap;
      throw error;
    }
    return result;
  }

  return Object.freeze({
    acquireLease: ({ leaseId = randomUUID(), ttlSeconds = 2700 } = {}) =>
      request("POST", "/v1/lease/acquire", { leaseId, ttlSeconds }),
    releaseLease: leaseId =>
      request("POST", "/v1/lease/release", { leaseId }),
    readQuota: () =>
      request("GET", "/v1/quota"),
    reserveUsage: ({ reservationId = randomUUID(), jobId, leaseId, requested }) =>
      request("POST", "/v1/usage/reserve", { reservationId, jobId, leaseId, requested }),
    commitUsage: ({ reservationId, actual = {} }) =>
      request("POST", "/v1/usage/commit", { reservationId, actual }),
    cancelUsage: reservationId =>
      request("POST", "/v1/usage/cancel", { reservationId }),
    updateQuotaSnapshot: snapshot =>
      request("PUT", "/v1/admin/quota-snapshot", { snapshot }, true)
  });
}

module.exports = { createSandboxControlPlaneClient };
