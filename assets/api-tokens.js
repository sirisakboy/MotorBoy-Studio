(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const section = $("apiTokensSection");
  const form = $("apiTokenForm");
  if (!section || !form) return;

  const state = {
    scopes: [],
    tokens: [],
    editingTokenId: "",
    selectedScopes: [],
    busy: false,
    lastRole: ""
  };

  function hasStudioAccess() {
    const role = window.MotorBoyAuth?.getProfile?.()?.role;
    return role === "owner" || role === "staff";
  }

  function setStatus(message, kind = "info") {
    const status = $("apiTokenStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.state = kind;
  }

  function explainError(error) {
    const code = String(error?.code || "");
    const messages = {
      authentication_required: "Sign in with your invited Owner or Staff account to manage API tokens.",
      studio_access_required: "Only a server-verified Owner or invited Staff account can manage API tokens.",
      api_token_store_not_configured: "Token storage is not configured. Apply the Studio API-token migration and set the server-side Supabase service-role key.",
      api_token_store_unavailable: "Token storage is unavailable. No change was confirmed; check the server and Supabase status.",
      scopes_invalid: "Select at least one supported API operation.",
      scope_not_supported: "One or more selected API operations are not supported.",
      at_least_one_scope_required: "Select at least one API operation.",
      rate_limit_invalid: "Rate limit must be from 1 to 600 requests per minute.",
      expiry_invalid: "Choose an expiration period from 30 to 365 days.",
      active_token_not_found: "That token is no longer active. Refresh the token list.",
      request_fields_invalid: "The request contained unsupported fields. Refresh the page and try again."
    };
    return messages[code] || error?.message || "The token request failed. Try again.";
  }

  async function adminRequest(action, { method = "GET", body } = {}) {
    const auth = window.MotorBoyAuth;
    if (!auth || typeof auth.getAccessToken !== "function") throw new Error("Authentication is not ready.");
    const accessToken = await auth.getAccessToken();
    if (!accessToken) {
      const error = new Error("Sign in with your invited Owner or Staff account to manage API tokens.");
      error.code = "authentication_required";
      throw error;
    }
    const headers = { Accept: "application/json", Authorization: `Bearer ${accessToken}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`/api/api-tokens?action=${encodeURIComponent(action)}`, {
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
    const panel = $("apiTokenSecretPanel");
    const input = $("apiTokenSecret");
    const reveal = $("apiTokenSecretReveal");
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
    const submit = $("apiTokenSubmit");
    const refresh = $("apiTokenRefresh");
    const fieldset = $("apiTokenScopeFieldset");
    if (submit) submit.disabled = state.busy;
    if (refresh) refresh.disabled = state.busy;
    if (fieldset) fieldset.disabled = state.busy || !state.scopes.length;
  }

  function renderScopeOptions(selected = state.selectedScopes) {
    const host = $("apiTokenScopes");
    const fieldset = $("apiTokenScopeFieldset");
    if (!host) return;
    host.replaceChildren();
    if (fieldset) fieldset.disabled = !state.scopes.length || state.busy;

    const selectedSet = new Set(Array.isArray(selected) ? selected : []);
    const groups = new Map();
    for (const definition of state.scopes) {
      const group = String(definition.group || "Other");
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(definition);
    }

    for (const [groupName, definitions] of groups) {
      const group = document.createElement("div");
      group.className = "api-token-scope-group";
      const heading = document.createElement("h4");
      heading.textContent = groupName;
      group.append(heading);

      for (const definition of definitions) {
        const label = document.createElement("label");
        label.className = "api-token-scope-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.name = "apiTokenScope";
        checkbox.value = String(definition.id || "");
        checkbox.dataset.scope = String(definition.id || "");
        checkbox.checked = selectedSet.has(checkbox.value);
        const copy = document.createElement("span");
        const title = document.createElement("strong");
        title.textContent = String(definition.label || definition.id || "API operation");
        const description = document.createElement("small");
        description.textContent = String(definition.description || "");
        const endpoint = document.createElement("code");
        endpoint.textContent = `${String(definition.method || "")} ${String(definition.path || "")}`;
        copy.append(title, document.createElement("br"), endpoint);
        label.append(checkbox, copy, description);
        group.append(label);
      }
      host.append(group);
    }
  }

  function tokenScopeNames(token) {
    const labels = new Map(state.scopes.map((scope) => [scope.id, scope.label || scope.id]));
    return (Array.isArray(token.scopes) ? token.scopes : []).map((scope) => labels.get(scope) || scope).join(" · ") || "No scopes";
  }

  function tokenState(token) {
    if (token.revokedAt) return "revoked";
    const expiry = new Date(token.expiresAt || "").getTime();
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return "expired";
    return "active";
  }

  function appendMeta(list, label, value, code = false) {
    const line = document.createElement("span");
    line.append(document.createTextNode(`${label}: `));
    if (code) {
      const element = document.createElement("code");
      element.textContent = String(value || "—");
      line.append(element);
    } else {
      line.append(document.createTextNode(String(value || "—")));
    }
    list.append(line);
  }

  function renderTokenList() {
    const list = $("apiTokenList");
    if (!list) return;
    list.replaceChildren();
    if (!state.tokens.length) {
      const empty = document.createElement("li");
      empty.className = "api-token-list-empty";
      empty.textContent = "No branded-site API tokens have been issued.";
      list.append(empty);
      return;
    }

    const now = Date.now();
    for (const token of state.tokens) {
      const row = document.createElement("li");
      const top = document.createElement("div");
      top.className = "api-token-row-top";
      const label = document.createElement("strong");
      label.textContent = String(token.label || "Unlabelled integration");
      const status = document.createElement("span");
      const stateName = tokenState(token);
      status.className = "api-token-state";
      status.dataset.state = stateName;
      status.textContent = stateName;
      top.append(label, status);

      const meta = document.createElement("div");
      meta.className = "api-token-meta";
      appendMeta(meta, "Prefix", token.tokenPrefix, true);
      appendMeta(meta, "Scopes", tokenScopeNames(token));
      appendMeta(meta, "Rate", `${Number(token.rateLimitPerMinute) || 0} requests/minute`);
      appendMeta(meta, "Expires", formatDate(token.expiresAt));
      appendMeta(meta, "Last used", token.lastUsedAt ? `${formatDate(token.lastUsedAt)}${token.lastUsedIp ? ` · ${token.lastUsedIp}` : ""}` : "Never");
      appendMeta(meta, "Created", `${formatDate(token.createdAt)}${token.createdByEmail ? ` · ${token.createdByEmail}` : ""}`);

      const actions = document.createElement("div");
      actions.className = "api-token-row-actions";
      if (!token.revokedAt) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "button button-small button-ghost";
        edit.dataset.tokenAction = "edit";
        edit.dataset.tokenId = String(token.id || "");
        edit.textContent = "Edit scopes / expiry";
        actions.append(edit);

        const revoke = document.createElement("button");
        revoke.type = "button";
        revoke.className = "button button-small button-ghost danger-button";
        revoke.dataset.tokenAction = "revoke";
        revoke.dataset.tokenId = String(token.id || "");
        revoke.textContent = "Revoke";
        actions.append(revoke);
      } else if (token.revokedAt) {
        appendMeta(meta, "Revoked", `${formatDate(token.revokedAt)}${token.revokedByEmail ? ` · ${token.revokedByEmail}` : ""}`);
      } else if (now > new Date(token.expiresAt || "").getTime()) {
        appendMeta(meta, "Note", "Expired token may be extended by editing it.");
      }
      row.append(top, meta);
      if (actions.childElementCount) row.append(actions);
      list.append(row);
    }
  }

  async function refreshList({ force = false } = {}) {
    if (!hasStudioAccess() || (state.busy && !force)) return;
    setBusy(true);
    setStatus("Loading server-managed API tokens…", "info");
    try {
      const payload = await adminRequest("list");
      if (!hasStudioAccess()) return;
      state.scopes = Array.isArray(payload.scopes) ? payload.scopes : [];
      state.tokens = Array.isArray(payload.tokens) ? payload.tokens : [];
      renderScopeOptions(state.selectedScopes);
      renderTokenList();
      setStatus("Tokens are managed by the Studio server. Secrets are never included in this list.", "success");
    } catch (error) {
      setStatus(explainError(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function resetForm({ keepSecret = false } = {}) {
    state.editingTokenId = "";
    state.selectedScopes = [];
    form.reset();
    if ($("apiTokenRateLimit")) $("apiTokenRateLimit").value = "60";
    if ($("apiTokenExpiry")) $("apiTokenExpiry").value = "90";
    const submit = $("apiTokenSubmit");
    if (submit) submit.textContent = "Issue token";
    const cancel = $("apiTokenCancelEdit");
    if (cancel) cancel.hidden = true;
    renderScopeOptions([]);
    if (!keepSecret) clearSecret();
  }

  function showOneTimeSecret(secret) {
    clearSecret();
    const panel = $("apiTokenSecretPanel");
    const input = $("apiTokenSecret");
    if (!panel || !input) return;
    input.value = String(secret || "");
    input.type = "password";
    panel.hidden = !input.value;
  }

  async function submitForm(event) {
    event.preventDefault();
    if (!hasStudioAccess() || state.busy) return;
    const selectedScopes = Array.from(form.querySelectorAll("input[data-scope]:checked"), (input) => input.value);
    const body = {
      label: String($("apiTokenLabel")?.value || "").trim(),
      scopes: selectedScopes,
      rateLimitPerMinute: Number($("apiTokenRateLimit")?.value),
      expiresInDays: Number($("apiTokenExpiry")?.value)
    };
    const action = state.editingTokenId ? "update" : "create";
    if (state.editingTokenId) body.id = state.editingTokenId;
    setBusy(true);
    setStatus(action === "create" ? "Issuing a scoped API token…" : "Updating token permissions…", "info");
    try {
      const payload = await adminRequest(action, { method: "POST", body });
      if (!hasStudioAccess()) {
        clearSecret();
        return;
      }
      if (action === "create") {
        const secret = String(payload.secret || "");
        resetForm({ keepSecret: true });
        showOneTimeSecret(secret);
        setStatus("Token issued. Copy the secret now; the server will not show it again.", "success");
      } else {
        resetForm();
        setStatus("Token settings updated. The raw secret remains hidden.", "success");
      }
      await refreshList({ force: true });
    } catch (error) {
      setStatus(explainError(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function editToken(id) {
    const token = state.tokens.find((item) => String(item.id) === String(id));
    if (!token || token.revokedAt) return;
    state.editingTokenId = String(token.id);
    state.selectedScopes = Array.isArray(token.scopes) ? [...token.scopes] : [];
    if ($("apiTokenLabel")) $("apiTokenLabel").value = String(token.label || "");
    if ($("apiTokenRateLimit")) $("apiTokenRateLimit").value = String(Number(token.rateLimitPerMinute) || 60);
    if ($("apiTokenExpiry")) $("apiTokenExpiry").value = "90";
    const submit = $("apiTokenSubmit");
    if (submit) submit.textContent = "Save token settings";
    const cancel = $("apiTokenCancelEdit");
    if (cancel) cancel.hidden = false;
    renderScopeOptions(state.selectedScopes);
    setStatus("Updating expiry resets it from today. Revocation is immediate and cannot be undone.", "info");
    $("apiTokenLabel")?.focus();
  }

  async function revokeToken(id) {
    const token = state.tokens.find((item) => String(item.id) === String(id));
    if (!token || token.revokedAt || state.busy) return;
    if (!window.confirm(`Revoke the token for “${String(token.label || "this integration")}”? This takes effect on the next request and cannot be undone.`)) return;
    setBusy(true);
    setStatus("Revoking token…", "info");
    try {
      await adminRequest("revoke", { method: "POST", body: { id: String(token.id) } });
      if (state.editingTokenId === String(token.id)) resetForm();
      setStatus("Token revoked. It can no longer call the scoped API.", "success");
      await refreshList({ force: true });
    } catch (error) {
      setStatus(explainError(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function onListClick(event) {
    const button = event.target.closest("button[data-token-action]");
    if (!button) return;
    if (button.dataset.tokenAction === "edit") editToken(button.dataset.tokenId || "");
    if (button.dataset.tokenAction === "revoke") void revokeToken(button.dataset.tokenId || "");
  }

  function onAuthState(event) {
    const role = event?.detail?.role || "";
    const allowed = role === "owner" || role === "staff";
    section.hidden = !allowed;
    if (allowed) {
      if (state.lastRole !== role) void refreshList();
    } else {
      state.tokens = [];
      state.scopes = [];
      state.selectedScopes = [];
      state.editingTokenId = "";
      $("apiTokenList")?.replaceChildren();
      renderScopeOptions([]);
      clearSecret();
      if (form) form.reset();
    }
    state.lastRole = role;
  }

  form.addEventListener("submit", (event) => void submitForm(event));
  $("apiTokenRefresh")?.addEventListener("click", () => void refreshList());
  $("apiTokenCancelEdit")?.addEventListener("click", () => {
    resetForm();
    setStatus("Token edit cancelled.", "info");
  });
  $("apiTokenList")?.addEventListener("click", onListClick);
  $("apiTokenSecretReveal")?.addEventListener("click", (event) => {
    const input = $("apiTokenSecret");
    const button = event.currentTarget;
    if (!input || !button) return;
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    button.textContent = reveal ? "Hide" : "Show";
    button.setAttribute("aria-pressed", String(reveal));
  });
  $("apiTokenSecretCopy")?.addEventListener("click", async () => {
    const input = $("apiTokenSecret");
    if (!input?.value) return;
    try {
      await navigator.clipboard.writeText(input.value);
      setStatus("Secret copied. Paste it into the site's backend secret manager, then close this dialog.", "success");
    } catch {
      input.type = "text";
      input.focus();
      input.select();
      const copied = document.execCommand?.("copy");
      setStatus(copied ? "Secret copied. Store it in the site's backend secret manager." : "Copy was blocked. Select the secret manually and store it server-side.", copied ? "success" : "error");
    }
  });
  $("authDialog")?.addEventListener("close", clearSecret);
  window.addEventListener("motorboy:auth-state", onAuthState);
  onAuthState({ detail: { role: window.MotorBoyAuth?.getProfile?.()?.role || "" } });
})();
