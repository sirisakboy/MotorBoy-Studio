(() => {
  "use strict";

  const COMMERCE_KEY = "motorboy.studio.commerce.v1";
  const CREATIVE_KEY = "motorboy.studio.creative.v1";
  const AGENT_EVALS_KEY = "motorboy.studio.agentEvals.v1";
  let activeOAuthPopup = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const escapeHTML = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[ch]);

  function toast(message, isError = false) {
    if (window.MotorBoyStudioHooks?.showToast) {
      window.MotorBoyStudioHooks.showToast(message, isError);
      return;
    }
    const el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("error", isError);
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3200);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function loadJson(key, fallback) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "null");
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  // =========================================================================
  // 1. UNIVERSAL 6-DIGIT PIN OWNER SYNC (+ Optional Google Firebase Mirror)
  // =========================================================================
  let ownerBearerToken = null; // Strictly in memory — never written to localStorage/sessionStorage
  let ownerSyncState = {
    pinConfigured: false,
    pinSource: "none",
    unlocked: false,
    lockedOut: false,
    retryAfterSeconds: 0,
    revision: 0,
    updatedAt: null
  };
  let firebaseCloudState = { configured: false, user: null, connectionHealthy: false };
  let ownerPushTimer = null;
  const pendingDeletes = {
    shopKnowledge: new Set(),
    commerceItems: new Set(),
    creativeAssets: new Set(),
    agentEvals: new Set()
  };
  let pendingReplaceWorkbench = false;

  function buildLocalSyncPayload() {
    const wb = loadJson("motorboy.studio.workbench.trainingProgress.v1", null);
    return {
      shopKnowledge: window.MotorBoyStudioHooks?.getKnowledge?.() || [],
      workbenchProgress: Array.isArray(wb?.completedSteps) ? wb.completedSteps : [],
      commerceItems: Array.isArray(commerceItems) ? commerceItems : [],
      creativeAssets: Array.isArray(creativeGallery) ? creativeGallery : [],
      agentEvals: Array.isArray(agentEvals) ? agentEvals : []
    };
  }

  async function applyRemoteVaultData(remoteData) {
    if (!remoteData || typeof remoteData !== "object") return;

    // 1) Commerce items
    if (Array.isArray(remoteData.commerceItems)) {
      const merged = new Map(commerceItems.map((x) => [x.id, x]));
      for (const item of remoteData.commerceItems) {
        if (!item?.id || !item?.partName) continue;
        const local = merged.get(item.id);
        if (!local || (Number(item.updatedAt) || 0) >= (Number(local.updatedAt) || 0)) {
          merged.set(item.id, item);
        }
      }
      commerceItems = [...merged.values()].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
      saveJson(COMMERCE_KEY, commerceItems);
      renderCommerce();
    }

    // 2) Creative gallery
    if (Array.isArray(remoteData.creativeAssets)) {
      const merged = new Map(creativeGallery.map((x) => [x.id, x]));
      for (const asset of remoteData.creativeAssets) {
        if (!asset?.id || !asset?.headline) continue;
        const local = merged.get(asset.id);
        if (!local || (Number(asset.updatedAt) || 0) >= (Number(local.updatedAt) || 0)) {
          merged.set(asset.id, asset);
        }
      }
      creativeGallery = [...merged.values()]
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
        .slice(0, 20);
      saveJson(CREATIVE_KEY, creativeGallery);
      renderCreativeGallery();
    }

    // 3) Agent evaluations
    if (Array.isArray(remoteData.agentEvals)) {
      const merged = new Map(agentEvals.map((x) => [x.id, x]));
      for (const run of remoteData.agentEvals) {
        if (!run?.id || !run?.skillName) continue;
        const local = merged.get(run.id);
        if (!local || (Number(run.updatedAt) || 0) >= (Number(local.updatedAt) || 0)) {
          merged.set(run.id, run);
        }
      }
      agentEvals = [...merged.values()]
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
        .slice(0, 30);
      saveJson(AGENT_EVALS_KEY, agentEvals);
      renderAgentEvals();
    }

    // 4) Workbench training progress
    if (Array.isArray(remoteData.workbenchProgress)) {
      window.MotorBoyStudioHooks?.applyWorkbenchProgress?.(remoteData.workbenchProgress);
    }

    // 5) Shop AI Database (IndexedDB)
    if (Array.isArray(remoteData.shopKnowledge) && window.MotorBoyStudioHooks?.mergeKnowledge) {
      await window.MotorBoyStudioHooks.mergeKnowledge(remoteData.shopKnowledge).catch(() => {});
    }
  }

  async function pullFromOwnerVault() {
    if (!ownerBearerToken) return null;
    const resp = await fetch("/api/owner-sync/pull", {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${ownerBearerToken}`
      },
      cache: "no-store"
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 401) {
      ownerBearerToken = null;
      ownerSyncState.unlocked = false;
      renderOwnerSyncCard();
      throw new Error("เซสชัน PIN หมดอายุ กรุณาใส่ PIN 6 หลักอีกครั้ง");
    }
    if (!resp.ok || !data.ok) {
      throw new Error(data.message || data.error || `HTTP ${resp.status}`);
    }
    ownerSyncState.revision = data.revision ?? ownerSyncState.revision;
    ownerSyncState.updatedAt = data.updatedAt ?? ownerSyncState.updatedAt;
    await applyRemoteVaultData(data.data);
    renderOwnerSyncCard();
    return data;
  }

  async function pushToOwnerVault({ quiet = false } = {}) {
    if (!ownerBearerToken) return null;
    const deletedIds = {
      shopKnowledge: [...pendingDeletes.shopKnowledge],
      commerceItems: [...pendingDeletes.commerceItems],
      creativeAssets: [...pendingDeletes.creativeAssets],
      agentEvals: [...pendingDeletes.agentEvals]
    };
    const replaceWorkbench = pendingReplaceWorkbench;
    const payload = buildLocalSyncPayload();

    const resp = await fetch("/api/owner-sync/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${ownerBearerToken}`
      },
      body: JSON.stringify({ data: payload, deletedIds, replaceWorkbench })
    });
    const result = await resp.json().catch(() => ({}));
    if (resp.status === 401) {
      ownerBearerToken = null;
      ownerSyncState.unlocked = false;
      renderOwnerSyncCard();
      if (!quiet) toast("เซสชัน PIN หมดอายุ กรุณาปลดล็อกใหม่", true);
      return null;
    }
    if (!resp.ok || !result.ok) {
      if (!quiet) toast(`ซิงก์ข้อมูลไม่สำเร็จ: ${result.message || result.error || resp.status}`, true);
      return null;
    }
    pendingDeletes.shopKnowledge.clear();
    pendingDeletes.commerceItems.clear();
    pendingDeletes.creativeAssets.clear();
    pendingDeletes.agentEvals.clear();
    pendingReplaceWorkbench = false;

    ownerSyncState.revision = result.revision ?? ownerSyncState.revision;
    ownerSyncState.updatedAt = result.updatedAt ?? ownerSyncState.updatedAt;
    await applyRemoteVaultData(result.data);
    window.MotorBoyQuota?.recordSync?.();
    const studyDurable = $("#studyDurable");
    if (studyDurable) studyDurable.textContent = "OWNER PIN";
    renderOwnerSyncCard();
    return result;
  }

  function scheduleOwnerPinPush(opts = {}) {
    if (!ownerBearerToken) return;
    if (Array.isArray(opts.deletedKnowledgeIds)) {
      opts.deletedKnowledgeIds.forEach((id) => pendingDeletes.shopKnowledge.add(id));
    }
    if (Array.isArray(opts.deletedCommerceIds)) {
      opts.deletedCommerceIds.forEach((id) => pendingDeletes.commerceItems.add(id));
    }
    if (opts.replaceWorkbench) {
      pendingReplaceWorkbench = true;
    }
    clearTimeout(ownerPushTimer);
    ownerPushTimer = setTimeout(() => {
      pushToOwnerVault({ quiet: true }).catch(() => {});
    }, 650);
  }

  let renderOwnerSyncCard = () => {};

  function initCloudSyncUI() {
    const pinForm = $("#ownerPinForm");
    const pinInput = $("#ownerPinInput");
    const pinConfirmInput = $("#ownerPinConfirmInput");
    const pinSubmitBtn = $("#ownerPinSubmitBtn");
    const pinFeedback = $("#ownerPinFeedback");
    const signInBtn = $("#cloudSignInBtn");
    const signOutBtn = $("#cloudSignOutBtn");
    const syncNowBtn = $("#cloudSyncNowBtn");
    const statusText = $("#cloudSyncStatus");
    const userLabel = $("#cloudUserLabel");
    const dot = $("#cloudStatusDot");

    if (!pinForm && !signInBtn) return;

    function showPinError(message) {
      if (!pinFeedback) return;
      if (!message) {
        pinFeedback.hidden = true;
        pinFeedback.textContent = "";
      } else {
        pinFeedback.hidden = false;
        pinFeedback.textContent = message;
      }
    }

    function sanitizeDigitsInput(el) {
      if (!el) return;
      el.addEventListener("input", () => {
        const cleaned = el.value.replace(/\D/g, "").slice(0, 6);
        if (el.value !== cleaned) el.value = cleaned;
        showPinError("");
      });
    }
    sanitizeDigitsInput(pinInput);
    sanitizeDigitsInput(pinConfirmInput);

    renderOwnerSyncCard = () => {
      const fbUser = firebaseCloudState?.user;
      const fbOwner = Boolean(fbUser?.isOwner);
      const pinUnlocked = Boolean(ownerSyncState.unlocked && ownerBearerToken);
      const anyOwnerConnected = pinUnlocked || fbOwner;

      if (dot) {
        dot.classList.toggle("is-online", anyOwnerConnected);
      }

      if (pinUnlocked) {
        if (userLabel) {
          userLabel.textContent = fbOwner ? "OWNER (PIN + Google)" : "OWNER UNLOCKED (PIN)";
        }
        if (statusText) {
          const revLabel = ownerSyncState.revision > 0 ? ` · Rev #${ownerSyncState.revision}` : "";
          statusText.textContent = `OWNER-ONLY CLOUD${revLabel} · ซิงก์ได้ทุกเครื่องไม่ต้องใช้ Google`;
        }
        if (pinForm) pinForm.hidden = true;
        if (syncNowBtn) syncNowBtn.hidden = false;
        if (signOutBtn) {
          signOutBtn.hidden = false;
          signOutBtn.textContent = "ล็อก PIN";
        }
        if (signInBtn) {
          signInBtn.hidden = fbOwner || !firebaseCloudState?.configured;
        }
        showPinError("");
        return;
      }

      if (fbUser) {
        if (userLabel) {
          userLabel.textContent = fbOwner
            ? `${fbUser.displayName || fbUser.email} (OWNER)`
            : `${fbUser.email || "Non-owner"} (RESTRICTED)`;
        }
        if (statusText) {
          statusText.textContent = fbOwner
            ? "GOOGLE OWNER CONNECTED · หรือใส่ PIN 6 หลักเพื่อซิงก์เครื่องที่ไม่มี Google"
            : "RESTRICTED · บัญชีนี้ไม่ใช่เจ้าของร้าน กรุณาใช้ PIN 6 หลักของเจ้าของร้าน";
        }
        if (pinForm) pinForm.hidden = false;
        if (syncNowBtn) syncNowBtn.hidden = !fbOwner;
        if (signOutBtn) {
          signOutBtn.hidden = false;
          signOutBtn.textContent = "ออก Google";
        }
        if (signInBtn) signInBtn.hidden = true;
      } else {
        if (userLabel) userLabel.textContent = "Local-only session";
        if (statusText) {
          if (ownerSyncState.lockedOut) {
            statusText.textContent = `ล็อกชั่วคราว · ลองใหม่ใน ${Math.ceil((ownerSyncState.retryAfterSeconds || 60) / 60)} นาที`;
          } else if (!ownerSyncState.pinConfigured) {
            statusText.textContent = "OWNER-ONLY CLOUD · ตั้ง PIN 6 หลักครั้งแรกเพื่อซิงก์ทุกเครื่อง";
          } else {
            statusText.textContent = "OWNER-ONLY CLOUD · ใส่ PIN 6 หลักเพื่อซิงก์ทุกเครื่อง";
          }
        }
        if (pinForm) pinForm.hidden = false;
        if (syncNowBtn) syncNowBtn.hidden = true;
        if (signOutBtn) signOutBtn.hidden = true;
        if (signInBtn) signInBtn.hidden = !firebaseCloudState?.configured;
      }

      if (pinConfirmInput) {
        pinConfirmInput.hidden = ownerSyncState.pinConfigured;
      }
      if (pinInput) {
        pinInput.placeholder = ownerSyncState.pinConfigured ? "PIN 6 หลัก" : "ตั้ง PIN 6 หลัก";
      }
      if (pinSubmitBtn) {
        pinSubmitBtn.textContent = ownerSyncState.pinConfigured ? "ปลดล็อก PIN" : "ตั้ง PIN 6 หลัก";
      }
    };

    async function fetchOwnerPinStatus() {
      try {
        const headers = { Accept: "application/json" };
        if (ownerBearerToken) headers.Authorization = `Bearer ${ownerBearerToken}`;
        const resp = await fetch("/api/owner-sync/status", { headers, cache: "no-store" });
        if (!resp.ok) return;
        const data = await resp.json();
        if (data?.ok) {
          ownerSyncState = {
            pinConfigured: Boolean(data.pinConfigured),
            pinSource: data.pinSource || "none",
            unlocked: Boolean(data.unlocked && ownerBearerToken),
            lockedOut: Boolean(data.lockedOut),
            retryAfterSeconds: Number(data.retryAfterSeconds) || 0,
            revision: Number(data.revision) || 0,
            updatedAt: data.updatedAt || null
          };
          renderOwnerSyncCard();
        }
      } catch {
        renderOwnerSyncCard();
      }
    }

    pinForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      showPinError("");
      const pin = (pinInput?.value || "").replace(/\D/g, "");
      const confirmPin = (pinConfirmInput?.value || "").replace(/\D/g, "");

      if (!/^\d{6}$/.test(pin)) {
        showPinError("กรุณากรอกรหัส PIN เป็นตัวเลข 6 หลัก");
        pinInput?.focus();
        return;
      }

      const isSetupMode = !ownerSyncState.pinConfigured;
      if (isSetupMode && pin !== confirmPin) {
        showPinError("รหัส PIN ทั้ง 2 ช่องไม่ตรงกัน");
        pinConfirmInput?.focus();
        return;
      }

      if (pinSubmitBtn) pinSubmitBtn.disabled = true;
      try {
        const endpoint = isSetupMode ? "/api/owner-sync/setup" : "/api/owner-sync/unlock";
        const body = isSetupMode ? { pin, confirmPin } : { pin };
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(body)
        });
        const data = await resp.json().catch(() => ({}));
        if (pinInput) pinInput.value = "";
        if (pinConfirmInput) pinConfirmInput.value = "";

        if (!resp.ok || !data.ok || !data.token) {
          if (resp.status === 429) {
            ownerSyncState.lockedOut = true;
            ownerSyncState.retryAfterSeconds = Number(data.retryAfterSeconds) || 900;
            renderOwnerSyncCard();
          } else if (resp.status === 409 && data.error === "pin_already_configured") {
            ownerSyncState.pinConfigured = true;
            renderOwnerSyncCard();
          }
          const msg = data.message || "ปลดล็อก PIN ไม่สำเร็จ";
          showPinError(msg);
          toast(msg, true);
          return;
        }

        ownerBearerToken = data.token;
        ownerSyncState = {
          pinConfigured: true,
          pinSource: data.pinSource || ownerSyncState.pinSource,
          unlocked: true,
          lockedOut: false,
          retryAfterSeconds: 0,
          revision: Number(data.revision) || 0,
          updatedAt: data.updatedAt || null
        };
        renderOwnerSyncCard();

        await pullFromOwnerVault().catch(() => {});
        await pushToOwnerVault({ quiet: true }).catch(() => {});
        toast(isSetupMode ? "ตั้ง PIN 6 หลักและซิงก์ข้อมูลสำเร็จแล้ว" : "ปลดล็อก PIN เจ้าของร้านแล้ว — ซิงก์ข้อมูลเรียบร้อย");
      } catch (err) {
        const msg = `เชื่อมต่อไม่สำเร็จ: ${err?.message || err}`;
        showPinError(msg);
        toast(msg, true);
      } finally {
        if (pinSubmitBtn) pinSubmitBtn.disabled = false;
      }
    });

    signInBtn?.addEventListener("click", async () => {
      if (!window.MotorBoyCloud) {
        toast("เครื่องนี้ไม่ได้โหลดโมดูล Google — ใช้ PIN 6 หลักแทนได้เลย", true);
        return;
      }
      signInBtn.disabled = true;
      try {
        const signedInUser = await window.MotorBoyCloud.signInWithGoogle();
        if (signedInUser?.isOwner) {
          toast("เชื่อมต่อ Google เสริมสำเร็จ — ซิงก์ขึ้น Firebase แล้ว");
          await syncAllToCloud();
        } else {
          toast("บัญชีนี้ไม่ใช่เจ้าของบัญชี — ใช้ PIN 6 หลักของเจ้าของร้านแทนได้", true);
        }
      } catch (err) {
        toast(`เชื่อมต่อ Google ไม่ได้ (${err?.message || "เครื่องไม่รองรับ"}) — ใช้ PIN 6 หลักแทนได้เลย`, true);
      } finally {
        signInBtn.disabled = false;
      }
    });

    signOutBtn?.addEventListener("click", async () => {
      try {
        if (ownerBearerToken) {
          await fetch("/api/owner-sync/lock", {
            method: "POST",
            headers: { Authorization: `Bearer ${ownerBearerToken}` }
          }).catch(() => {});
          ownerBearerToken = null;
          ownerSyncState.unlocked = false;
        }
        if (window.MotorBoyCloud?.getState()?.user) {
          await window.MotorBoyCloud.signOut().catch(() => {});
        }
        renderOwnerSyncCard();
        toast("ล็อกเซสชันแล้ว — กลับสู่โหมด Local-only");
      } catch (err) {
        toast(`ล็อกไม่สำเร็จ: ${err?.message || err}`, true);
      }
    });

    syncNowBtn?.addEventListener("click", async () => {
      syncNowBtn.disabled = true;
      try {
        await syncAllToCloud();
      } finally {
        syncNowBtn.disabled = false;
      }
    });

    if (window.MotorBoyCloud?.subscribe) {
      window.MotorBoyCloud.subscribe((nextState) => {
        firebaseCloudState = nextState || firebaseCloudState;
        renderOwnerSyncCard();
      });
    } else {
      window.addEventListener("motorboy:cloud-state", (e) => {
        firebaseCloudState = e.detail || firebaseCloudState;
        renderOwnerSyncCard();
      });
    }

    renderOwnerSyncCard();
    fetchOwnerPinStatus();
  }

  async function syncAllToCloud() {
    let syncedAnything = false;

    // 1) Universal 6-digit PIN Owner Sync (works on every device without Google)
    if (ownerBearerToken && ownerSyncState.unlocked) {
      try {
        await pullFromOwnerVault();
        const pushed = await pushToOwnerVault({ quiet: true });
        if (pushed) {
          syncedAnything = true;
          toast(`ซิงก์ข้อมูลด้วย PIN 6 หลักเรียบร้อย (Rev #${pushed.revision})`);
        }
      } catch (err) {
        toast(`ซิงก์ผ่าน PIN ไม่สำเร็จ: ${err?.message || err}`, true);
      }
    }

    // 2) Optional Firebase Firestore Mirror (when signed into Google Owner on supported device)
    const cloud = window.MotorBoyCloud;
    if (cloud && cloud.getState()?.user?.isOwner) {
      let syncedCount = 0;
      try {
        const wb = loadJson("motorboy.studio.workbench.trainingProgress.v1", null);
        if (wb?.completedSteps) {
          await cloud.saveWorkbenchProgress(wb.completedSteps);
          syncedCount += 1;
        }
        const kbRecords = window.MotorBoyStudioHooks?.getKnowledge?.() || [];
        for (const rec of kbRecords.slice(0, 25)) {
          await cloud.saveShopKnowledgeRecord(rec);
          syncedCount += 1;
        }
        for (const item of commerceItems.slice(0, 25)) {
          await cloud.saveCommerceItemRecord(item);
          syncedCount += 1;
        }
        const remoteCommerce = await cloud.listCollection("commerceItems", 50).catch(() => []);
        if (Array.isArray(remoteCommerce) && remoteCommerce.length) {
          const merged = new Map(commerceItems.map((x) => [x.id, x]));
          remoteCommerce.forEach((r) => {
            if (r.partName) {
              merged.set(r.id, {
                id: r.id,
                partName: r.partName,
                sku: r.sku || "",
                supplier: r.supplier || "ทั่วไป",
                costPrice: Number(r.costPrice) || 0,
                sellPrice: Number(r.sellPrice) || 0,
                stockQty: Number(r.stockQty) || 0,
                notes: r.notes || "",
                updatedAt: Date.now()
              });
            }
          });
          commerceItems = [...merged.values()];
          saveJson(COMMERCE_KEY, commerceItems);
          renderCommerce();
        }
        const studyDurable = $("#studyDurable");
        if (studyDurable) studyDurable.textContent = ownerBearerToken ? "PIN + FIREBASE" : "FIREBASE";
        if (!syncedAnything) {
          toast(`ซิงก์ข้อมูลขึ้น Firebase Firestore เรียบร้อย (${syncedCount} รายการ)`);
        }
      } catch (err) {
        if (!syncedAnything) toast(`ซิงก์บางส่วนไม่สำเร็จ: ${err?.message || err}`, true);
      }
    }
  }

  async function lockOwnerPinSession() {
    if (ownerBearerToken) {
      await fetch("/api/owner-sync/lock", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerBearerToken}` }
      }).catch(() => {});
      ownerBearerToken = null;
      ownerSyncState.unlocked = false;
      renderOwnerSyncCard();
    }
  }

  window.MotorBoyOwnerSync = {
    isUnlocked: () => Boolean(ownerBearerToken && ownerSyncState.unlocked),
    schedulePush: scheduleOwnerPinPush,
    pushNow: () => pushToOwnerVault({ quiet: false }),
    pullNow: () => pullFromOwnerVault(),
    lock: lockOwnerPinSession
  };

  // =========================================================================
  // 1B. FREE-TIER QUOTA TRACKER + LOCAL AI CACHE + FULL STUDIO BACKUP/RESTORE
  // =========================================================================
  const QUOTA_KEY = "motorboy.studio.freeQuota.v1";
  const AI_CACHE_KEY = "motorboy.studio.aiAnswerCache.v1";
  const AI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

  function todayStamp() {
    return new Date().toISOString().slice(0, 10);
  }

  function loadQuotaState() {
    const today = todayStamp();
    const raw = loadJson(QUOTA_KEY, null);
    if (raw && raw.date === today) {
      return {
        date: today,
        aiCalls: Number(raw.aiCalls) || 0,
        aiCacheHits: Number(raw.aiCacheHits) || 0,
        cloudSyncs: Number(raw.cloudSyncs) || 0
      };
    }
    return { date: today, aiCalls: 0, aiCacheHits: 0, cloudSyncs: 0 };
  }

  function loadAiCache() {
    const raw = loadJson(AI_CACHE_KEY, {});
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const nowTs = Date.now();
    const cleaned = {};
    for (const [key, val] of Object.entries(raw)) {
      if (val && typeof val.answer === "string" && Number(val.expiresAt) > nowTs) {
        cleaned[key] = val;
      }
    }
    return cleaned;
  }

  function normalizeQuestionKey(q) {
    return String(q || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 240);
  }

  function renderQuotaMini() {
    const el = $("#freeQuotaMini");
    if (!el) return;
    const q = loadQuotaState();
    el.textContent = `FREE QUOTA · AI ${q.aiCalls} · Cache ${q.aiCacheHits} · Sync ${q.cloudSyncs}`;
  }

  function bumpQuota(field) {
    const q = loadQuotaState();
    q[field] = (Number(q[field]) || 0) + 1;
    saveJson(QUOTA_KEY, q);
    renderQuotaMini();
    return q;
  }

  window.MotorBoyQuota = {
    getSummary: () => {
      const q = loadQuotaState();
      const cache = loadAiCache();
      return { ...q, cacheEntries: Object.keys(cache).length };
    },
    recordAiCall: () => bumpQuota("aiCalls"),
    recordCacheHit: () => bumpQuota("aiCacheHits"),
    recordSync: () => bumpQuota("cloudSyncs"),
    getCachedAnswer: (question) => {
      const key = normalizeQuestionKey(question);
      if (!key) return null;
      const cache = loadAiCache();
      return cache[key]?.answer || null;
    },
    setCachedAnswer: (question, answer) => {
      const key = normalizeQuestionKey(question);
      if (!key || typeof answer !== "string" || !answer.trim()) return;
      const cache = loadAiCache();
      const entries = Object.entries(cache);
      if (entries.length >= 40) {
        entries.sort((a, b) => (a[1].savedAt || 0) - (b[1].savedAt || 0));
        delete cache[entries[0][0]];
      }
      cache[key] = { answer: answer.slice(0, 4000), savedAt: Date.now(), expiresAt: Date.now() + AI_CACHE_TTL_MS };
      saveJson(AI_CACHE_KEY, cache);
    }
  };

  function exportFullBackup() {
    const payload = buildLocalSyncPayload();
    const backup = {
      schema: "motorboy.studio.full-backup.v1",
      exportedAt: new Date().toISOString(),
      data: payload
    };
    const stamp = todayStamp().replace(/-/g, "");
    downloadBlob(
      new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }),
      `motorboy-studio-backup-${stamp}.json`
    );
    toast("ส่งออกไฟล์สำรองข้อมูลทั้งสตูดิโอ (JSON) แล้ว");
    return backup;
  }

  async function importFullBackup(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast("ไฟล์สำรองใหญ่เกิน 2 MB — กรุณาตรวจสอบไฟล์", true);
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const data = parsed?.schema === "motorboy.studio.full-backup.v1" && parsed?.data ? parsed.data : parsed;
      if (!data || typeof data !== "object") throw new Error("รูปแบบไฟล์ JSON ไม่ถูกต้อง");
      await applyRemoteVaultData(data);
      if (window.MotorBoyOwnerSync?.isUnlocked?.()) {
        scheduleOwnerPinPush();
      }
      toast("กู้คืนข้อมูลจากไฟล์สำรอง JSON เรียบร้อยแล้ว");
    } catch (err) {
      toast(`กู้คืนข้อมูลไม่สำเร็จ: ${err?.message || err}`, true);
    }
  }

  window.MotorBoyBackup = {
    exportFullBackup,
    importFullBackup
  };

  function initBackupAndQuotaUI() {
    $("#studioBackupExportBtn")?.addEventListener("click", () => exportFullBackup());
    const fileInput = $("#studioBackupImportFile");
    $("#studioBackupImportBtn")?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) await importFullBackup(file);
    });
    renderQuotaMini();
  }

  // =========================================================================
  // 2. DYNAMIC MODULE DETAIL INSPECTOR (All 12 Workbench Modules)
  // =========================================================================
  const MODULE_CATALOG = {
    security: {
      code: "SEC-LAB-001",
      number: "01",
      name: "Cybersecurity Lab",
      description: "คำนวณ SHA-256 ของข้อความ/ไฟล์ในเครื่อง และวางแผนตรวจสอบความปลอดภัยเชิงป้องกันด้วย Gemini",
      runtime: "WEB CRYPTO + GEMINI",
      toolsCount: "02 AVAILABLE",
      launchHref: "#tool-registry",
      launchRegistry: "security-audit",
      providers: [
        { name: "Web Crypto API", desc: "SHA-256 Digest ภายในเบราว์เซอร์", state: "READY" },
        { name: "Gemini Server Proxy", desc: "Security Audit Planner เชิงป้องกัน", state: "CONFIGURABLE" },
        { name: "Defensive Policy", desc: "ไม่สแกนหรือทดสอบระบบภายนอกโดยไม่ได้รับอนุญาต", state: "ENFORCED" }
      ],
      tools: [
        { name: "SHA-256 Checksum", desc: "ตรวจความถูกต้องไฟล์และข้อความ", status: "AVAILABLE" },
        { name: "Security Audit Planner", desc: "เช็กลิสต์ OWASP & Auth โดย Gemini", status: "AVAILABLE" },
        { name: "Firestore Rules Linter", desc: "ตรวจสิทธิ์และ schema ก่อน deploy", status: "AVAILABLE" }
      ]
    },
    creative: {
      code: "CRT-STD-002",
      number: "02",
      name: "Creative Studio",
      description: "สร้างงานออกแบบโปสเตอร์ Neon Garage สัดส่วน 1:1, 4:5, 16:9 พร้อมแคปชันขายโดย Gemini และส่งออก PNG/SVG",
      runtime: "GEMINI + HTML5 CANVAS",
      toolsCount: "03 AVAILABLE",
      launchHref: "#creative-studio",
      providers: [
        { name: "Gemini Art Direction", desc: "สร้างหัวข้อ แคปชัน และโทนสีจากโจทย์", state: "READY" },
        { name: "Neon Canvas Renderer", desc: "เรนเดอร์โปสเตอร์ PNG/SVG ในเบราว์เซอร์", state: "READY" },
        { name: "Firebase Cloud Gallery", desc: "บันทึก metadata งานออกแบบข้ามเครื่อง", state: "READY" }
      ],
      tools: [
        { name: "AI Ad Copy & Concept", desc: "คิดพาดหัวและข้อความโปรโมชันร้าน", status: "AVAILABLE" },
        { name: "Multi-Ratio Poster Studio", desc: "ส่งออกภาพ PNG และเวกเตอร์ SVG", status: "AVAILABLE" },
        { name: "Brand Asset Archive", desc: "เก็บประวัติผลงานในเครื่องและคลาวด์", status: "AVAILABLE" }
      ]
    },
    developer: {
      code: "DEV-LAB-003",
      number: "03",
      name: "Developer Lab",
      description: "สภาพแวดล้อมพัฒนาโค้ดพร้อม QuickJS, TypeScript, Python Pyodide, AI Code Assistant, API Designer และ GitHub/GitLab OAuth",
      runtime: "WASM + GEMINI + OAUTH",
      toolsCount: "08 AVAILABLE",
      launchHref: "#tool-registry",
      launchRegistry: "ai-code",
      providers: [
        { name: "QuickJS + Pyodide WASM", desc: "รัน JS / TS / Python แบบ sandbox", state: "READY" },
        { name: "Gemini Dev Tools", desc: "AI Code Assistant และ API Designer", state: "READY" },
        { name: "GitHub / GitLab OAuth", desc: "ตรวจสาขา commit และ PR จริงผ่าน Popup OAuth", state: "READY" }
      ],
      tools: [
        { name: "AI Code Assistant", desc: "วิเคราะห์และรีแฟกเตอร์โค้ดด้วย Gemini", status: "AVAILABLE" },
        { name: "API Designer", desc: "ออกแบบ REST/OpenAPI contract", status: "AVAILABLE" },
        { name: "Python Pyodide Sandbox", desc: "รันสคริปต์ Python ใน WebAssembly", status: "AVAILABLE" }
      ]
    },
    workshop: {
      code: "WKS-OPS-004",
      number: "04",
      name: "Motorcycle Workshop",
      description: "สแกนกล่อง ECU Honda ผ่านสาย K-Line (@smongrot/sdk Read-Only), ตรวจรหัส DTC, ถอดโครงสร้าง VIN และอ่านพอร์ต Web Serial/USB/BLE",
      runtime: "WEBSERIAL + @SMONGROT/SDK",
      toolsCount: "07 AVAILABLE",
      launchHref: "#tool-registry",
      launchRegistry: "k-line",
      providers: [
        { name: "@smongrot/sdk K-Line", desc: "อ่าน ECM-ID, ค่าสด (RPM/ความร้อน/แบต/O2) และ DTC แบบ Read-Only", state: "READY" },
        { name: "Local DTC & VIN Engine", desc: "ใช้งานออฟไลน์ได้ทันทีในเบราว์เซอร์ (0 AI Quota)", state: "READY" },
        { name: "Web Serial / USB / BLE", desc: "อ่านข้อมูลอะแดปเตอร์แบบ Read-only", state: "BROWSER API" }
      ],
      tools: [
        { name: "K-Line Interface (@smongrot/sdk)", desc: "สแกนกล่อง Honda ECU ผ่านสาย K-Line หรือ Bench Test", status: "AVAILABLE" },
        { name: "DTC Lookup", desc: "ค้นรหัสขัดข้องและแนวทางตรวจเบื้องต้น", status: "AVAILABLE" },
        { name: "VIN Inspector", desc: "ตรวจสอบ 17 หลักและ check digit", status: "AVAILABLE" }
      ]
    },
    commerce: {
      code: "COM-DLS-005",
      number: "05",
      name: "Commerce & Deals",
      description: "ตารางเทียบราคาอะไหล่ ซัพพลายเออร์ คำนวณกำไร/มาร์จินอัตโนมัติ ค้นหา ส่งออก CSV/JSON และซิงก์ Firebase",
      runtime: "LOCAL + FIRESTORE",
      toolsCount: "03 AVAILABLE",
      launchHref: "#commerce-deals",
      providers: [
        { name: "Parts Margin Engine", desc: "คำนวณต้นทุน ราคาขาย และกำไร % ทันที", state: "READY" },
        { name: "CSV / JSON Export", desc: "ส่งออกรายการราคาไปเปิดใน Excel/Sheets", state: "READY" },
        { name: "Firestore Commerce Sync", desc: "เก็บฐานข้อมูลซัพพลายเออร์ข้ามเครื่อง", state: "READY" }
      ],
      tools: [
        { name: "Supplier Price Comparator", desc: "เปรียบเทียบราคาต้นทุนแต่ละร้าน", status: "AVAILABLE" },
        { name: "Margin Calculator", desc: "คำนวณกำไรต่อชิ้นและเปอร์เซ็นต์", status: "AVAILABLE" },
        { name: "Catalog CSV Exporter", desc: "ส่งออกข้อมูลอะไหล่เป็นไฟล์", status: "AVAILABLE" }
      ]
    },
    crypto: {
      code: "CRP-LAB-006",
      number: "06",
      name: "Crypto Lab",
      description: "ติดตามราคาตลาดสาธารณะ (CoinGecko) ค่าธรรมเนียมบล็อก Bitcoin (mempool.space) และตัวจำลองต้นทุนไฟแบบอ่านอย่างเดียว",
      runtime: "READ-ONLY PUBLIC API",
      toolsCount: "03 AVAILABLE",
      launchHref: "#crypto-lab",
      providers: [
        { name: "CoinGecko Public API", desc: "ราคา BTC / ETH / SOL (THB & USD)", state: "READY" },
        { name: "mempool.space API", desc: "Block height และค่าธรรมเนียม sat/vB", state: "READY" },
        { name: "Non-Custodial Boundary", desc: "ไม่มีการเชื่อมกระเป๋าหรือส่งคำสั่งซื้อขาย", state: "ENFORCED" }
      ],
      tools: [
        { name: "Market Price Monitor", desc: "ดูราคาเหรียญหลักแบบอ่านอย่างเดียว", status: "AVAILABLE" },
        { name: "Bitcoin Mempool Tracker", desc: "เช็กค่าธรรมเนียมเครือข่ายปัจจุบัน", status: "AVAILABLE" },
        { name: "Power Cost Simulator", desc: "จำลองค่าไฟและประสิทธิภาพเครื่อง", status: "AVAILABLE" }
      ]
    },
    news: {
      code: "NWS-INT-007",
      number: "07",
      name: "News Intelligence",
      description: "ดึงฟีดข่าวสารมอเตอร์ไซค์ EV และ AI จากแหล่ง RSS สาธารณะที่ตรวจสอบได้ พร้อมปุ่มสรุปข่าวภาษาไทยด้วย Gemini",
      runtime: "RSS PROXY + GEMINI",
      toolsCount: "03 AVAILABLE",
      launchHref: "#news-intelligence",
      providers: [
        { name: "Allowlisted RSS Feeds", desc: "Visordown, Electrek, HuggingFace, GitHub", state: "READY" },
        { name: "Gemini News Digest", desc: "สรุปประเด็นสำคัญพร้อมอ้างอิงที่มา", state: "READY" },
        { name: "Provenance Policy", desc: "แนบลิงก์ต้นทางทุกข่าวและไม่ crawl ต่อ", state: "ENFORCED" }
      ],
      tools: [
        { name: "Topic Feed Aggregator", desc: "กรองข่าวมอเตอร์ไซค์ EV และเทคโนโลยี AI", status: "AVAILABLE" },
        { name: "AI Thai News Digest", desc: "ย่อใจความข่าวให้เข้าใจใน 30 วินาที", status: "AVAILABLE" },
        { name: "Study Library Bridge", desc: "ส่งลิงก์ข่าวไปบันทึกเป็น Study Note", status: "AVAILABLE" }
      ]
    },
    finance: {
      code: "FIN-TRD-008",
      number: "08",
      name: "Finance & Trading",
      description: "เทรน Ridge Regression จากอนุกรมเวลา วัดผล Walk-forward และ Paper Backtest ภายในเบราว์เซอร์",
      runtime: "LOCAL RIDGE MODEL",
      toolsCount: "03 AVAILABLE",
      launchHref: "#finance-lab",
      providers: [
        { name: "Browser Ridge Trainer", desc: "เทรนอนุกรมเวลาในเครื่อง 75/25 split", state: "READY" },
        { name: "Market Data Proxy", desc: "ดึงข้อมูลราคาแบบ read-only", state: "READY" },
        { name: "Paper-Only Guard", desc: "ไม่มีการส่งคำสั่งเทรดจริง", state: "ENFORCED" }
      ],
      tools: [
        { name: "Time-Series Forecaster", desc: "ประมาณการรายรับและแนวโน้มราคา", status: "AVAILABLE" },
        { name: "Walk-Forward Backtester", desc: "วัด MAE, RMSE และ Max Drawdown", status: "AVAILABLE" },
        { name: "CSV Revenue Importer", desc: "นำเข้ายอดขายร้านจากไฟล์ CSV", status: "AVAILABLE" }
      ]
    },
    database: {
      code: "DAT-STD-009",
      number: "09",
      name: "Database Studio",
      description: "จัดการคลังความรู้ร้านใน IndexedDB + Firebase Firestore พร้อม Schema Explorer ที่วิเคราะห์โครงสร้างข้อมูลด้วย Gemini",
      runtime: "INDEXEDDB + FIRESTORE",
      toolsCount: "03 AVAILABLE",
      launchHref: "#shop-ai",
      providers: [
        { name: "Local IndexedDB", desc: "ทำงานออฟไลน์และค้นคืนได้ทันที", state: "READY" },
        { name: "Firebase Firestore", desc: "ซิงก์คลังความรู้ข้ามอุปกรณ์หลังล็อกอิน", state: "READY" },
        { name: "Gemini Schema Explorer", desc: "วิเคราะห์โครงสร้าง entity และ index", state: "READY" }
      ],
      tools: [
        { name: "Shop AI Database", desc: "จัดการสินค้า บริการ และนโยบายร้าน", status: "AVAILABLE" },
        { name: "Schema Explorer", desc: "ออกแบบโครงสร้างตารางและ rules", status: "AVAILABLE" },
        { name: "JSON Backup & Restore", desc: "Export/Import คลังความรู้ร้าน", status: "AVAILABLE" }
      ]
    },
    live: {
      code: "LIV-CNV-010",
      number: "10",
      name: "Live Conversation",
      description: "สนทนาเสียงสดกับ RCMB พร้อมสวิตช์ขออนุญาตไมโครโฟน ถอดเสียง (Gemini Transcribe) และเสียงตอบกลับ WAV (Gemini TTS)",
      runtime: "MEDIA RECORDER + GEMINI",
      toolsCount: "03 AVAILABLE",
      launchHref: "#live-conversation",
      providers: [
        { name: "Gemini Transcribe", desc: "ถอดเสียงไทย/อีสาน/ศัพท์ช่างเป็นข้อความ", state: "READY" },
        { name: "RCMB Voice Specialist", desc: "ตอบกระชับเข้าใจง่ายสำหรับงานอู่", state: "READY" },
        { name: "Gemini WAV TTS", desc: "สังเคราะห์เสียงพูดพร้อมปุ่มหยุดทันที", state: "READY" }
      ],
      tools: [
        { name: "Push-to-Talk Recorder", desc: "อัดเสียงจากไมค์หลังผู้ใช้กดยินยอม", status: "AVAILABLE" },
        { name: "Live Transcript Log", desc: "แสดงข้อความถอดเสียงและคำตอบคู่กัน", status: "AVAILABLE" },
        { name: "Voice Playback Control", desc: "เล่นหรือหยุดเสียงพูดได้ทุกเมื่อ", status: "AVAILABLE" }
      ]
    },
    evolution: {
      code: "AGT-EVO-011",
      number: "11",
      name: "AI Agent Evolution",
      description: "ประเมินคุณภาพทักษะ Agent ด้วย Gemini Rubric (0–100) พร้อม Approval Gate และเชื่อมต่อ GitHub/GitLab OAuth",
      runtime: "EVAL HARNESS + OAUTH",
      toolsCount: "03 AVAILABLE",
      launchHref: "#agent-evolution",
      providers: [
        { name: "Gemini Rubric Evaluator", desc: "ให้คะแนนคำตอบ 0–100 พร้อมคำแนะนำ", state: "READY" },
        { name: "Human Approval Gate", desc: "สถานะ evaluated → approved → archived", state: "READY" },
        { name: "GitHub / GitLab OAuth", desc: "เชื่อม repo จริงและสร้าง Issue/PR แบบยืนยัน", state: "READY" }
      ],
      tools: [
        { name: "Skill Eval Harness", desc: "ทดสอบคุณภาพคำตอบก่อนปรับใช้จริง", status: "AVAILABLE" },
        { name: "Approval Workflow", desc: "เจ้าของร้านกดอนุมัติก่อนปล่อยทักษะ", status: "AVAILABLE" },
        { name: "Git Repository Inspector", desc: "ดูสาขา commit และ PR จากบัญชีจริง", status: "AVAILABLE" }
      ]
    },
    agents: {
      code: "AGT-HUB-012",
      number: "12",
      name: "AI Agent Hub",
      description: "ค้นคืนความรู้ร้านจาก IndexedDB และวางแผน Multi-step Workflow ด้วย Agent Orchestrator",
      runtime: "INDEXEDDB + GEMINI",
      toolsCount: "02 AVAILABLE",
      launchHref: "#tool-registry",
      launchRegistry: "agent",
      providers: [
        { name: "Knowledge Retriever", desc: "ค้นคำสำคัญจาก Shop AI Database", state: "READY" },
        { name: "Agent Orchestrator", desc: "แตกงานซับซ้อนเป็นขั้นตอนพร้อมจุดตรวจ", state: "READY" },
        { name: "Confirmation Safety", desc: "ไม่รัน action อัตโนมัติโดยไม่มีผู้ยืนยัน", state: "ENFORCED" }
      ],
      tools: [
        { name: "Knowledge Retriever", desc: "ดึงสินค้า/บริการ/นโยบายที่ตรงคำถาม", status: "AVAILABLE" },
        { name: "Agent Orchestrator", desc: "วางแผนงานหลายขั้นด้วย Gemini", status: "AVAILABLE" },
        { name: "Project Atlas Index", desc: "เชื่อมแผนที่ไฟล์และความจำโปรเจกต์", status: "AVAILABLE" }
      ]
    }
  };

  function initDynamicModuleDetail() {
    const picker = $("#moduleDetailPicker");
    const section = $("#module-detail");
    if (!section) return;

    function applyModuleDetail(key) {
      const mod = MODULE_CATALOG[key];
      if (!mod) return;
      if (picker && picker.value !== key) picker.value = key;
      const breadcrumb = $("#moduleDetailBreadcrumb");
      const title = $("#moduleDetailTitle");
      const desc = $("#moduleDetailDesc");
      const idEl = $("#moduleDetailId");
      const runtimeEl = $("#moduleDetailRuntime");
      const toolsCountEl = $("#moduleDetailToolsCount");
      const stateBadge = $("#moduleDetailStateBadge");
      const providerList = $("#moduleProviderList");
      const toolList = $("#moduleToolList");
      const launchLink = $("#moduleDetailLaunch");

      if (breadcrumb) breadcrumb.innerHTML = `AI WORKBENCH <span>/</span> MODULE ${escapeHTML(mod.number)}`;
      if (title) title.textContent = mod.name;
      if (desc) desc.textContent = mod.description;
      if (idEl) idEl.textContent = mod.code;
      if (runtimeEl) runtimeEl.textContent = mod.runtime;
      if (toolsCountEl) toolsCountEl.textContent = mod.toolsCount;
      if (stateBadge) stateBadge.textContent = "LIVE MODULE";
      if (launchLink) {
        launchLink.setAttribute("href", mod.launchHref);
        launchLink.dataset.launchRegistry = mod.launchRegistry || "";
        launchLink.hidden = false;
      }
      if (providerList) {
        providerList.innerHTML = mod.providers
          .map(
            (p) => `
          <div class="provider-row">
            <span class="provider-mark"><svg class="icon"><use href="#i-spark"></use></svg></span>
            <span class="provider-copy"><strong>${escapeHTML(p.name)}</strong><small>${escapeHTML(p.desc)}</small></span>
            <b class="provider-state ${p.state === "READY" || p.state === "ENFORCED" ? "is-ready" : ""}">${escapeHTML(p.state)}</b>
          </div>`
          )
          .join("");
      }
      if (toolList) {
        toolList.innerHTML = mod.tools
          .map(
            (t) => `
          <article class="module-tool-card">
            <span class="module-tool-icon"><svg class="icon"><use href="#i-code"></use></svg></span>
            <span><strong>${escapeHTML(t.name)}</strong><small>${escapeHTML(t.desc)}</small></span>
            <b class="${t.status === "AVAILABLE" ? "is-live" : ""}">${escapeHTML(t.status)}</b>
          </article>`
          )
          .join("");
      }
    }

    picker?.addEventListener("change", () => applyModuleDetail(picker.value));

    $("#moduleDetailLaunch")?.addEventListener("click", (event) => {
      const reg = event.currentTarget.dataset.launchRegistry;
      if (reg && window.MotorBoyStudioHooks?.openTool) {
        event.preventDefault();
        window.MotorBoyStudioHooks.openTool(reg);
      }
    });

    $$("#workbench [data-inspect-module]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.inspectModule;
        applyModuleDetail(key);
        window.MotorBoyStudioHooks?.scrollToSection?.("module-detail");
      });
    });
  }

  // =========================================================================
  // 3. PHASE 0: COMMERCE & DEALS (Parts Price & Margin Comparator)
  // =========================================================================
  const SEED_COMMERCE = [
    {
      id: "part-wave125-brakepad",
      partName: "ผ้าเบรกหน้า Wave 125i แท้ศูนย์",
      sku: "06455-KWB-601",
      supplier: "Honda Parts BKK",
      costPrice: 145,
      sellPrice: 260,
      stockQty: 14,
      notes: "ขายดีมาก ควรมีสต็อกขั้นต่ำ 10 ชุด",
      updatedAt: Date.now()
    },
    {
      id: "part-pcx160-belt",
      partName: "สายพานขับเคลื่อน PCX 160 (Bando / แท้)",
      sku: "23100-K1Z-J11",
      supplier: "Thai Motor Supply",
      costPrice: 410,
      sellPrice: 680,
      stockQty: 6,
      notes: "แนะนำเปลี่ยนทุก 24,000 กม.",
      updatedAt: Date.now()
    },
    {
      id: "part-motul-scooter",
      partName: "น้ำมันเครื่อง Motul Scooter Power LE 5W-40 (0.8L)",
      sku: "MTL-5W40-08",
      supplier: "Lube Direct TH",
      costPrice: 195,
      sellPrice: 320,
      stockQty: 24,
      notes: "รวมค่าเปลี่ยนถ่ายหน้าร้านฟรี",
      updatedAt: Date.now()
    }
  ];

  let commerceItems = loadJson(COMMERCE_KEY, null);
  if (!Array.isArray(commerceItems) || !commerceItems.length) {
    commerceItems = SEED_COMMERCE.slice();
  }

  function renderCommerce() {
    const tbody = $("#commerceTableBody");
    const search = ($("#commerceSearch")?.value || "").trim().toLowerCase();
    if (!tbody) return;

    const filtered = commerceItems.filter((item) => {
      if (!search) return true;
      return [item.partName, item.sku, item.supplier, item.notes].join(" ").toLowerCase().includes(search);
    });

    const totalParts = commerceItems.length;
    const avgMargin = totalParts
      ? commerceItems.reduce((acc, it) => {
          const margin = it.sellPrice > 0 ? ((it.sellPrice - it.costPrice) / it.sellPrice) * 100 : 0;
          return acc + margin;
        }, 0) / totalParts
      : 0;
    const totalProfitValue = commerceItems.reduce(
      (acc, it) => acc + Math.max(0, (it.sellPrice - it.costPrice) * (Number(it.stockQty) || 0)),
      0
    );

    if ($("#commerceCount")) $("#commerceCount").textContent = String(totalParts).padStart(2, "0");
    if ($("#commerceAvgMargin")) $("#commerceAvgMargin").textContent = `${avgMargin.toFixed(1)}%`;
    if ($("#commerceStockProfit")) $("#commerceStockProfit").textContent = `฿${Math.round(totalProfitValue).toLocaleString("th-TH")}`;

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="studio-empty-cell">ไม่พบรายการอะไหล่ที่ตรงคำค้น</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const profit = Number(item.sellPrice) - Number(item.costPrice);
        const marginPct = Number(item.sellPrice) > 0 ? (profit / Number(item.sellPrice)) * 100 : 0;
        const marginClass = marginPct >= 30 ? "good" : marginPct >= 15 ? "mid" : "warn";
        return `
          <tr>
            <td><strong>${escapeHTML(item.partName)}</strong><small>${escapeHTML(item.sku || "NO SKU")} · สต็อก ${escapeHTML(item.stockQty ?? 0)}</small></td>
            <td>${escapeHTML(item.supplier)}</td>
            <td>฿${Number(item.costPrice).toLocaleString("th-TH")}</td>
            <td>฿${Number(item.sellPrice).toLocaleString("th-TH")}</td>
            <td><span class="margin-pill ${marginClass}">+฿${Math.round(profit).toLocaleString("th-TH")} (${marginPct.toFixed(1)}%)</span></td>
            <td><button type="button" class="button button-small button-ghost danger-button" data-commerce-delete="${escapeHTML(item.id)}">ลบ</button></td>
          </tr>`;
      })
      .join("");
  }

  function initCommerceModule() {
    const form = $("#commerceForm");
    if (!form) return;

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const partName = $("#commercePartName").value.trim();
      const sku = $("#commerceSku").value.trim();
      const supplier = $("#commerceSupplier").value.trim() || "ซัพพลายเออร์ทั่วไป";
      const costPrice = Math.max(0, Number($("#commerceCost").value) || 0);
      const sellPrice = Math.max(0, Number($("#commerceSell").value) || 0);
      const stockQty = Math.max(0, Math.floor(Number($("#commerceStock").value) || 0));
      const notes = $("#commerceNotes").value.trim();

      if (!partName) {
        toast("กรุณากรอกชื่ออะไหล่", true);
        return;
      }

      const item = {
        id: `part_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        partName,
        sku,
        supplier,
        costPrice,
        sellPrice,
        stockQty,
        notes,
        updatedAt: Date.now()
      };

      commerceItems.unshift(item);
      saveJson(COMMERCE_KEY, commerceItems);
      renderCommerce();
      form.reset();
      toast(`เพิ่ม ${partName} ใน Commerce & Deals แล้ว`);

      if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
        window.MotorBoyCloud.saveCommerceItemRecord(item).catch((err) => {
          console.warn("[Commerce] cloud sync failed:", err?.message || err);
        });
      }
      scheduleOwnerPinPush();
    });

    $("#commerceSearch")?.addEventListener("input", renderCommerce);

    $("#commerceTableBody")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-commerce-delete]");
      if (!btn) return;
      const id = btn.dataset.commerceDelete;
      commerceItems = commerceItems.filter((x) => x.id !== id);
      saveJson(COMMERCE_KEY, commerceItems);
      renderCommerce();
      toast("ลบรายการอะไหล่แล้ว");
      if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
        window.MotorBoyCloud.removeDoc("commerceItems", id).catch(() => {});
      }
      scheduleOwnerPinPush({ deletedCommerceIds: [id] });
    });

    $("#commerceExportCsv")?.addEventListener("click", () => {
      const header = "partName,sku,supplier,costPrice,sellPrice,profit,marginPct,stockQty,notes";
      const rows = commerceItems.map((it) => {
        const profit = it.sellPrice - it.costPrice;
        const pct = it.sellPrice > 0 ? ((profit / it.sellPrice) * 100).toFixed(1) : "0.0";
        return [it.partName, it.sku, it.supplier, it.costPrice, it.sellPrice, profit, pct, it.stockQty, it.notes]
          .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
          .join(",");
      });
      downloadBlob(new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" }), "motorboy-commerce-parts.csv");
      toast("ส่งออกตารางราคา CSV แล้ว");
    });

    $("#commerceExportJson")?.addEventListener("click", () => {
      downloadBlob(
        new Blob([JSON.stringify({ schema: "motorboy.commerce.v1", exportedAt: new Date().toISOString(), items: commerceItems }, null, 2)], {
          type: "application/json"
        }),
        "motorboy-commerce-parts.json"
      );
      toast("ส่งออกข้อมูล Commerce JSON แล้ว");
    });

    renderCommerce();
  }

  // =========================================================================
  // 4. PHASE 0: CRYPTO LAB (Read-Only Public Market & Mempool + Simulator)
  // =========================================================================
  function initCryptoLab() {
    const refreshBtn = $("#cryptoRefreshBtn");
    const statusEl = $("#cryptoStatus");
    const simForm = $("#cryptoSimForm");
    if (!refreshBtn) return;

    function formatThb(val) {
      return Number.isFinite(Number(val)) ? `฿${Math.round(Number(val)).toLocaleString("th-TH")}` : "—";
    }
    function formatUsd(val) {
      return Number.isFinite(Number(val)) ? `$${Number(val).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "—";
    }

    async function loadCrypto() {
      refreshBtn.disabled = true;
      if (statusEl) statusEl.textContent = "กำลังดึงข้อมูลสาธารณะจาก CoinGecko และ mempool.space…";
      try {
        const resp = await fetch("/api/crypto/overview", { headers: { Accept: "application/json" }, cache: "no-store" });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${resp.status}`);

        const btc = data.prices?.bitcoin;
        const eth = data.prices?.ethereum;
        const sol = data.prices?.solana;
        if ($("#cryptoBtcPrice")) $("#cryptoBtcPrice").textContent = btc ? `${formatThb(btc.thb)} (${formatUsd(btc.usd)})` : "—";
        if ($("#cryptoEthPrice")) $("#cryptoEthPrice").textContent = eth ? `${formatThb(eth.thb)} (${formatUsd(eth.usd)})` : "—";
        if ($("#cryptoSolPrice")) $("#cryptoSolPrice").textContent = sol ? `${formatThb(sol.thb)} (${formatUsd(sol.usd)})` : "—";
        if ($("#cryptoBlockHeight")) $("#cryptoBlockHeight").textContent = data.bitcoinNetwork?.blockHeight ? `#${data.bitcoinNetwork.blockHeight.toLocaleString()}` : "—";
        if ($("#cryptoFees")) {
          const f = data.bitcoinNetwork;
          $("#cryptoFees").textContent = f?.fastestFeeSatVb
            ? `Fast ${f.fastestFeeSatVb} · 30m ${f.halfHourFeeSatVb} · 1h ${f.hourFeeSatVb} sat/vB`
            : "—";
        }
        if (statusEl) {
          statusEl.textContent = `อัปเดตล่าสุด ${new Date(data.updatedAt).toLocaleTimeString("th-TH")} · Read-only Public API`;
        }
      } catch (err) {
        if (statusEl) statusEl.textContent = `ดึงข้อมูลไม่สำเร็จ: ${err?.message || err}`;
      } finally {
        refreshBtn.disabled = false;
      }
    }

    function runPowerSim() {
      const watts = Math.max(0, Number($("#cryptoSimWatts")?.value) || 0);
      const rateThb = Math.max(0, Number($("#cryptoSimRate")?.value) || 0);
      const hours = Math.min(24, Math.max(1, Number($("#cryptoSimHours")?.value) || 24));
      const dailyKwh = (watts / 1000) * hours;
      const dailyCost = dailyKwh * rateThb;
      const monthlyCost = dailyCost * 30;
      const out = $("#cryptoSimOutput");
      if (out) {
        out.textContent = `การใช้ไฟ: ${dailyKwh.toFixed(2)} kWh/วัน · ค่าไฟประมาณ ฿${dailyCost.toFixed(1)}/วัน (฿${Math.round(monthlyCost).toLocaleString("th-TH")}/เดือน) — การจำลองต้นทุนไฟในเครื่องเท่านั้น`;
      }
    }

    refreshBtn.addEventListener("click", loadCrypto);
    simForm?.addEventListener("input", runPowerSim);
    simForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      runPowerSim();
    });
    runPowerSim();
  }

  // =========================================================================
  // 5. PHASE 0 + 2: NEWS INTELLIGENCE (RSS Feeds + Gemini Digest)
  // =========================================================================
  let fetchedNewsItems = [];

  function initNewsModule() {
    const fetchBtn = $("#newsFetchBtn");
    const digestBtn = $("#newsDigestBtn");
    const topicSelect = $("#newsTopicSelect");
    const listEl = $("#newsFeedList");
    const statusEl = $("#newsStatus");
    const digestBox = $("#newsDigestOutput");
    if (!fetchBtn) return;

    async function loadFeeds() {
      fetchBtn.disabled = true;
      const topic = topicSelect?.value || "all";
      if (statusEl) statusEl.textContent = "กำลังดึงฟีดข่าวสาธารณะ (Read-only RSS)…";
      try {
        const resp = await fetch(`/api/news/feeds?topic=${encodeURIComponent(topic)}`, {
          headers: { Accept: "application/json" },
          cache: "no-store"
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        fetchedNewsItems = Array.isArray(data.items) ? data.items : [];
        if (digestBtn) digestBtn.disabled = fetchedNewsItems.length === 0;
        if (!fetchedNewsItems.length) {
          if (listEl) listEl.innerHTML = `<p class="studio-empty-cell">ไม่พบรายการข่าวจากฟีดในขณะนี้</p>`;
        } else if (listEl) {
          listEl.innerHTML = fetchedNewsItems
            .map(
              (item) => `
              <article class="news-item-card">
                <div class="news-item-meta">
                  <span class="news-topic-tag">${escapeHTML(item.topic.toUpperCase())}</span>
                  <strong>${escapeHTML(item.sourceName)}</strong>
                  <small>${escapeHTML(item.publishedAt || "")}</small>
                </div>
                <h4><a href="${escapeHTML(item.link)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.title)}</a></h4>
                <p>${escapeHTML(item.snippet || "กดลิงก์เพื่ออ่านบทความต้นฉบับ")}</p>
              </article>`
            )
            .join("");
        }
        const okSources = (data.sources || []).filter((s) => s.ok).length;
        if (statusEl) statusEl.textContent = `โหลดข่าวแล้ว ${fetchedNewsItems.length} รายการ จาก ${okSources}/${(data.sources || []).length} แหล่งข่าว`;
      } catch (err) {
        if (statusEl) statusEl.textContent = `โหลดข่าวไม่สำเร็จ: ${err?.message || err}`;
      } finally {
        fetchBtn.disabled = false;
      }
    }

    async function runDigest() {
      if (!fetchedNewsItems.length || !digestBtn) return;
      digestBtn.disabled = true;
      if (digestBox) digestBox.textContent = "Gemini กำลังสรุปประเด็นสำคัญพร้อมแหล่งอ้างอิง…";
      try {
        const resp = await fetch("/api/gemini/news-digest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: fetchedNewsItems.slice(0, 8) })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${resp.status}`);
        if (digestBox) digestBox.textContent = data.digest || "ไม่มีข้อความสรุป";
      } catch (err) {
        if (digestBox) digestBox.textContent = `สรุปข่าวไม่สำเร็จ: ${err?.message || err}`;
      } finally {
        digestBtn.disabled = false;
      }
    }

    fetchBtn.addEventListener("click", loadFeeds);
    digestBtn?.addEventListener("click", runDigest);
  }

  // =========================================================================
  // 6. PHASE 2: CREATIVE STUDIO + MOTORBOY GENERATOR V.3 ULTRA (MASCOT LOCK)
  // =========================================================================
  const MASCOT_V3_KEY = "motorboy.studio.mascotV3.v1";
  const MASCOT_MASTER1_DEFAULT = "./assets/mascot/rcmb-avatar.jpg";
  const MASCOT_MASTER2_DEFAULT = "./assets/mascot/rcmb-master2.png";

  const MASCOT_V3_LOCK = [
    "Use the exact same character, locked identity, do not change his face.",
    "Thai male mascot MotorBoy, age 35-40, short spiky black hair, faded sides, neatly trimmed short beard and mustache, medium tan skin, confident slight smile, thick eyebrows, sharp eyes.",
    "Signature item: Black watch on left wrist - MUST appear in every outfit.",
    'Brand DNA: Black-Red-White color only. Must have "M MotorBoy" or "RCMB MotorBoy" logo at least 1 place.',
    "Photorealistic AI mascot, sharp focus, 8k, ultra detailed."
  ].join("\n");

  const MASCOT_V3_NEGATIVE =
    "different face, changed face, no beard, clean shaven, long hair, smiling wide, different logo, wrong text, misspelled text, cartoon, anime, blurry, deformed hands, extra fingers, wrong colors";

  const MASCOT_V3_MASTER2_TEXT =
    "RCMB AI MASCOT + MotorBoy ECU REMAP + Read/Clear DTC, Remap/Tune ECU, Sensor Setup, Performance + Ride Better Live Smarter";

  const MASCOT_V3_OUTFITS = Object.freeze({
    "1": {
      id: "1",
      short: "1 Racing Team",
      label: "1. Racing Team — ชุดหลักพื้นขาว",
      prompt: "Black-Red-White MotorBoy Racing Team jacket over white tee with M MotorBoy chest logo and black watch on left wrist"
    },
    "2": {
      id: "2",
      short: "2 RCMB Jacket",
      label: "2. RCMB Jacket — ชุดแจ็คเก็ตโปสเตอร์ (Master 2)",
      prompt: "Black-Red racing jacket with RCMB MotorBoy badge on left chest, wrench-gear emblem on right sleeve, and black watch on left wrist"
    },
    "3": {
      id: "3",
      short: "3 ช่างซ่อม",
      label: "3. ช่างซ่อม — ชุดช่างดำ",
      prompt: "Black workshop mechanic uniform with red-white trim, RCMB MotorBoy logo patch on chest, and black watch on left wrist"
    },
    "4": {
      id: "4",
      short: "4 ทางการ",
      label: "4. ทางการ — โปโลดำออกงาน",
      prompt: "Smart black polo shirt with subtle red-white collar accent, embroidered M MotorBoy logo on left chest, and black watch on left wrist"
    },
    "5": {
      id: "5",
      short: "5 ชุดแข่ง",
      label: "5. ชุดแข่ง — เรซซิ่งสูทเต็มตัว",
      prompt: "Full Black-Red-White motorcycle racing leather suit with M MotorBoy and RCMB sponsor patches, black watch on left wrist"
    },
    "6": {
      id: "6",
      short: "6 ชุดไทยทำงาน",
      label: "6. ชุดไทยทำงาน — เสื้อไทยดำ-แดง",
      prompt: "Contemporary Thai traditional work shirt in Black-Red-White pattern with M MotorBoy chest emblem and black watch on left wrist"
    },
    "7": {
      id: "7",
      short: "7 ชุดไทยโบราณ",
      label: "7. ชุดไทยโบราณ — เสื้อไทยดำลายทอง + โจงกระเบน + สไบแดง",
      prompt: "Classic Thai outfit: black Thai silk shirt with subtle dark-red/white trim, black-red Chong Kraben, red shoulder sash (Sabai) with RCMB MotorBoy badge, and black watch on left wrist"
    },
    "8": {
      id: "8",
      short: "8 ชุด Kimono",
      label: "8. ชุด Kimono — กิโมโนดำลายคลื่นแดง-ขาว + โอบิแดง",
      prompt: "Black Kimono with red-and-white wave pattern, red Obi belt, embroidered RCMB MotorBoy crest on chest, and black watch on left wrist"
    }
  });

  let creativeGallery = loadJson(CREATIVE_KEY, []);
  if (!Array.isArray(creativeGallery)) creativeGallery = [];

  const savedMascotV3 = loadJson(MASCOT_V3_KEY, null);
  let mascotV3State = {
    master: savedMascotV3?.master === "1" ? "1" : "2",
    outfitId: MASCOT_V3_OUTFITS[savedMascotV3?.outfitId] ? savedMascotV3.outfitId : "2",
    pose: String(savedMascotV3?.pose || "ชูนิ้วโป้ง").slice(0, 80),
    prop: String(savedMascotV3?.prop || "แท็บเล็ต ECU REMAP").slice(0, 80),
    scene: String(savedMascotV3?.scene || "โปสเตอร์ ECU").slice(0, 100),
    textOverlay:
      typeof savedMascotV3?.textOverlay === "string"
        ? savedMascotV3.textOverlay.slice(0, 260)
        : MASCOT_V3_MASTER2_TEXT,
    master1CustomUrl: typeof savedMascotV3?.master1CustomUrl === "string" && savedMascotV3.master1CustomUrl.startsWith("data:image/")
      ? savedMascotV3.master1CustomUrl
      : "",
    master2CustomUrl: typeof savedMascotV3?.master2CustomUrl === "string" && savedMascotV3.master2CustomUrl.startsWith("data:image/")
      ? savedMascotV3.master2CustomUrl
      : ""
  };

  function persistMascotV3State() {
    const toStore = {
      master: mascotV3State.master,
      outfitId: mascotV3State.outfitId,
      pose: mascotV3State.pose,
      prop: mascotV3State.prop,
      scene: mascotV3State.scene,
      textOverlay: mascotV3State.textOverlay,
      master1CustomUrl: mascotV3State.master1CustomUrl.length <= 350_000 ? mascotV3State.master1CustomUrl : "",
      master2CustomUrl: mascotV3State.master2CustomUrl.length <= 350_000 ? mascotV3State.master2CustomUrl : ""
    };
    saveJson(MASCOT_V3_KEY, toStore);
  }

  function activeMasterImageSrc(masterId = mascotV3State.master) {
    if (masterId === "1") return mascotV3State.master1CustomUrl || MASCOT_MASTER1_DEFAULT;
    return mascotV3State.master2CustomUrl || MASCOT_MASTER2_DEFAULT;
  }

  function buildMascotV3Formula(spec = mascotV3State) {
    const masterId = spec.master === "1" ? "1" : "2";
    const masterLabel =
      masterId === "1"
        ? "MASTER 1 (White Studio Character Base — keep locked face, hair, trimmed beard, left-wrist black watch)"
        : "MASTER 2 (RCMB Poster — black-red MotorBoy jacket, wrench-gear sleeve emblem, purple-blue workshop bike backdrop)";
    const outfit = MASCOT_V3_OUTFITS[spec.outfitId] || MASCOT_V3_OUTFITS["2"];
    const pose = String(spec.pose || "กอดอก").trim();
    const prop = String(spec.prop || "none").trim();
    const scene = String(spec.scene || "อู่ซ่อม MotorBoy Racing Team").trim();
    const textOverlay = String(spec.textOverlay || "none").trim() || "none";

    return [
      MASCOT_V3_LOCK,
      `MASTER: ${masterId} — ${masterLabel}`,
      `OUTFIT: ${outfit.short} (${outfit.prompt})`,
      `POSE: ${pose}`,
      `PROP: ${prop}`,
      `BACKGROUND: ${scene}`,
      `TEXT OVERLAY: ${textOverlay}`
    ].join("\n");
  }

  function parseMascotV3Shorthand(rawText) {
    const raw = String(rawText || "").trim();
    const lower = raw.toLowerCase();

    let outfitId = "2";
    if (/ไทยโบราณ|โจงกระเบน|สไบ/.test(raw)) outfitId = "7";
    else if (/ชุดไทยทำงาน|ไทยทำงาน/.test(raw)) outfitId = "6";
    else if (/kimono|กิโมโน|โอบิ/.test(lower)) outfitId = "8";
    else if (/ชุดแข่ง|เรซซิ่ง|racing\s*suit/.test(lower)) outfitId = "5";
    else if (/ทางการ|โปโล|ออกงาน/.test(raw)) outfitId = "4";
    else if (/ช่างซ่อม|ชุดช่าง/.test(raw)) outfitId = "3";
    else if (/rcmb\s*jacket|แจ็คเก็ตโปสเตอร์|โปสเตอร์ขาย/.test(lower)) outfitId = "2";
    else if (/racing\s*team|พื้นขาว|ชุดหลัก/.test(lower)) outfitId = "1";

    let pose = "กอดอก";
    if (/งัดยาง|นั่งยอง/.test(raw)) pose = "นั่งยองงัดยาง";
    else if (/ชูนิ้วโป้ง|นิ้วโป้ง|thumbs/.test(lower)) pose = "ชูนิ้วโป้ง";
    else if (/คร่อมรถ|นั่งคร่อม/.test(raw)) pose = "นั่งคร่อมรถ";
    else if (/ชี้รถ|ยืนชี้/.test(raw)) pose = "ยืนชี้รถ";
    else if (/แท็บเล็ตจูน|จูนรถ/.test(raw)) pose = "ถือแท็บเล็ตจูนรถ";
    else if (/กอดอก/.test(raw)) pose = "กอดอก";

    let prop = "none";
    if (/เหล็กงัดยาง/.test(raw)) prop = "เหล็กงัดยาง";
    else if (/แท็บเล็ต|ecu\s*remap|tablet/.test(lower)) prop = "แท็บเล็ต ECU REMAP";
    else if (/ประแจ/.test(raw)) prop = "ประแจ";
    else if (/หมวกกันน็อค|หมวก/.test(raw)) prop = "หมวกกันน็อค";
    else if (/ยางรถ|ยาง/.test(raw)) prop = "ยางรถ";

    let scene = "อู่ซ่อม MotorBoy Racing Team";
    if (/โปสเตอร์\s*ecu|โปสเตอร์ขาย/.test(lower)) scene = "โปสเตอร์ ECU";
    else if (/พื้นขาว|สตูดิโอ/.test(raw)) scene = "พื้นขาวสตูดิโอ";
    else if (/กลางคืน|หน้าร้าน/.test(raw)) scene = "หน้าร้านกลางคืน";
    else if (/อู่|racing\s*team/.test(lower)) scene = "อู่ซ่อม MotorBoy Racing Team";

    const isPosterJob =
      /master\s*2|โปสเตอร์|ขายงาน|ecu\s*remap/.test(lower) ||
      (outfitId === "2" && scene === "โปสเตอร์ ECU");
    const master = isPosterJob ? "2" : "1";
    const textOverlay = isPosterJob ? MASCOT_V3_MASTER2_TEXT : "none";

    return { master, outfitId, pose, prop, scene, textOverlay };
  }

  function validateMascotV3(spec = mascotV3State, formula = buildMascotV3Formula(spec)) {
    const f = String(formula || "");
    const t = String(spec.textOverlay || "");
    const autoChecks = {
      face: /locked identity|do not change his face/i.test(f),
      beard: /short beard and mustache/i.test(f),
      watch: /black watch on left wrist/i.test(f),
      logo: /"M MotorBoy" or "RCMB MotorBoy"|RCMB MotorBoy/i.test(f),
      colors: /Black-Red-White color only/i.test(f),
      hands: /deformed hands,\s*extra fingers/i.test(MASCOT_V3_NEGATIVE),
      text:
        t === "none" ||
        t === "" ||
        (/RCMB/i.test(t) && /MotorBoy/i.test(t) && (!/ECU/i.test(t) || /ECU REMAP/i.test(t)))
    };
    const failed = Object.entries(autoChecks)
      .filter(([, ok]) => !ok)
      .map(([k]) => k);
    return {
      ok: failed.length === 0,
      passedCount: 7 - failed.length,
      failed,
      checks: autoChecks
    };
  }

  let activePoster = {
    headline: "RCMB AI MASCOT · ECU REMAP",
    subheadline: "Read / Clear DTC · Remap / Tune ECU · Sensor Setup · Ride Better Live Smarter",
    badgeText: "RCMB MOTORBOY · V.3 ULTRA",
    ctaText: "ทักแชตจองคิวจูน + เช็ก ECU",
    accentPrimary: "#e52b2b",
    accentSecondary: "#ffffff",
    aspectRatio: "1:1",
    theme: "neon-garage",
    prompt: "โปรโมชัน MotorBoy ECU REMAP พร้อมมาสคอต RCMB Master 2",
    socialCaption:
      "MotorBoy ECU REMAP พร้อมบริการ Read/Clear DTC, Remap/Tune ECU และ Sensor Setup โดยทีมช่าง MotorBoy Studio — Ride Better Live Smarter!",
    hashtags: ["#MotorBoyStudio", "#RCMBMotorBoy", "#ECURemap", "#RideBetterLiveSmarter"],
    mascotSpec: { ...mascotV3State }
  };

  function posterDimensions(ratio) {
    if (ratio === "4:5") return { w: 720, h: 900 };
    if (ratio === "16:9") return { w: 960, h: 540 };
    return { w: 760, h: 760 };
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const words = String(text || "").split(/\s+/);
    const lines = [];
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 4);
  }

  const cachedCanvasImages = new Map();
  function loadCanvasMascotImage(src, onLoad) {
    if (!src || typeof Image === "undefined") return null;
    const hit = cachedCanvasImages.get(src);
    if (hit) {
      if (hit.complete && hit.naturalWidth > 0) return hit;
      return null;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => onLoad?.();
    img.src = src;
    cachedCanvasImages.set(src, img);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  function drawCreativePosterContent(ctx, spec, w, h, mascotImg) {
    const isWhiteStudio = spec.theme === "workshop-clean" || spec.mascotSpec?.scene === "พื้นขาวสตูดิโอ";

    // Brand DNA Background (Black / Red / White)
    const bg = ctx.createLinearGradient(0, 0, w, h);
    if (isWhiteStudio) {
      bg.addColorStop(0, "#f5f6f8");
      bg.addColorStop(1, "#e5e7eb");
    } else {
      bg.addColorStop(0, "#09080d");
      bg.addColorStop(0.55, "#170b14");
      bg.addColorStop(1, "#07090f");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (!isWhiteStudio) {
      const glow1 = ctx.createRadialGradient(w * 0.85, h * 0.15, 10, w * 0.85, h * 0.15, w * 0.55);
      glow1.addColorStop(0, `${spec.accentPrimary || "#e52b2b"}48`);
      glow1.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, w, h);
    }

    // Outer Brand DNA border
    ctx.strokeStyle = spec.accentPrimary || "#e52b2b";
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, w - 40, h - 40);

    const mSpec = spec.mascotSpec || mascotV3State;
    const outfitObj = MASCOT_V3_OUTFITS[mSpec.outfitId] || MASCOT_V3_OUTFITS["2"];
    const hasMascot = Boolean(mascotImg && mascotImg.naturalWidth > 0);

    if (hasMascot) {
      if (w >= h) {
        // Square or 16:9: Mascot card on the right half
        const boxSize = Math.min(Math.round(w * 0.44), h - 92);
        const boxX = w - boxSize - 42;
        const boxY = Math.round((h - boxSize) / 2);
        ctx.save();
        ctx.fillStyle = "#0b0910";
        ctx.fillRect(boxX - 4, boxY - 4, boxSize + 8, boxSize + 8);
        ctx.strokeStyle = "#e52b2b";
        ctx.lineWidth = 3;
        ctx.strokeRect(boxX - 4, boxY - 4, boxSize + 8, boxSize + 8);
        ctx.drawImage(mascotImg, boxX, boxY, boxSize, boxSize);
        ctx.restore();
      } else {
        // 4:5 Portrait: Mascot banner top-center
        const boxW = w - 84;
        const boxH = Math.round(h * 0.44);
        const boxX = 42;
        const boxY = 96;
        ctx.save();
        ctx.strokeStyle = "#e52b2b";
        ctx.lineWidth = 3;
        ctx.strokeRect(boxX - 3, boxY - 3, boxW + 6, boxH + 6);
        const scale = Math.max(boxW / mascotImg.naturalWidth, boxH / mascotImg.naturalHeight);
        const sw = boxW / scale;
        const sh = boxH / scale;
        const sx = (mascotImg.naturalWidth - sw) / 2;
        const sy = Math.max(0, (mascotImg.naturalHeight - sh) * 0.2);
        ctx.drawImage(mascotImg, sx, sy, sw, sh, boxX, boxY, boxW, boxH);
        ctx.restore();
      }
    }

    const textMaxW = hasMascot && w >= h ? Math.round(w * 0.46) : w - 108;

    // Top badge
    ctx.fillStyle = isWhiteStudio ? "#b91c1c" : "#ff4d5a";
    ctx.font = '800 20px "Barlow Condensed", sans-serif';
    ctx.fillText(String(spec.badgeText || "RCMB MOTORBOY · V.3 ULTRA").toUpperCase(), 48, 72);

    // Headline
    ctx.fillStyle = isWhiteStudio ? "#111827" : "#ffffff";
    const headlineSize = spec.aspectRatio === "16:9" ? 42 : 48;
    ctx.font = `900 italic ${headlineSize}px "Barlow Condensed", sans-serif`;
    const headLines = wrapCanvasText(ctx, spec.headline, textMaxW);
    let y = spec.aspectRatio === "4:5" && hasMascot ? Math.round(h * 0.62) : Math.round(h * 0.28);
    headLines.forEach((line) => {
      ctx.fillText(line, 48, y);
      y += headlineSize + 8;
    });

    // Subheadline
    ctx.fillStyle = isWhiteStudio ? "#374151" : "#e2dce8";
    ctx.font = '500 22px system-ui, -apple-system, sans-serif';
    const subLines = wrapCanvasText(ctx, spec.subheadline, textMaxW);
    y += 10;
    subLines.forEach((line) => {
      ctx.fillText(line, 48, y);
      y += 30;
    });

    // Mascot V.3 Slot Tag strip
    y += 12;
    ctx.fillStyle = isWhiteStudio ? "#b91c1c" : "#f87171";
    ctx.font = '700 16px "Barlow Condensed", monospace';
    ctx.fillText(`M${mSpec.master || "2"} · ${outfitObj.short} · ${mSpec.pose || "กอดอก"}`, 48, Math.min(y, h - 148));

    // CTA Bar
    const ctaY = h - 114;
    ctx.fillStyle = spec.accentPrimary || "#e52b2b";
    ctx.fillRect(48, ctaY, Math.min(textMaxW, 350), 54);
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillText(spec.ctaText || "RCMB MOTORBOY", 66, ctaY + 34);

    // Footer signature
    ctx.fillStyle = isWhiteStudio ? "#4b5563" : "rgba(255,255,255,0.68)";
    ctx.font = '700 15px "Barlow Condensed", sans-serif';
    ctx.fillText(`RCMB MOTORBOY V.3 ULTRA · IDENTITY & BLACK WATCH LOCKED · ${spec.aspectRatio}`, 48, h - 38);
  }

  function renderCreativeCanvas(spec) {
    const canvas = $("#creativeCanvas");
    if (!canvas || typeof canvas.getContext !== "function") return;
    const { w, h } = posterDimensions(spec.aspectRatio);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const mSpec = spec.mascotSpec || mascotV3State;
    const src = activeMasterImageSrc(mSpec.master || "2");
    const img = loadCanvasMascotImage(src, () => {
      const freshCtx = canvas.getContext("2d");
      if (freshCtx) drawCreativePosterContent(freshCtx, spec, canvas.width, canvas.height, img || loadCanvasMascotImage(src));
    });
    drawCreativePosterContent(ctx, spec, w, h, img);
  }

  function buildPosterSvg(spec) {
    const { w, h } = posterDimensions(spec.aspectRatio);
    const mSpec = spec.mascotSpec || mascotV3State;
    const outfitObj = MASCOT_V3_OUTFITS[mSpec.outfitId] || MASCOT_V3_OUTFITS["2"];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#09080d"/>
      <stop offset="55%" stop-color="#170b14"/>
      <stop offset="100%" stop-color="#07090f"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <rect x="20" y="20" width="${w - 40}" height="${h - 40}" fill="none" stroke="${escapeHTML(spec.accentPrimary || "#e52b2b")}" stroke-width="4"/>
  <text x="48" y="72" fill="#ff4d5a" font-family="sans-serif" font-weight="800" font-size="20">${escapeHTML(spec.badgeText)}</text>
  <text x="48" y="${Math.round(h * 0.34)}" fill="#ffffff" font-family="sans-serif" font-weight="900" font-size="44">${escapeHTML(spec.headline)}</text>
  <text x="48" y="${Math.round(h * 0.48)}" fill="#e2dce8" font-family="sans-serif" font-size="22">${escapeHTML(spec.subheadline.slice(0, 80))}</text>
  <text x="48" y="${Math.round(h * 0.58)}" fill="#f87171" font-family="monospace" font-size="16">MASTER ${escapeHTML(mSpec.master || "2")} · ${escapeHTML(outfitObj.short)} · ${escapeHTML(mSpec.pose || "กอดอก")}</text>
  <rect x="48" y="${h - 114}" width="340" height="54" fill="${escapeHTML(spec.accentPrimary || "#e52b2b")}"/>
  <text x="66" y="${h - 80}" fill="#ffffff" font-family="sans-serif" font-weight="700" font-size="21">${escapeHTML(spec.ctaText)}</text>
  <text x="48" y="${h - 38}" fill="#d1d5db" font-family="sans-serif" font-size="15">RCMB MOTORBOY V.3 ULTRA · ${escapeHTML(spec.aspectRatio)}</text>
</svg>`;
  }

  function renderCreativeGallery() {
    const list = $("#creativeGalleryList");
    if (!list) return;
    if (!creativeGallery.length) {
      list.innerHTML = `<p class="studio-empty-cell">ยังไม่มีงานที่บันทึกไว้ — กดสร้างและบันทึกงานแรกของคุณ</p>`;
      return;
    }
    list.innerHTML = creativeGallery
      .slice(0, 8)
      .map(
        (asset) => `
        <article class="creative-saved-card">
          <div>
            <strong>${escapeHTML(asset.headline)}</strong>
            <small>${escapeHTML(asset.aspectRatio)} · ${escapeHTML(asset.theme)} · ${escapeHTML(asset.badgeText)}</small>
          </div>
          <button type="button" class="button button-small button-ghost" data-creative-load="${escapeHTML(asset.id)}">โหลด</button>
        </article>`
      )
      .join("");
  }

  function initCreativeStudio() {
    const form = $("#creativeForm");
    if (!form) return;

    function syncPreviewUI() {
      activePoster.mascotSpec = { ...mascotV3State };
      renderCreativeCanvas(activePoster);
      const captionEl = $("#creativeCaptionOut");
      if (captionEl) {
        captionEl.value = `${activePoster.socialCaption || ""}\n\n${(activePoster.hashtags || []).join(" ")}`.trim();
      }
    }

    function syncMascotV3UI({ renderPoster = false } = {}) {
      const m1Card = $("#mascotMasterCard1");
      const m2Card = $("#mascotMasterCard2");
      const badge = $("#mascotV3Badge");
      const m1Img = $("#mascotMasterImg1");
      const m2Img = $("#mascotMasterImg2");

      if (m1Img) m1Img.src = activeMasterImageSrc("1");
      if (m2Img) m2Img.src = activeMasterImageSrc("2");
      if (m1Card) {
        const is1 = mascotV3State.master === "1";
        m1Card.classList.toggle("active", is1);
        m1Card.setAttribute("aria-pressed", String(is1));
      }
      if (m2Card) {
        const is2 = mascotV3State.master === "2";
        m2Card.classList.toggle("active", is2);
        m2Card.setAttribute("aria-pressed", String(is2));
      }
      if (badge) {
        badge.textContent = mascotV3State.master === "1" ? "MASTER 1 · CUSTOM OUTFIT" : "MASTER 2 · RCMB POSTER";
      }

      if ($("#mascotMasterSelect")) $("#mascotMasterSelect").value = mascotV3State.master;
      if ($("#mascotOutfitSelect")) $("#mascotOutfitSelect").value = mascotV3State.outfitId;
      if ($("#mascotPoseSelect")) $("#mascotPoseSelect").value = mascotV3State.pose;
      if ($("#mascotPropSelect")) $("#mascotPropSelect").value = mascotV3State.prop;
      if ($("#mascotSceneSelect")) $("#mascotSceneSelect").value = mascotV3State.scene;
      if ($("#mascotTextInput")) $("#mascotTextInput").value = mascotV3State.textOverlay;

      const formula = buildMascotV3Formula(mascotV3State);
      if ($("#mascotFormulaOutput")) $("#mascotFormulaOutput").value = formula;
      if ($("#mascotNegativeOutput")) $("#mascotNegativeOutput").value = MASCOT_V3_NEGATIVE;

      runMascotChecklistValidation(formula);
      persistMascotV3State();

      if (renderPoster) {
        applyMascotToActivePoster();
        syncPreviewUI();
      }
    }

    function runMascotChecklistValidation(formula = buildMascotV3Formula(mascotV3State)) {
      const auto = validateMascotV3(mascotV3State, formula);
      const boxes = $$("[data-v3-check]");
      const checkedCount = boxes.filter((b) => b.checked).length;
      const badge = $("#mascotChecklistStatus");
      const note = $("#mascotAutoCheckNote");
      const allPass = auto.ok && checkedCount === boxes.length;
      if (badge) {
        badge.textContent = allPass ? "7/7 READY" : `CHECK ${Math.min(auto.passedCount, checkedCount)}/7`;
        badge.className = `registry-status ${allPass ? "available" : "planned"}`;
      }
      if (note) {
        note.textContent = auto.ok
          ? "ผ่านเกณฑ์ล็อคอัตลักษณ์ V.3 ครบทั้งหน้า, หนวด, นาฬิกาดำ, โลโก้ MotorBoy, สีดำ-แดง-ขาว และตัวสะกด"
          : `พบจุดต้องตรวจสอบในสูตร: ${auto.failed.join(", ")} (แนะนำตรวจตัวสะกด RCMB / MotorBoy / ECU REMAP)`;
      }
      return auto;
    }

    function applyMascotToActivePoster() {
      const outfit = MASCOT_V3_OUTFITS[mascotV3State.outfitId] || MASCOT_V3_OUTFITS["2"];
      const isMaster2 = mascotV3State.master === "2";
      activePoster = {
        ...activePoster,
        headline: isMaster2 ? "RCMB AI MASCOT · ECU REMAP" : `MOTORBOY · ${outfit.short.toUpperCase()}`,
        subheadline:
          mascotV3State.textOverlay && mascotV3State.textOverlay !== "none"
            ? mascotV3State.textOverlay
            : `ท่า${mascotV3State.pose}${mascotV3State.prop !== "none" ? ` · ถือ${mascotV3State.prop}` : ""} · ฉาก${mascotV3State.scene}`,
        badgeText: isMaster2 ? "RCMB MOTORBOY · MASTER 2" : "MOTORBOY STUDIO · MASTER 1",
        ctaText: isMaster2 ? "Read/Clear DTC · Remap ECU" : "MotorBoy Racing Team",
        accentPrimary: "#e52b2b",
        accentSecondary: "#ffffff",
        theme: mascotV3State.scene === "พื้นขาวสตูดิโอ" ? "workshop-clean" : "neon-garage",
        mascotSpec: { ...mascotV3State }
      };
      if ($("#creativeTheme")) $("#creativeTheme").value = activePoster.theme;
    }

    // Master card click/keyboard + Upload/Reset
    let pendingUploadTarget = "1";
    const uploadInput = $("#mascotMasterUploadInput");

    $$(".mascot-master-card").forEach((card) => {
      const selectMaster = (e) => {
        if (e.target.closest("button")) return;
        const m = card.dataset.mascotMaster === "1" ? "1" : "2";
        mascotV3State.master = m;
        if (m === "2") {
          mascotV3State.outfitId = "2";
          mascotV3State.pose = "ชูนิ้วโป้ง";
          mascotV3State.prop = "แท็บเล็ต ECU REMAP";
          mascotV3State.scene = "โปสเตอร์ ECU";
          mascotV3State.textOverlay = MASCOT_V3_MASTER2_TEXT;
        }
        syncMascotV3UI({ renderPoster: true });
      };
      card.addEventListener("click", selectMaster);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectMaster(e);
        }
      });
    });

    $$("[data-mascot-upload]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        pendingUploadTarget = btn.dataset.mascotUpload === "2" ? "2" : "1";
        uploadInput?.click();
      });
    });

    $$("[data-mascot-reset]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = btn.dataset.mascotReset === "2" ? "2" : "1";
        if (target === "1") mascotV3State.master1CustomUrl = "";
        else mascotV3State.master2CustomUrl = "";
        syncMascotV3UI({ renderPoster: true });
        toast(`รีเซ็ตรูป Master ${target} เป็นภาพตั้งต้นแล้ว`);
      });
    });

    uploadInput?.addEventListener("change", () => {
      const file = uploadInput.files?.[0];
      uploadInput.value = "";
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        toast("ไฟล์ภาพใหญ่เกิน 8 MB", true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        if (!dataUrl.startsWith("data:image/")) return;
        const tmpImg = new Image();
        tmpImg.onload = () => {
          const maxDim = 720;
          const scale = Math.min(1, maxDim / Math.max(tmpImg.width || 1, tmpImg.height || 1));
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(tmpImg.width * scale));
          c.height = Math.max(1, Math.round(tmpImg.height * scale));
          const cctx = c.getContext("2d");
          let finalUrl = dataUrl;
          if (cctx) {
            cctx.drawImage(tmpImg, 0, 0, c.width, c.height);
            finalUrl = c.toDataURL("image/jpeg", 0.86);
          }
          if (pendingUploadTarget === "1") mascotV3State.master1CustomUrl = finalUrl;
          else mascotV3State.master2CustomUrl = finalUrl;
          mascotV3State.master = pendingUploadTarget;
          syncMascotV3UI({ renderPoster: true });
          toast(`อัปเดตรูปอ้างอิง Master ${pendingUploadTarget} แล้ว`);
        };
        tmpImg.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });

    // Shorthand translator & quick presets
    function applyShorthand(text) {
      if (!String(text || "").trim()) {
        toast("พิมพ์คำสั่งสั้น V.3 ก่อน เช่น ชุดไทยโบราณ ท่างัดยาง ถือเหล็กงัดยาง ฉากอู่ซ่อม", true);
        return;
      }
      const parsed = parseMascotV3Shorthand(text);
      mascotV3State = { ...mascotV3State, ...parsed };
      syncMascotV3UI({ renderPoster: true });
      toast(`แปลสูตร V.3 แล้ว: Master ${parsed.master} · ${MASCOT_V3_OUTFITS[parsed.outfitId]?.short}`);
    }

    $("#mascotTranslateBtn")?.addEventListener("click", () => {
      applyShorthand($("#mascotShorthandInput")?.value || "");
    });

    $$("[data-mascot-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = btn.dataset.mascotPreset || "";
        if ($("#mascotShorthandInput")) $("#mascotShorthandInput").value = text;
        applyShorthand(text);
      });
    });

    // 6-slot change handlers
    $("#mascotMasterSelect")?.addEventListener("change", (e) => {
      mascotV3State.master = e.target.value === "1" ? "1" : "2";
      syncMascotV3UI({ renderPoster: true });
    });
    $("#mascotOutfitSelect")?.addEventListener("change", (e) => {
      if (MASCOT_V3_OUTFITS[e.target.value]) {
        mascotV3State.outfitId = e.target.value;
        if (e.target.value !== "2" && mascotV3State.master === "2") {
          mascotV3State.master = "1";
        }
        syncMascotV3UI({ renderPoster: true });
      }
    });
    $("#mascotPoseSelect")?.addEventListener("change", (e) => {
      mascotV3State.pose = e.target.value;
      syncMascotV3UI({ renderPoster: true });
    });
    $("#mascotPropSelect")?.addEventListener("change", (e) => {
      mascotV3State.prop = e.target.value;
      syncMascotV3UI({ renderPoster: true });
    });
    $("#mascotSceneSelect")?.addEventListener("change", (e) => {
      mascotV3State.scene = e.target.value;
      syncMascotV3UI({ renderPoster: true });
    });
    $("#mascotTextInput")?.addEventListener("input", (e) => {
      mascotV3State.textOverlay = e.target.value;
      syncMascotV3UI({ renderPoster: false });
    });

    // Output action buttons
    $("#mascotRenderCanvasBtn")?.addEventListener("click", () => {
      syncMascotV3UI({ renderPoster: true });
      toast("เรนเดอร์มาสคอต V.3 ลงแคนวาสแล้ว");
    });

    $("#mascotApplyPosterTextBtn")?.addEventListener("click", () => {
      mascotV3State.master = "2";
      mascotV3State.outfitId = "2";
      mascotV3State.pose = "ชูนิ้วโป้ง";
      mascotV3State.prop = "แท็บเล็ต ECU REMAP";
      mascotV3State.scene = "โปสเตอร์ ECU";
      mascotV3State.textOverlay = MASCOT_V3_MASTER2_TEXT;
      syncMascotV3UI({ renderPoster: true });
      toast("โหลดข้อความและชุด Master 2 (RCMB Poster) แล้ว");
    });

    $("#mascotCopyPromptBtn")?.addEventListener("click", async () => {
      const fullText = `${buildMascotV3Formula(mascotV3State)}\n\nNEGATIVE PROMPT:\n${MASCOT_V3_NEGATIVE}`;
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(fullText);
        toast("คัดลอกสูตร MotorBoy V.3 ULTRA + Negative Prompt แล้ว");
      } catch {
        toast("พร้อมคัดลอกในช่อง Formula Output ด้านบน");
      }
    });

    $("#mascotGeminiCaptionBtn")?.addEventListener("click", () => {
      const outfit = MASCOT_V3_OUTFITS[mascotV3State.outfitId] || MASCOT_V3_OUTFITS["2"];
      const promptEl = $("#creativePrompt");
      if (promptEl) {
        promptEl.value = `ทำแคปชันและพาดหัวโปสเตอร์ MotorBoy (Master ${mascotV3State.master}, ชุด ${outfit.label}, ท่า ${mascotV3State.pose}, พร็อพ ${mascotV3State.prop}, ฉาก ${mascotV3State.scene})`;
      }
      form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    $("#mascotAutoCheckBtn")?.addEventListener("click", () => {
      const formula = buildMascotV3Formula(mascotV3State);
      const res = runMascotChecklistValidation(formula);
      $$("[data-v3-check]").forEach((box) => {
        const key = box.dataset.v3Check;
        if (key && key in res.checks) box.checked = Boolean(res.checks[key]);
      });
      runMascotChecklistValidation(formula);
      toast(res.ok ? "Ultrathink Check 7/7 ผ่านครบ!" : `พบข้อควรตรวจ: ${res.failed.join(", ")}`, !res.ok);
    });

    $$("[data-v3-check]").forEach((box) => {
      box.addEventListener("change", () => runMascotChecklistValidation());
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const prompt = $("#creativePrompt").value.trim();
      const aspectRatio = $("#creativeRatio").value;
      const theme = $("#creativeTheme").value;
      const btn = $("#creativeGenerateBtn");
      const status = $("#creativeStatus");

      if (!prompt) {
        toast("กรุณาใส่ไอเดียโปสเตอร์หรือโปรโมชัน", true);
        return;
      }

      btn.disabled = true;
      if (status) status.textContent = "Gemini กำลังออกแบบพาดหัว แคปชัน และโทนสี Brand DNA…";
      try {
        const outfit = MASCOT_V3_OUTFITS[mascotV3State.outfitId] || MASCOT_V3_OUTFITS["2"];
        const resp = await fetch("/api/gemini/creative", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            aspectRatio,
            theme,
            mascotSpec: {
              master: mascotV3State.master,
              outfit: outfit.label,
              pose: mascotV3State.pose,
              prop: mascotV3State.prop,
              scene: mascotV3State.scene
            }
          })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${resp.status}`);

        activePoster = {
          ...data.creative,
          aspectRatio: data.aspectRatio,
          theme: data.theme,
          prompt,
          mascotSpec: { ...mascotV3State }
        };
        window.MotorBoyQuota?.recordAiCall?.();
        syncPreviewUI();
        if (status) status.textContent = `สร้างเสร็จแล้วด้วย ${data.model} · พร้อมดาวน์โหลด PNG/SVG หรือบันทึก`;
      } catch (err) {
        if (status) status.textContent = `สร้างไม่สำเร็จ: ${err?.message || err}`;
      } finally {
        btn.disabled = false;
      }
    });

    $("#creativeRatio")?.addEventListener("change", () => {
      activePoster.aspectRatio = $("#creativeRatio").value;
      syncPreviewUI();
    });

    $("#creativeTheme")?.addEventListener("change", () => {
      activePoster.theme = $("#creativeTheme").value;
      syncPreviewUI();
    });

    $("#creativeDownloadPng")?.addEventListener("click", () => {
      const canvas = $("#creativeCanvas");
      if (!canvas) return;
      canvas.toBlob?.((blob) => {
        if (blob) {
          downloadBlob(blob, `motorboy-poster-m${mascotV3State.master}-${activePoster.aspectRatio.replace(":", "x")}.png`);
          toast("ดาวน์โหลดโปสเตอร์ PNG แล้ว");
        }
      }, "image/png");
    });

    $("#creativeDownloadSvg")?.addEventListener("click", () => {
      const svg = buildPosterSvg(activePoster);
      downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `motorboy-poster-m${mascotV3State.master}-${activePoster.aspectRatio.replace(":", "x")}.svg`);
      toast("ดาวน์โหลดโปสเตอร์ SVG แล้ว");
    });

    $("#creativeSaveAsset")?.addEventListener("click", async () => {
      const record = {
        id: `crt_${Date.now().toString(36)}`,
        headline: activePoster.headline,
        subheadline: activePoster.subheadline,
        aspectRatio: activePoster.aspectRatio,
        theme: activePoster.theme,
        prompt: activePoster.prompt,
        badgeText: activePoster.badgeText,
        ctaText: activePoster.ctaText,
        accentPrimary: activePoster.accentPrimary,
        accentSecondary: activePoster.accentSecondary,
        socialCaption: activePoster.socialCaption,
        hashtags: activePoster.hashtags,
        mascotSpec: { ...mascotV3State },
        updatedAt: Date.now()
      };
      creativeGallery.unshift(record);
      creativeGallery = creativeGallery.slice(0, 20);
      saveJson(CREATIVE_KEY, creativeGallery);
      renderCreativeGallery();
      toast("บันทึกงานออกแบบในเครื่องแล้ว");
      if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
        window.MotorBoyCloud.saveCreativeAssetRecord(record).catch(() => {});
      }
      scheduleOwnerPinPush();
    });

    $("#creativeGalleryList")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-creative-load]");
      if (!btn) return;
      const found = creativeGallery.find((x) => x.id === btn.dataset.creativeLoad);
      if (!found) return;
      activePoster = { ...found };
      if (found.mascotSpec) {
        mascotV3State = { ...mascotV3State, ...found.mascotSpec };
        syncMascotV3UI({ renderPoster: false });
      }
      if ($("#creativeRatio")) $("#creativeRatio").value = activePoster.aspectRatio;
      if ($("#creativeTheme")) $("#creativeTheme").value = activePoster.theme;
      syncPreviewUI();
      toast("โหลดงานออกแบบลงแคนวาสแล้ว");
    });

    window.MotorBoyMascotV3 = {
      IDENTITY_LOCK: MASCOT_V3_LOCK,
      NEGATIVE_PROMPT: MASCOT_V3_NEGATIVE,
      MASTER_POSTER_TEXT: MASCOT_V3_MASTER2_TEXT,
      OUTFITS: MASCOT_V3_OUTFITS,
      getState: () => ({ ...mascotV3State }),
      setState: (patch) => {
        mascotV3State = { ...mascotV3State, ...(patch || {}) };
        syncMascotV3UI({ renderPoster: true });
        return { ...mascotV3State };
      },
      parseShorthand: (text) => {
        const parsed = parseMascotV3Shorthand(text);
        mascotV3State = { ...mascotV3State, ...parsed };
        syncMascotV3UI({ renderPoster: true });
        return { parsed, formula: buildMascotV3Formula(mascotV3State) };
      },
      buildFormula: buildMascotV3Formula,
      validate: () => validateMascotV3(mascotV3State, buildMascotV3Formula(mascotV3State)),
      renderToCanvas: () => {
        applyMascotToActivePoster();
        syncPreviewUI();
      }
    };

    syncMascotV3UI({ renderPoster: false });
    syncPreviewUI();
    renderCreativeGallery();
  }

  // =========================================================================
  // 6B. HUGGING FACE CHARACTER PACK CONNECTOR (LOCAL IMPORT + LIVE HUB)
  // =========================================================================
  function initHuggingFaceConnector() {
    const panel = $("#hfConnectorPanel");
    if (!panel) return;

    const repoInput = $("#hfRepoInput");
    const syncBtn = $("#hfSyncBtn");
    const localBtn = $("#hfLoadLocalBtn");
    const applyBtn = $("#hfApplyPromptBtn");
    const copyCaptionBtn = $("#hfCopyCaptionBtn");
    const copyVideoBtn = $("#hfCopyVideoBtn");
    const fileSelect = $("#hfFileSelect");
    const filePreview = $("#hfFilePreview");
    const statusBadge = $("#hfStatusBadge");
    const statusNote = $("#hfStatusNote");
    const metaRepo = $("#hfMetaRepo");
    const metaSha = $("#hfMetaSha");
    const metaTriggers = $("#hfMetaTriggers");
    const metaWeights = $("#hfMetaWeights");
    const metaToken = $("#hfMetaToken");
    const metaFiles = $("#hfMetaFiles");

    let activeBundle = null;
    let activeSource = "local";

    function setBadge(label, stateClass = "available") {
      if (!statusBadge) return;
      statusBadge.textContent = label;
      statusBadge.className = `registry-status ${stateClass}`;
    }

    function renderBundleMeta(bundle, sourceLabel) {
      activeBundle = bundle || null;
      activeSource = bundle?.mode === "hf-live" ? "hf-live" : "local";
      if (!bundle) return;

      if (metaRepo) metaRepo.textContent = bundle.repoId || "—";
      if (metaSha) metaSha.textContent = String(bundle.sha || "main").slice(0, 12);
      const triggers = Array.isArray(bundle.characterPack?.triggerWords) && bundle.characterPack.triggerWords.length
        ? bundle.characterPack.triggerWords.join(", ")
        : "—";
      if (metaTriggers) metaTriggers.textContent = triggers;
      const weights = Array.isArray(bundle.weightFiles) ? bundle.weightFiles : [];
      if (metaWeights) {
        metaWeights.textContent = weights.length
          ? `${weights.length} file(s): ${weights.slice(0, 2).join(", ")}`
          : "0 (Prompt Pack)";
      }
      if (metaFiles) metaFiles.textContent = `${Array.isArray(bundle.files) ? bundle.files.length : 0} file(s)`;

      if (fileSelect && Array.isArray(bundle.files) && bundle.files.length) {
        const previous = fileSelect.value;
        fileSelect.innerHTML = "";
        for (const rel of bundle.files) {
          const opt = document.createElement("option");
          opt.value = rel;
          opt.textContent = rel;
          fileSelect.appendChild(opt);
        }
        if (bundle.files.includes(previous)) {
          fileSelect.value = previous;
        }
      }

      if (statusNote) {
        const weightInfo = weights.length
          ? `พบไฟล์น้ำหนักโมเดล ${weights.length} ไฟล์`
          : "ชุดนี้เป็น Character Identity Pack & Prompt Templates (ยังไม่มีไฟล์ .safetensors/.ckpt ใน repo)";
        statusNote.textContent = `${sourceLabel}: ${bundle.repoId} (${String(bundle.sha || "main").slice(0, 8)}) — ${weightInfo}`;
      }
    }

    async function loadFilePreview() {
      const filePath = fileSelect?.value || "";
      if (!filePath || !filePreview) return;
      filePreview.value = `กำลังโหลด ${filePath}…`;
      try {
        const resp = await fetch("/api/huggingface/file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: activeSource === "local" ? "local" : "hf",
            repoId: activeBundle?.repoId || repoInput?.value || "sirisakboy/motorboy-studio-character",
            ref: activeBundle?.sha || "main",
            filePath
          })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          throw new Error(data.message || data.error || `HTTP ${resp.status}`);
        }
        filePreview.value = data.content || "(ไฟล์ว่าง)";
      } catch (err) {
        filePreview.value = `โหลดไฟล์ไม่สำเร็จ: ${err?.message || err}`;
      }
    }

    async function refreshStatus() {
      try {
        const resp = await fetch("/api/huggingface/status", { cache: "no-store" });
        const data = await resp.json();
        if (!resp.ok || !data.ok) return null;
        if (metaToken) {
          metaToken.textContent = data.tokenConfigured ? "CONFIGURED (SERVER)" : "PUBLIC MODE";
        }
        return data;
      } catch {
        if (metaToken) metaToken.textContent = "OFFLINE";
        return null;
      }
    }

    async function loadLocalBundle({ quiet = false } = {}) {
      try {
        const resp = await fetch("/api/huggingface/local", { cache: "no-store" });
        const data = await resp.json();
        if (!resp.ok || !data.ok || !data.bundle) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        renderBundleMeta(data.bundle, "โหลดชุดที่นำเข้าในเครื่องแล้ว");
        setBadge("LOCAL IMPORTED", "available");
        await loadFilePreview();
        if (!quiet) toast(`โหลดชุดตัวละครในเครื่อง ${data.bundle.repoId} แล้ว`);
        return data.bundle;
      } catch (err) {
        setBadge("UNAVAILABLE", "planned");
        if (!quiet) toast(`โหลดชุดในเครื่องไม่สำเร็จ: ${err?.message || err}`, true);
        return null;
      }
    }

    async function syncFromHub(rawRepo) {
      const repoValue = String(rawRepo ?? repoInput?.value ?? "sirisakboy/motorboy-studio-character").trim();
      if (repoInput) repoInput.value = repoValue;
      if (syncBtn) syncBtn.disabled = true;
      setBadge("SYNCING…", "planned");
      if (statusNote) statusNote.textContent = `กำลังซิงก์ข้อมูลล่าสุดจาก Hugging Face Hub (${repoValue})…`;
      try {
        const resp = await fetch("/api/huggingface/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ repoId: repoValue })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok || !data.bundle) {
          throw new Error(data.message || data.error || `HTTP ${resp.status}`);
        }
        renderBundleMeta(
          data.bundle,
          data.cached ? "ซิงก์จากแคช Hugging Face" : "ซิงก์สดจาก Hugging Face สำเร็จ"
        );
        setBadge(data.bundle.private ? "PRIVATE SYNCED" : "LIVE SYNCED", "available");
        await loadFilePreview();
        toast(`ซิงก์โมเดล ${data.bundle.repoId} สำเร็จ`);
        return data.bundle;
      } catch (err) {
        setBadge("SYNC ERROR", "planned");
        if (statusNote) statusNote.textContent = `ซิงก์จาก HF ไม่สำเร็จ: ${err?.message || err}`;
        toast(`ซิงก์จาก HF ไม่สำเร็จ: ${err?.message || err}`, true);
        return null;
      } finally {
        if (syncBtn) syncBtn.disabled = false;
      }
    }

    function applyCharacterPrompt() {
      const pack = activeBundle?.characterPack;
      if (!pack) {
        toast("ยังไม่มีข้อมูล Character Pack — กดโหลดชุดในเครื่องหรือซิงก์สดก่อน", true);
        return;
      }
      const combined = [
        pack.universalPrompt || pack.characterLock || "",
        pack.captionTemplate ? `TRIGGER CAPTION: ${pack.captionTemplate}` : ""
      ].filter(Boolean).join("\n\n");

      const formulaOut = $("#mascotFormulaOutput");
      if (formulaOut && combined) formulaOut.value = combined;
      const negOut = $("#mascotNegativeOutput");
      if (negOut && pack.negativePrompt) negOut.value = pack.negativePrompt;
      const creativePrompt = $("#creativePrompt");
      if (creativePrompt && !creativePrompt.value.trim()) {
        creativePrompt.value = "โปสเตอร์ช่างบอย MotorBoy Studio โทนสีธงชาติไทย แดง-ขาว-น้ำเงินเข้ม โลโก้พื้นเหลือง BUILD • RIDE • REPEAT";
      }
      toast("นำพรอมต์อัตลักษณ์ช่างบอยจาก Hugging Face ไปใช้แล้ว");
    }

    async function copyText(text, okMsg, emptyMsg) {
      if (!text) {
        toast(emptyMsg, true);
        return;
      }
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        toast(okMsg);
      } catch {
        if (filePreview) filePreview.value = text;
        toast("พร้อมคัดลอกในช่องแสดงไฟล์ด้านล่าง");
      }
    }

    syncBtn?.addEventListener("click", () => syncFromHub());
    localBtn?.addEventListener("click", () => loadLocalBundle({ quiet: false }));
    fileSelect?.addEventListener("change", () => loadFilePreview());
    applyBtn?.addEventListener("click", applyCharacterPrompt);
    copyCaptionBtn?.addEventListener("click", () =>
      copyText(activeBundle?.characterPack?.captionTemplate || "", "คัดลอก LoRA Caption Template แล้ว", "ไม่พบ caption-template.txt")
    );
    copyVideoBtn?.addEventListener("click", () =>
      copyText(activeBundle?.characterPack?.videoTemplate || "", "คัดลอก Video Prompt 9:16 แล้ว", "ไม่พบ video-garage.md")
    );

    window.MotorBoyHuggingFace = {
      refreshStatus,
      loadLocal: () => loadLocalBundle({ quiet: true }),
      sync: syncFromHub,
      getBundle: () => activeBundle
    };

    refreshStatus();
    loadLocalBundle({ quiet: true });
  }

  // =========================================================================
  // 7. PHASE 2: LIVE CONVERSATION (Mic Consent + Gemini Transcribe + TTS)
  // =========================================================================
  function initLiveConversation() {
    const consentBox = $("#liveMicConsent");
    const recordBtn = $("#liveRecordBtn");
    const stopAudioBtn = $("#liveStopAudioBtn");
    const textForm = $("#liveTextForm");
    const statusEl = $("#liveVoiceStatus");
    const logEl = $("#liveTranscriptLog");
    const audioEl = $("#liveAudioPlayer");
    if (!recordBtn) return;

    let mediaRecorder = null;
    let audioChunks = [];
    let activeStream = null;
    let isRecording = false;

    function appendTurn(role, text, meta = "") {
      if (!logEl) return;
      const item = document.createElement("div");
      item.className = `live-turn ${role}`;
      item.innerHTML = `<span class="live-turn-role">${escapeHTML(role === "user" ? "YOU" : "RCMB VOICE")}</span><p>${escapeHTML(text)}</p>${meta ? `<small>${escapeHTML(meta)}</small>` : ""}`;
      logEl.appendChild(item);
      logEl.scrollTop = logEl.scrollHeight;
    }

    async function sendVoicePayload(payload) {
      const voiceName = $("#liveVoiceSelect")?.value || "Kore";
      const enableTts = Boolean($("#liveEnableTts")?.checked ?? true);
      if (statusEl) statusEl.textContent = "กำลังส่งให้ Gemini ถอดเสียงและสร้างเสียงตอบกลับ…";
      try {
        const resp = await fetch("/api/gemini/voice-turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, voiceName, enableTts })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${resp.status}`);
        if (payload.audioBase64) {
          appendTurn("user", data.transcript, "Transcribed via Gemini");
        }
        appendTurn("assistant", data.reply, data.ttsUsed ? `Voice: ${voiceName} (WAV)` : "Text reply");
        if (data.audioDataUrl && audioEl) {
          audioEl.src = data.audioDataUrl;
          audioEl.hidden = false;
          audioEl.play().catch(() => {});
          if (stopAudioBtn) stopAudioBtn.disabled = false;
        }
        if (statusEl) statusEl.textContent = "ตอบกลับเรียบร้อย · พร้อมรับคำถามถัดไป";
      } catch (err) {
        if (statusEl) statusEl.textContent = `เกิดข้อผิดพลาด: ${err?.message || err}`;
      }
    }

    consentBox?.addEventListener("change", () => {
      recordBtn.disabled = !consentBox.checked;
      if (statusEl) {
        statusEl.textContent = consentBox.checked
          ? "อนุญาตไมโครโฟนแล้ว · กดปุ่มเริ่มพูดเพื่ออัดเสียงส่งให้ RCMB"
          : "กรุณาติ๊กยืนยันสิทธิ์ไมโครโฟนก่อนอัดเสียง (หรือพิมพ์ข้อความด้านล่าง)";
      }
    });

    recordBtn.addEventListener("click", async () => {
      if (!consentBox?.checked) {
        toast("กรุณายืนยันสิทธิ์ไมโครโฟนก่อนเริ่มอัดเสียง", true);
        return;
      }
      if (!isRecording) {
        if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder !== "function") {
          if (statusEl) statusEl.textContent = "เบราว์เซอร์นี้ไม่รองรับ MediaRecorder — ใช้ช่องพิมพ์ข้อความด้านล่างแทนได้";
          return;
        }
        try {
          activeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
          mediaRecorder = mimeType ? new MediaRecorder(activeStream, { mimeType }) : new MediaRecorder(activeStream);
          audioChunks = [];
          mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) audioChunks.push(e.data);
          };
          mediaRecorder.onstop = async () => {
            activeStream?.getTracks().forEach((t) => t.stop());
            activeStream = null;
            const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
            const buffer = await blob.arrayBuffer();
            const bytes = new Uint8Array(buffer);
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000) {
              binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            }
            const audioBase64 = btoa(binary);
            await sendVoicePayload({ audioBase64, mimeType: blob.type || "audio/webm" });
          };
          mediaRecorder.start();
          isRecording = true;
          recordBtn.classList.add("is-recording");
          recordBtn.textContent = "หยุดอัดและส่งเสียง";
          if (statusEl) statusEl.textContent = "กำลังบันทึกเสียง… พูดคำถามแล้วกดหยุด";
        } catch (err) {
          if (statusEl) statusEl.textContent = `เปิดไมโครโฟนไม่สำเร็จ: ${err?.message || err}`;
        }
      } else {
        isRecording = false;
        recordBtn.classList.remove("is-recording");
        recordBtn.textContent = "กดเพื่อพูด (Push-to-Talk)";
        mediaRecorder?.stop();
      }
    });

    stopAudioBtn?.addEventListener("click", () => {
      if (audioEl) {
        audioEl.pause();
        audioEl.currentTime = 0;
      }
      stopAudioBtn.disabled = true;
    });

    textForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = $("#liveTextInput");
      const text = input?.value.trim() || "";
      if (!text) return;
      input.value = "";
      appendTurn("user", text);
      await sendVoicePayload({ text });
    });
  }

  // =========================================================================
  // 8. PHASE 2 + 3: AI AGENT EVOLUTION + GITHUB / GITLAB OAUTH HUB
  // =========================================================================
  let agentEvals = loadJson(AGENT_EVALS_KEY, []);
  if (!Array.isArray(agentEvals)) agentEvals = [];

  function renderAgentEvals() {
    const list = $("#agentEvalList");
    if (!list) return;
    if (!agentEvals.length) {
      list.innerHTML = `<p class="studio-empty-cell">ยังไม่มีประวัติการประเมินทักษะ — ทดลองรัน Eval ด้านซ้ายได้เลย</p>`;
      return;
    }
    list.innerHTML = agentEvals
      .slice(0, 12)
      .map((run) => {
        const badgeClass = run.status === "approved" ? "available" : run.status === "archived" ? "planned" : "";
        return `
          <article class="eval-run-card">
            <div class="eval-run-head">
              <div>
                <strong>${escapeHTML(run.skillName)}</strong>
                <small>Score ${escapeHTML(run.score)}/100 · ${run.passed ? "PASS" : "NEEDS WORK"}</small>
              </div>
              <span class="registry-status ${badgeClass}">${escapeHTML(String(run.status || "evaluated").toUpperCase())}</span>
            </div>
            <p>${escapeHTML(run.rationale || "")}</p>
            <div class="eval-run-actions">
              ${
                run.status === "evaluated"
                  ? `<button type="button" class="button button-small button-primary" data-eval-transition="${escapeHTML(run.id)}" data-eval-next="approved">อนุมัติใช้จริง</button>`
                  : ""
              }
              ${
                run.status !== "archived"
                  ? `<button type="button" class="button button-small button-ghost" data-eval-transition="${escapeHTML(run.id)}" data-eval-next="archived">เก็บถาวร (Archive)</button>`
                  : `<span class="eval-locked-note">LOCKED · ARCHIVED</span>`
              }
            </div>
          </article>`;
      })
      .join("");
  }

  async function refreshGitOAuthStatus() {
    try {
      const resp = await fetch("/api/auth/status", { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!resp.ok) return null;
      const data = await resp.json();
      const ghStatus = $("#gitHubOAuthStatus");
      const glStatus = $("#gitLabOAuthStatus");
      if (ghStatus) {
        ghStatus.textContent = data.github?.connected
          ? `CONNECTED · @${data.github.login}`
          : data.github?.configured
            ? "READY TO CONNECT"
            : "SECRETS NOT SET";
      }
      if (glStatus) {
        glStatus.textContent = data.gitlab?.connected
          ? `CONNECTED · @${data.gitlab.login}`
          : data.gitlab?.configured
            ? "READY TO CONNECT"
            : "SECRETS NOT SET";
      }
      const ghDisconnect = $("#gitHubDisconnectBtn");
      const glDisconnect = $("#gitLabDisconnectBtn");
      if (ghDisconnect) ghDisconnect.hidden = !data.github?.connected;
      if (glDisconnect) glDisconnect.hidden = !data.gitlab?.connected;
      const loadReposBtn = $("#gitLoadReposBtn");
      if (loadReposBtn) loadReposBtn.disabled = !(data.github?.connected || data.gitlab?.connected);
      return data;
    } catch {
      return null;
    }
  }

  async function startOAuthPopup(provider) {
    const selectedProvider = provider === "gitlab" ? "gitlab" : "github";
    const popup = window.open("about:blank", `motorboy_oauth_${selectedProvider}`, "width=620,height=720");
    if (!popup) {
      activeOAuthPopup = null;
      toast("เบราว์เซอร์บล็อก popup — กรุณาอนุญาต popup แล้วลองใหม่", true);
      return;
    }
    activeOAuthPopup = popup;
    try {
      const endpoint = selectedProvider === "gitlab" ? "/api/auth/gitlab/url" : "/api/auth/github/url";
      const resp = await fetch(endpoint, { headers: { Accept: "application/json" }, cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.url) {
        popup.close();
        activeOAuthPopup = null;
        toast(data.message || `ยังไม่ได้ตั้งค่า OAuth สำหรับ ${selectedProvider}`, true);
        return;
      }
      popup.location.replace(data.url);
    } catch (err) {
      popup.close();
      activeOAuthPopup = null;
      toast(`เริ่ม OAuth ไม่สำเร็จ: ${err?.message || err}`, true);
    }
  }

  function initAgentEvolutionAndGit() {
    const evalForm = $("#agentEvalForm");
    if (!evalForm) return;

    evalForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const skillName = $("#evalSkillName").value.trim();
      const promptSample = $("#evalPromptSample").value.trim();
      const responseSample = $("#evalResponseSample").value.trim();
      const btn = $("#agentEvalSubmit");
      const status = $("#agentEvalStatus");
      if (!skillName || !promptSample || !responseSample) return;

      btn.disabled = true;
      if (status) status.textContent = "Gemini กำลังให้คะแนนและวิเคราะห์คำตอบตาม Rubric…";
      try {
        const resp = await fetch("/api/gemini/eval", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ skillName, promptSample, responseSample })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${resp.status}`);

        const run = {
          id: `eval_${Date.now().toString(36)}`,
          ...data.evaluation,
          updatedAt: Date.now()
        };
        agentEvals.unshift(run);
        agentEvals = agentEvals.slice(0, 30);
        saveJson(AGENT_EVALS_KEY, agentEvals);
        renderAgentEvals();
        if (status) status.textContent = `ประเมินเสร็จแล้ว: ${run.score}/100 (${run.passed ? "PASS" : "NEEDS WORK"})`;

        if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
          window.MotorBoyCloud.createAgentEvalRecord(run).catch(() => {});
        }
        scheduleOwnerPinPush();
      } catch (err) {
        if (status) status.textContent = `ประเมินไม่สำเร็จ: ${err?.message || err}`;
      } finally {
        btn.disabled = false;
      }
    });

    $("#agentEvalList")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-eval-transition]");
      if (!btn) return;
      const id = btn.dataset.evalTransition;
      const nextStatus = btn.dataset.evalNext;
      const target = agentEvals.find((r) => r.id === id);
      if (!target || target.status === "archived") return;
      target.status = nextStatus;
      target.updatedAt = Date.now();
      saveJson(AGENT_EVALS_KEY, agentEvals);
      renderAgentEvals();
      toast(nextStatus === "approved" ? `อนุมัติทักษะ ${target.skillName} แล้ว` : `เก็บถาวร ${target.skillName} แล้ว`);
      if (window.MotorBoyCloud?.getState()?.user?.isOwner) {
        window.MotorBoyCloud.updateAgentEvalStatus(id, nextStatus).catch(() => {});
      }
      scheduleOwnerPinPush();
    });

    // GitHub / GitLab OAuth Controls
    $("#gitHubConnectBtn")?.addEventListener("click", () => startOAuthPopup("github"));
    $("#gitLabConnectBtn")?.addEventListener("click", () => startOAuthPopup("gitlab"));

    async function disconnectProvider(provider) {
      try {
        const resp = await fetch("/api/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        toast(`ยกเลิกการเชื่อมต่อ ${provider} แล้ว`);
        await refreshGitOAuthStatus();
      } catch (err) {
        toast(`ยกเลิกการเชื่อมต่อ ${provider} ไม่สำเร็จ: ${err?.message || err}`, true);
      }
    }

    $("#gitHubDisconnectBtn")?.addEventListener("click", () => disconnectProvider("github"));
    $("#gitLabDisconnectBtn")?.addEventListener("click", () => disconnectProvider("gitlab"));

    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin || !activeOAuthPopup || event.source !== activeOAuthPopup) return;
      if (!["github", "gitlab"].includes(event.data?.provider)) return;
      if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
        activeOAuthPopup = null;
        toast(`เชื่อมต่อ ${event.data.provider} สำเร็จ!`);
        refreshGitOAuthStatus();
      } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
        activeOAuthPopup = null;
        toast(`เชื่อมต่อ ${event.data.provider} ไม่สำเร็จ: ${event.data.message || ""}`, true);
      }
    });

    $("#gitLoadReposBtn")?.addEventListener("click", async () => {
      const provider = $("#gitProviderSelect")?.value || "github";
      const out = $("#gitRepoListOutput");
      if (out) out.textContent = `กำลังดึงรายการ repository จาก ${provider}…`;
      try {
        const resp = await fetch(`/api/git/repos?provider=${encodeURIComponent(provider)}`, { cache: "no-store" });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          if (resp.status === 401) await refreshGitOAuthStatus();
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        if (out) {
          out.innerHTML = (data.repos || [])
            .map(
              (r) => `
              <div class="git-repo-row">
                <span><strong>${escapeHTML(r.fullName)}</strong><small>${escapeHTML(r.defaultBranch)} · ${escapeHTML(r.language)}</small></span>
                <button type="button" class="button button-small button-ghost" data-git-inspect-repo="${escapeHTML(r.fullName)}" data-git-provider="${escapeHTML(provider)}">Inspect</button>
              </div>`
            )
            .join("") || "<p>ไม่พบ repository</p>";
        }
      } catch (err) {
        if (out) out.textContent = `ดึงรายการไม่สำเร็จ: ${err?.message || err}`;
      }
    });

    $("#gitRepoListOutput")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-git-inspect-repo]");
      if (!btn) return;
      const repo = btn.dataset.gitInspectRepo;
      const provider = btn.dataset.gitProvider || "github";
      const detail = $("#gitInspectOutput");
      if (detail) detail.textContent = `กำลังอ่าน branches, commits และ PR/MR ของ ${repo}…`;
      try {
        const resp = await fetch(`/api/git/inspect?provider=${encodeURIComponent(provider)}&repo=${encodeURIComponent(repo)}`, {
          cache: "no-store"
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          if (resp.status === 401) await refreshGitOAuthStatus();
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        if (detail) detail.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        if (detail) detail.textContent = `Inspect ไม่สำเร็จ: ${err?.message || err}`;
      }
    });

    renderAgentEvals();
    refreshGitOAuthStatus();
  }

  // Expose helper for Tool Registry Git dialogs
  window.MotorBoyGitOAuth = {
    refreshStatus: refreshGitOAuthStatus,
    connect: startOAuthPopup
  };

  initCloudSyncUI();
  initBackupAndQuotaUI();
  initDynamicModuleDetail();
  initCommerceModule();
  initCryptoLab();
  initNewsModule();
  initCreativeStudio();
  initHuggingFaceConnector();
  initLiveConversation();
  initAgentEvolutionAndGit();
})();
