(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const section = $("productLicenseSection");
  const form = $("productLicenseForm");
  if (!section || !form) return;

  const state = { licenses: [], busy: false, lastRole: "" };

  function hasStudioAccess() {
    return window.MotorBoyAuth?.getProfile?.()?.role === "owner";
  }

  function setStatus(message, kind = "info") {
    const status = $("productLicenseStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.state = kind;
  }

  function errorMessage(error) {
    const messages = {
      authentication_required: "Sign in with your verified Owner account to manage product keys.",
      studio_access_required: "Only a server-verified Owner account can manage product keys.",
      product_license_store_not_configured: "Product-key storage is not configured. Apply migration 0012 and set the server-side Supabase service-role key.",
      product_license_store_unavailable: "The product-key store is unavailable. No change was confirmed; check Studio and Supabase status.",
      product_id_invalid: "Use a product ID with lowercase letters, numbers, dot, underscore or hyphen.",
      license_label_invalid: "Enter a label of 1–80 characters.",
      request_fields_invalid: "The request contains unsupported fields. Refresh Studio and try again."
    };
    return messages[String(error?.code || "")] || error?.message || "The product-key request failed. Try again.";
  }

  async function adminRequest(action, { method = "GET", body } = {}) {
    const auth = window.MotorBoyAuth;
    if (!auth || typeof auth.getAccessToken !== "function") throw new Error("Authentication is not ready.");
    const accessToken = await auth.getAccessToken();
    if (!accessToken) {
      const error = new Error("Sign in with your verified Owner account to manage product keys.");
      error.code = "authentication_required";
      throw error;
    }
    const headers = { Accept: "application/json", Authorization: `Bearer ${accessToken}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`/api/product-licenses?action=${encodeURIComponent(action)}`, {
      method,
      headers,
      cache: "no-store",
      credentials: "same-origin",
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok || payload.ok === false) {
      const error = new Error(String(payload.message || payload.error || `Request failed (${response.status})`));
      error.status = response.status;
      error.code = String(payload.error || "request_failed");
      throw error;
    }
    return payload;
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function clearSecret() {
    const panel = $("productLicenseSecretPanel");
    const input = $("productLicenseSecret");
    const reveal = $("productLicenseSecretReveal");
    if (input) {
      input.value = "";
      input.type = "password";
    }
    if (reveal) {
      reveal.textContent = "Show";
      reveal.setAttribute("aria-pressed", "false");
    }
    if (panel) panel.hidden = true;
  }

  function setBusy(busy) {
    state.busy = Boolean(busy);
    const submit = $("productLicenseSubmit");
    const refresh = $("productLicenseRefresh");
    if (submit) submit.disabled = state.busy;
    if (refresh) refresh.disabled = state.busy;
  }

  function appendMeta(host, label, value, code = false) {
    const line = document.createElement("span");
    line.append(document.createTextNode(`${label}: `));
    if (code) {
      const element = document.createElement("code");
      element.textContent = String(value || "—");
      line.append(element);
    } else {
      line.append(document.createTextNode(String(value || "—")));
    }
    host.append(line);
  }

  function renderList() {
    const list = $("productLicenseList");
    if (!list) return;
    list.replaceChildren();
    if (!state.licenses.length) {
      const empty = document.createElement("li");
      empty.className = "api-token-list-empty";
      empty.textContent = "No product keys have been generated.";
      list.append(empty);
      return;
    }

    for (const license of state.licenses) {
      const row = document.createElement("li");
      const top = document.createElement("div");
      top.className = "api-token-row-top";
      const label = document.createElement("strong");
      label.textContent = `${String(license.productId || "product")} · ${String(license.label || "Unlabelled key")}`;
      const status = document.createElement("span");
      status.className = "api-token-state";
      status.dataset.state = String(license.status || "unpaired");
      status.textContent = String(license.status || "unpaired");
      top.append(label, status);

      const meta = document.createElement("div");
      meta.className = "api-token-meta";
      appendMeta(meta, "Key prefix", license.keyPrefix, true);
      appendMeta(meta, "Device key ID", license.deviceKeyId || "Not paired", true);
      appendMeta(meta, "Paired", formatDate(license.pairedAt));
      appendMeta(meta, "Last online check", formatDate(license.lastSeenAt));
      appendMeta(meta, "Created", `${formatDate(license.createdAt)}${license.createdByEmail ? ` · ${license.createdByEmail}` : ""}`);
      if (license.revokedAt) appendMeta(meta, "Revoked", `${formatDate(license.revokedAt)}${license.revokedByEmail ? ` · ${license.revokedByEmail}` : ""}`);

      row.append(top, meta);
      if (!license.revokedAt) {
        const actions = document.createElement("div");
        actions.className = "api-token-row-actions";
        const revoke = document.createElement("button");
        revoke.type = "button";
        revoke.className = "button button-small button-ghost danger-button";
        revoke.dataset.licenseAction = "revoke";
        revoke.dataset.licenseId = String(license.id || "");
        revoke.textContent = "Revoke key";
        actions.append(revoke);
        row.append(actions);
      }
      list.append(row);
    }
  }

  async function refreshList({ force = false } = {}) {
    if (!hasStudioAccess() || (state.busy && !force)) return;
    setBusy(true);
    setStatus("Loading Studio-managed product keys…", "info");
    try {
      const payload = await adminRequest("list");
      if (!hasStudioAccess()) return;
      state.licenses = Array.isArray(payload.licenses) ? payload.licenses : [];
      renderList();
      setStatus("Only hashed keys are stored. A paired device cannot be reset; revoke it and issue a new key for a replacement device.", "success");
    } catch (error) {
      setStatus(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function showSecret(secret) {
    clearSecret();
    const panel = $("productLicenseSecretPanel");
    const input = $("productLicenseSecret");
    if (!panel || !input) return;
    input.value = String(secret || "");
    input.type = "password";
    panel.hidden = !input.value;
  }

  async function createLicense(event) {
    event.preventDefault();
    if (!hasStudioAccess() || state.busy) return;
    const body = {
      productId: String($("productLicenseProductId")?.value || "").trim().toLowerCase(),
      label: String($("productLicenseLabel")?.value || "").trim()
    };
    setBusy(true);
    setStatus("Generating a one-device product key…", "info");
    try {
      const payload = await adminRequest("create", { method: "POST", body });
      if (!hasStudioAccess()) {
        clearSecret();
        return;
      }
      showSecret(payload.secret);
      if ($("productLicenseLabel")) $("productLicenseLabel").value = "";
      setStatus("Product key generated. Copy it now; it cannot be retrieved again.", "success");
      await refreshList({ force: true });
    } catch (error) {
      setStatus(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  async function revokeLicense(id) {
    const license = state.licenses.find((item) => String(item.id) === String(id));
    if (!hasStudioAccess() || !license || license.revokedAt || state.busy) return;
    const confirmed = window.confirm(
      `Revoke “${String(license.label || "this product key")}”? New activations and the next online check will fail. An already cached signed receipt remains usable offline. Pairing cannot be reset.`
    );
    if (!confirmed) return;
    setBusy(true);
    setStatus("Revoking product key…", "info");
    try {
      await adminRequest("revoke", { method: "POST", body: { id: String(license.id) } });
      setStatus("Key revoked. Products will learn this at their next online check; existing offline receipts do not expire.", "success");
      await refreshList({ force: true });
    } catch (error) {
      setStatus(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  form.addEventListener("submit", (event) => void createLicense(event));
  $("productLicenseRefresh")?.addEventListener("click", () => void refreshList());
  $("productLicenseList")?.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-license-action='revoke']");
    if (button) void revokeLicense(button.dataset.licenseId || "");
  });
  $("productLicenseSecretReveal")?.addEventListener("click", (event) => {
    const input = $("productLicenseSecret");
    const button = event.currentTarget;
    if (!input || !button) return;
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    button.textContent = reveal ? "Hide" : "Show";
    button.setAttribute("aria-pressed", String(reveal));
  });
  $("productLicenseSecretCopy")?.addEventListener("click", async () => {
    const input = $("productLicenseSecret");
    if (!input?.value) return;
    try {
      await navigator.clipboard.writeText(input.value);
      setStatus("Product key copied. Deliver it privately to the intended product installation.", "success");
    } catch {
      input.type = "text";
      input.focus();
      input.select();
      const copied = document.execCommand?.("copy");
      setStatus(copied ? "Product key copied. Deliver it privately." : "Copy was blocked. Select the key manually and deliver it privately.", copied ? "success" : "error");
    }
  });

  function onAuthState(event) {
    const role = event?.detail?.role || "";
    const allowed = role === "owner";
    section.hidden = !allowed;
    if (allowed) {
      if (state.lastRole !== role) void refreshList();
    } else {
      state.licenses = [];
      $("productLicenseList")?.replaceChildren();
      clearSecret();
      form.reset();
      if ($("productLicenseProductId")) $("productLicenseProductId").value = "motorboy";
    }
    state.lastRole = role;
  }

  $("authDialog")?.addEventListener("close", clearSecret);
  window.addEventListener("motorboy:auth-state", onAuthState);
  onAuthState({ detail: { role: window.MotorBoyAuth?.getProfile?.()?.role || "" } });
})();
