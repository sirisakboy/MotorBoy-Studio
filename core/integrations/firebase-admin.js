"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MAX_SERVICE_ACCOUNT_BYTES = 64 * 1024;
const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/u;

function cleanString(value, maxLength = 4096) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function readServiceAccount(env) {
  const credentialsPath = cleanString(env.FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH, 2048);
  const credentialsJson = typeof env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON === "string"
    ? env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON.trim()
    : "";
  const clientEmail = cleanString(env.FIREBASE_ADMIN_CLIENT_EMAIL, 320);
  const privateKey = typeof env.FIREBASE_ADMIN_PRIVATE_KEY === "string"
    ? env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, "\n").trim()
    : "";

  if (credentialsPath && credentialsJson) {
    return { ok: false, reason: "firebase_admin_credentials_sources_conflict" };
  }
  if ((credentialsPath || credentialsJson) && (clientEmail || privateKey)) {
    return { ok: false, reason: "firebase_admin_credentials_sources_conflict" };
  }
  if (!credentialsPath && !credentialsJson) {
    if (clientEmail || privateKey) {
      if (!clientEmail || !privateKey) {
        return { ok: false, reason: "firebase_admin_credentials_incomplete" };
      }
      return {
        ok: true,
        serviceAccount: { clientEmail, privateKey },
        projectId: ""
      };
    }
    return { ok: true, serviceAccount: null, projectId: "" };
  }

  let serialized = credentialsJson;
  if (credentialsPath) {
    try {
      serialized = fs.readFileSync(path.resolve(credentialsPath), "utf8");
    } catch {
      return { ok: false, reason: "firebase_admin_service_account_unreadable" };
    }
  }
  if (Buffer.byteLength(serialized, "utf8") > MAX_SERVICE_ACCOUNT_BYTES) {
    return { ok: false, reason: "firebase_admin_service_account_invalid" };
  }

  let parsed;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return { ok: false, reason: "firebase_admin_service_account_invalid" };
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !cleanString(parsed.project_id, 128) ||
    !cleanString(parsed.client_email, 320) ||
    !cleanString(parsed.private_key, MAX_SERVICE_ACCOUNT_BYTES)
  ) {
    return { ok: false, reason: "firebase_admin_service_account_invalid" };
  }
  return {
    ok: true,
    serviceAccount: {
      clientEmail: parsed.client_email.trim(),
      privateKey: parsed.private_key.replace(/\\n/g, "\n").trim()
    },
    projectId: parsed.project_id.trim()
  };
}

function resolveFirebaseAdminOptions(env = process.env) {
  const account = readServiceAccount(env);
  if (!account.ok) return account;

  const configuredProjectId = cleanString(env.FIREBASE_ADMIN_PROJECT_ID || env.GCLOUD_PROJECT, 128);
  const projectId = configuredProjectId || account.projectId;
  if (!projectId) return { ok: false, reason: "firebase_admin_not_configured" };
  if (!PROJECT_ID_PATTERN.test(projectId)) {
    return { ok: false, reason: "firebase_admin_project_id_invalid" };
  }
  if (account.projectId && account.projectId !== projectId) {
    return { ok: false, reason: "firebase_admin_project_mismatch" };
  }

  return {
    ok: true,
    projectId,
    credential: account.serviceAccount
  };
}

function initializeFirebaseAdmin({ env = process.env, appSdk } = {}) {
  const options = resolveFirebaseAdminOptions(env);
  if (!options.ok) return options;

  let sdk = appSdk;
  if (!sdk) {
    try {
      sdk = require("firebase-admin/app");
    } catch {
      return { ok: false, reason: "firebase_admin_dependency_unavailable" };
    }
  }

  try {
    const apps = typeof sdk.getApps === "function" ? sdk.getApps() : [];
    const existingProjectApp = apps.find((app) => app?.options?.projectId === options.projectId);
    if (existingProjectApp) return { ok: true, app: existingProjectApp };

    const defaultApp = apps.find((app) => app?.name === "[DEFAULT]");
    if (defaultApp) {
      return { ok: false, reason: "firebase_admin_project_mismatch" };
    }

    if (typeof sdk.initializeApp !== "function") {
      return { ok: false, reason: "firebase_admin_sdk_invalid" };
    }
    const credential = options.credential
      ? sdk.cert?.({
        projectId: options.projectId,
        clientEmail: options.credential.clientEmail,
        privateKey: options.credential.privateKey
      })
      : sdk.applicationDefault?.();
    if (!credential) return { ok: false, reason: "firebase_admin_sdk_invalid" };

    return {
      ok: true,
      app: sdk.initializeApp({ projectId: options.projectId, credential })
    };
  } catch {
    // Never return SDK error text: it may include a local credential path or key details.
    return { ok: false, reason: "firebase_admin_initialization_failed" };
  }
}

async function getFirebaseAdminApp(env = process.env) {
  return initializeFirebaseAdmin({ env });
}

async function verifyFirebaseOwnerToken(token, env = process.env) {
  if (typeof token !== "string" || !token.trim()) {
    return { ok: false, status: 401, reason: "firebase_token_invalid" };
  }
  const options = resolveFirebaseAdminOptions(env);
  if (!options.ok) return { ok: false, status: 503, reason: options.reason };
  const ownerEmail = typeof env.MOTORBOY_FIREBASE_OWNER_EMAIL === "string"
    ? env.MOTORBOY_FIREBASE_OWNER_EMAIL.trim().toLowerCase()
    : "";
  if (!ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    return { ok: false, status: 503, reason: "firebase_owner_email_not_configured" };
  }

  const appResult = await getFirebaseAdminApp(env);
  if (!appResult.ok) return { ok: false, status: 503, reason: appResult.reason };
  try {
    const { getAuth } = require("firebase-admin/auth");
    const decoded = await getAuth(appResult.app).verifyIdToken(token, true);
    if (
      !decoded.email_verified ||
      !decoded.email ||
      String(decoded.email).toLowerCase() !== ownerEmail
    ) {
      return { ok: false, status: 403, reason: "integration_owner_only" };
    }
    return { ok: true, uid: decoded.uid, email: decoded.email };
  } catch (error) {
    if (error?.code === "auth/id-token-revoked") {
      return { ok: false, status: 401, reason: "firebase_token_revoked" };
    }
    return { ok: false, status: 401, reason: "firebase_token_invalid" };
  }
}

async function getFirebaseAdminBucket(env = process.env, {
  bucketName = String(env.MOTORBOY_INTEGRATION_STORAGE_BUCKET || "").trim()
} = {}) {
  if (!bucketName || bucketName.length > 222 || /[\s/\\]/.test(bucketName)) {
    return { ok: false, reason: "integration_storage_not_configured" };
  }
  const appResult = await getFirebaseAdminApp(env);
  if (!appResult.ok) return appResult;
  try {
    const { getStorage } = require("firebase-admin/storage");
    return { ok: true, bucket: getStorage(appResult.app).bucket(bucketName) };
  } catch {
    return { ok: false, reason: "integration_storage_unavailable" };
  }
}

module.exports = {
  resolveFirebaseAdminOptions,
  initializeFirebaseAdmin,
  getFirebaseAdminApp,
  verifyFirebaseOwnerToken,
  getFirebaseAdminBucket
};
