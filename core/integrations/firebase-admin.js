"use strict";

let adminAppPromise = null;

function resolveFirebaseAdminOptions(env = process.env) {
  const projectId = typeof env.FIREBASE_ADMIN_PROJECT_ID === "string"
    ? env.FIREBASE_ADMIN_PROJECT_ID.trim()
    : "";
  const clientEmail = typeof env.FIREBASE_ADMIN_CLIENT_EMAIL === "string"
    ? env.FIREBASE_ADMIN_CLIENT_EMAIL.trim()
    : "";
  const privateKey = typeof env.FIREBASE_ADMIN_PRIVATE_KEY === "string"
    ? env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, "\n").trim()
    : "";
  if (!projectId) return { ok: false, reason: "firebase_admin_not_configured" };

  if (clientEmail || privateKey) {
    if (!clientEmail || !privateKey) {
      return { ok: false, reason: "firebase_admin_credentials_incomplete" };
    }
    return {
      ok: true,
      projectId,
      credential: { clientEmail, privateKey }
    };
  }

  // ADC / workload identity is preferred on managed Google runtimes.
  return { ok: true, projectId, credential: null };
}

async function getFirebaseAdminApp(env = process.env) {
  const options = resolveFirebaseAdminOptions(env);
  if (!options.ok) return options;
  try {
    if (!adminAppPromise) {
      adminAppPromise = Promise.resolve().then(() => {
        const admin = require("firebase-admin");
        const existing = admin.apps.find((app) => app.options.projectId === options.projectId);
        if (existing) return existing;
        const credential = options.credential
          ? admin.credential.cert(options.credential)
          : admin.credential.applicationDefault();
        return admin.initializeApp({ projectId: options.projectId, credential });
      }).catch((error) => {
        adminAppPromise = null;
        throw error;
      });
    }
    return { ok: true, app: await adminAppPromise };
  } catch {
    return { ok: false, reason: "firebase_admin_unavailable" };
  }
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
  getFirebaseAdminApp,
  verifyFirebaseOwnerToken,
  getFirebaseAdminBucket
};
