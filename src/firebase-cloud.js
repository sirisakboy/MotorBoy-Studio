import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged
} from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp
} from "firebase/firestore";

const ACCOUNT_OWNER_EMAIL = "sirisakkhacha@gmail.com";

const OperationType = Object.freeze({
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write"
});

function sanitizeDocId(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 120);
  return cleaned || `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function handleFirestoreError(authInstance, error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: authInstance?.currentUser?.uid || null,
      email: authInstance?.currentUser?.email || null,
      emailVerified: Boolean(authInstance?.currentUser?.emailVerified),
      isAnonymous: Boolean(authInstance?.currentUser?.isAnonymous)
    },
    operationType,
    path
  };
  console.error("[MotorBoyCloud] Firestore Error:", JSON.stringify(errInfo));
  return new Error(JSON.stringify(errInfo));
}

function createCloudController() {
  let app = null;
  let auth = null;
  let db = null;
  let config = null;
  let currentUser = null;
  let initPromise = null;
  let connectionChecked = false;
  let connectionHealthy = false;
  const listeners = new Set();

  function notify() {
    const snapshot = getState();
    listeners.forEach((cb) => {
      try {
        cb(snapshot);
      } catch (err) {
        console.warn("[MotorBoyCloud] listener error:", err);
      }
    });
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent("motorboy:cloud-state", { detail: snapshot }));
    }
  }

  function getState() {
    return {
      configured: Boolean(config && db && auth),
      connectionChecked,
      connectionHealthy,
      projectId: config?.projectId || null,
      databaseId: config?.firestoreDatabaseId || null,
      ownerEmail: ACCOUNT_OWNER_EMAIL,
      user: currentUser
        ? {
            uid: currentUser.uid,
            email: currentUser.email || "",
            displayName: currentUser.displayName || currentUser.email || "Operator",
            photoURL: currentUser.photoURL || "",
            emailVerified: Boolean(currentUser.emailVerified),
            isOwner:
              Boolean(currentUser.emailVerified) &&
              String(currentUser.email || "").trim().toLowerCase() === ACCOUNT_OWNER_EMAIL
          }
        : null
    };
  }

  async function testConnection() {
    if (!db) return false;
    try {
      await getDocFromServer(doc(db, "test", "connection"));
      connectionChecked = true;
      connectionHealthy = true;
      return true;
    } catch (error) {
      connectionChecked = true;
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes("the client is offline") || msg.includes("unavailable")) {
        connectionHealthy = false;
        console.error("[MotorBoyCloud] Firebase client offline or unreachable:", msg);
        return false;
      }
      // Permission denied on default-deny test doc confirms server reachability & rules active.
      connectionHealthy = true;
      return true;
    } finally {
      notify();
    }
  }

  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof window === "undefined" || typeof window.fetch !== "function") {
        return getState();
      }
      try {
        const res = await window.fetch("/firebase-applet-config.json", {
          headers: { Accept: "application/json" },
          cache: "no-store",
          credentials: "same-origin"
        });
        if (!res.ok) return getState();
        const parsed = await res.json();
        if (!parsed?.projectId || !parsed?.apiKey || !parsed?.appId) return getState();
        config = parsed;
        app = initializeApp({
          apiKey: config.apiKey,
          authDomain: config.authDomain,
          projectId: config.projectId,
          storageBucket: config.storageBucket,
          messagingSenderId: config.messagingSenderId,
          appId: config.appId
        });
        auth = getAuth(app);
        db = config.firestoreDatabaseId
          ? getFirestore(app, config.firestoreDatabaseId)
          : getFirestore(app);

        onAuthStateChanged(auth, (user) => {
          currentUser = user || null;
          notify();
        });

        await testConnection();
      } catch (err) {
        console.warn("[MotorBoyCloud] init skipped:", err?.message || err);
      }
      notify();
      return getState();
    })();
    return initPromise;
  }

  async function signInWithGoogle() {
    await init();
    if (!auth) throw new Error("Firebase Auth is not initialized");
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const credential = await signInWithPopup(auth, provider);
    currentUser = credential.user || null;
    notify();
    return getState().user;
  }

  async function signOut() {
    if (!auth) return;
    await fbSignOut(auth);
    currentUser = null;
    notify();
  }

  async function getIdToken() {
    await init();
    requireSignedIn();
    return currentUser.getIdToken();
  }

  function requireSignedIn() {
    if (!db || !auth || !currentUser?.uid) {
      throw new Error("กรุณาเข้าสู่ระบบ Google ก่อนซิงก์ข้อมูลขึ้น Firebase Cloud");
    }
    const email = String(currentUser.email || "").trim().toLowerCase();
    if (!currentUser.emailVerified || email !== ACCOUNT_OWNER_EMAIL) {
      throw new Error(`สิทธิ์ซิงก์คลาวด์จำกัดเฉพาะบัญชีเจ้าของร้าน (${ACCOUNT_OWNER_EMAIL}) เท่านั้น`);
    }
    return currentUser.uid;
  }

  async function listCollection(collectionName, maxRows = 50) {
    await init();
    const uid = requireSignedIn();
    const boundedLimit = Math.min(Math.max(1, Number(maxRows) || 50), 50);
    const colRef = collection(db, collectionName);
    const q = query(colRef, where("ownerId", "==", uid), limit(boundedLimit));
    try {
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      throw handleFirestoreError(auth, err, OperationType.LIST, collectionName);
    }
  }

  async function upsertDoc(collectionName, rawId, data, isUpdate = false) {
    await init();
    const uid = requireSignedIn();
    const docId = sanitizeDocId(rawId);
    const ref = doc(db, collectionName, docId);
    const path = `${collectionName}/${docId}`;
    try {
      if (isUpdate) {
        await updateDoc(ref, {
          ...data,
          updatedAt: serverTimestamp()
        });
      } else {
        await setDoc(ref, {
          ...data,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
      return { id: docId, ok: true };
    } catch (err) {
      // Fallback: if updateDoc fails because doc does not exist yet, create it cleanly.
      if (isUpdate && String(err?.code || err?.message || "").includes("not-found")) {
        try {
          await setDoc(ref, {
            ...data,
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          return { id: docId, ok: true };
        } catch (createErr) {
          throw handleFirestoreError(auth, createErr, OperationType.CREATE, path);
        }
      }
      throw handleFirestoreError(auth, err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  async function removeDoc(collectionName, rawId) {
    await init();
    requireSignedIn();
    const docId = sanitizeDocId(rawId);
    const path = `${collectionName}/${docId}`;
    try {
      await deleteDoc(doc(db, collectionName, docId));
      return { id: docId, ok: true };
    } catch (err) {
      throw handleFirestoreError(auth, err, OperationType.DELETE, path);
    }
  }

  async function saveWorkbenchProgress(completedSteps) {
    await init();
    const uid = requireSignedIn();
    const cleaned = Array.isArray(completedSteps)
      ? completedSteps.filter((s) => typeof s === "string" && s.length <= 100).slice(0, 32)
      : [];
    const ref = doc(db, "workbenchProgress", uid);
    const path = `workbenchProgress/${uid}`;
    try {
      await updateDoc(ref, {
        completedSteps: cleaned,
        version: 1,
        updatedAt: serverTimestamp()
      });
      return { ok: true, id: uid };
    } catch (err) {
      if (String(err?.code || err?.message || "").includes("not-found") || String(err?.code || "").includes("permission-denied")) {
        try {
          await setDoc(ref, {
            ownerId: uid,
            completedSteps: cleaned,
            version: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          return { ok: true, id: uid };
        } catch (createErr) {
          throw handleFirestoreError(auth, createErr, OperationType.CREATE, path);
        }
      }
      throw handleFirestoreError(auth, err, OperationType.UPDATE, path);
    }
  }

  async function saveShopKnowledgeRecord(record) {
    const payload = {
      title: String(record.title || "").trim().slice(0, 160),
      recordType: ["product", "service", "policy", "memory"].includes(record.type) ? record.type : "memory",
      sku: String(record.sku || "").trim().slice(0, 64),
      price: record.price === null || record.price === undefined || record.price === "" ? null : Math.max(0, Number(record.price) || 0),
      stock: record.stock === null || record.stock === undefined || record.stock === "" ? null : Math.max(0, Math.floor(Number(record.stock) || 0)),
      tags: Array.isArray(record.tags) ? record.tags.map((t) => String(t).slice(0, 60)).slice(0, 20) : [],
      content: String(record.content || "").trim().slice(0, 5000),
      source: String(record.source || "").trim().slice(0, 200)
    };
    return upsertDoc("shopKnowledge", record.id, payload, false);
  }

  async function saveStudyNoteRecord(note) {
    const payload = {
      url: String(note.url || "https://motorboy.studio/note").trim().slice(0, 500),
      title: String(note.title || "Untitled study note").trim().slice(0, 200),
      topic: String(note.topic || "general").trim().slice(0, 80),
      summary: String(note.summary || "Summary").trim().slice(0, 3000),
      keyPoints: Array.isArray(note.keyPoints) ? note.keyPoints.map((x) => String(x).slice(0, 190)).slice(0, 20) : [],
      tags: Array.isArray(note.tags) ? note.tags.map((x) => String(x).slice(0, 60)).slice(0, 20) : []
    };
    return upsertDoc("studyNotes", note.id || note.contentHash || `study_${Date.now().toString(36)}`, payload, false);
  }

  async function saveCommerceItemRecord(item) {
    const payload = {
      partName: String(item.partName || "").trim().slice(0, 160),
      sku: String(item.sku || "").trim().slice(0, 64),
      supplier: String(item.supplier || "ทั่วไป").trim().slice(0, 120),
      costPrice: Math.max(0, Number(item.costPrice) || 0),
      sellPrice: Math.max(0, Number(item.sellPrice) || 0),
      stockQty: item.stockQty === null || item.stockQty === undefined ? 0 : Math.max(0, Math.floor(Number(item.stockQty) || 0)),
      notes: String(item.notes || "").trim().slice(0, 400)
    };
    return upsertDoc("commerceItems", item.id, payload, false);
  }

  async function saveCreativeAssetRecord(asset) {
    const aspectRatio = ["1:1", "4:5", "16:9"].includes(asset.aspectRatio) ? asset.aspectRatio : "1:1";
    const payload = {
      headline: String(asset.headline || "MOTORBOY STUDIO").trim().slice(0, 140),
      subheadline: String(asset.subheadline || "").trim().slice(0, 240),
      aspectRatio,
      theme: String(asset.theme || "neon-garage").trim().slice(0, 60),
      prompt: String(asset.prompt || "Neon Garage poster").trim().slice(0, 1200),
      badgeText: String(asset.badgeText || "NEON DIVISION").trim().slice(0, 60)
    };
    return upsertDoc("creativeAssets", asset.id, payload, false);
  }

  async function createAgentEvalRecord(evalRun) {
    const payload = {
      skillName: String(evalRun.skillName || "rcmb-skill").trim().slice(0, 100),
      promptSample: String(evalRun.promptSample || "").trim().slice(0, 1000),
      responseSample: String(evalRun.responseSample || "").trim().slice(0, 2000),
      score: Math.min(100, Math.max(0, Number(evalRun.score) || 0)),
      passed: Boolean(evalRun.passed),
      rationale: String(evalRun.rationale || "").trim().slice(0, 1000),
      status: "evaluated"
    };
    return upsertDoc("agentEvals", evalRun.id, payload, false);
  }

  async function updateAgentEvalStatus(id, nextStatus) {
    if (!["approved", "archived"].includes(nextStatus)) {
      throw new Error("Invalid eval transition status");
    }
    return upsertDoc("agentEvals", id, { status: nextStatus }, true);
  }

  function subscribe(callback) {
    if (typeof callback === "function") {
      listeners.add(callback);
      callback(getState());
    }
    return () => listeners.delete(callback);
  }

  return {
    OperationType,
    init,
    getState,
    subscribe,
    signInWithGoogle,
    signOut,
    getIdToken,
    listCollection,
    removeDoc,
    saveWorkbenchProgress,
    saveShopKnowledgeRecord,
    saveStudyNoteRecord,
    saveCommerceItemRecord,
    saveCreativeAssetRecord,
    createAgentEvalRecord,
    updateAgentEvalStatus
  };
}

if (typeof window !== "undefined") {
  window.MotorBoyCloud = createCloudController();
  window.MotorBoyCloud.init();
}
