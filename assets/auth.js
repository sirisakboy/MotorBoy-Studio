(() => {
  "use strict";

  const state = {
    config: null,
    client: null,
    sdkPromise: null,
    authInitialization: null,
    session: null,
    profile: null,
    authorizationStatus: "guest"
  };

  const $ = (id) => document.getElementById(id);
  const authDialog = $("authDialog");
  const authStatus = $("authStatus");

  function setAuthMessage(message, kind = "info") {
    if (!authStatus) return;
    authStatus.textContent = message;
    authStatus.dataset.state = kind;
  }

  function setInviteMessage(message, kind = "info") {
    const status = $("authInviteStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.state = kind;
  }

  function openAuthDialog() {
    if (!authDialog) return;
    if (typeof authDialog.showModal === "function") {
      if (!authDialog.open) authDialog.showModal();
    } else {
      authDialog.hidden = false;
    }
  }


  function rolePresentation() {
    const role = state.profile?.role;
    if (role === "owner") {
      return { label: "OWNER", detail: "Owner · verified by server", state: "owner", title: "Owner access verified by the MotorBoy Studio server." };
    }
    if (role === "staff") {
      return { label: "STAFF", detail: "Staff · verified by server", state: "staff", title: "Staff access verified by the MotorBoy Studio server." };
    }
    if (!state.session?.access_token) {
      return { label: "GUEST", detail: "Guest · local-first", state: "guest", title: "Guest workspace. Sign in to check an invited account; access roles are assigned by the server." };
    }
    if (state.authorizationStatus === "checking") {
      return { label: "CHECKING", detail: "Signed in · checking server role", state: "checking", title: "The Studio server is verifying this account's role." };
    }
    if (state.authorizationStatus === "expired") {
      return { label: "EXPIRED", detail: "Sign-in expired · request a fresh link", state: "expired", title: "Sign-in expired. Request a fresh secure email link." };
    }
    if (state.authorizationStatus === "unavailable") {
      return { label: "UNVERIFIED", detail: "Server could not verify account", state: "unverified", title: "Role could not be verified. Protected actions remain unavailable." };
    }
    return { label: "NO ACCESS", detail: "Signed in · access not granted", state: "denied", title: "This account has no server-assigned Owner or Staff role." };
  }

  function updateAuthUi() {
    const signedIn = Boolean(state.session?.access_token);
    const owner = state.profile?.role === "owner";
    const staff = state.profile?.role === "staff";
    const access = rolePresentation();
    const signOutArea = $("authSignedIn");
    const signInArea = $("authSignedOut");
    const inviteArea = $("authInviteSection");
    const openButton = $("authOpen");
    const operatorName = $("operatorName");
    const operatorRole = $("operatorRole");
    const secureMark = $("operatorSecureMark");
    const roleStatus = $("motherRoleStatus");
    const roleLabel = $("motherRoleLabel");
    const systemRole = $("systemRole");
    const authUserRole = $("authUserRole");

    if (signInArea) signInArea.hidden = signedIn;
    if (signOutArea) signOutArea.hidden = !signedIn;
    if (inviteArea) inviteArea.hidden = !owner;
    if ($("authUserEmail")) $("authUserEmail").textContent = state.profile?.email || state.session?.user?.email || "Authenticated account";
    if (authUserRole) {
      authUserRole.textContent = access.label;
      authUserRole.dataset.state = access.state;
    }
    if (openButton) {
      openButton.textContent = owner ? "Owner" : staff ? "Staff" : signedIn ? "Account" : "Sign in";
      openButton.setAttribute("aria-label", signedIn ? `Open account settings · ${access.label.toLowerCase()}` : "Sign in to MotorBoy Studio");
    }
    if (roleLabel) roleLabel.textContent = access.label;
    if (roleStatus) {
      roleStatus.dataset.state = access.state;
      roleStatus.title = access.title;
      roleStatus.setAttribute("aria-label", `Current role: ${access.label}. Open account settings.`);
    }
    if (systemRole) {
      systemRole.textContent = access.detail;
      systemRole.dataset.state = access.state;
    }
    if (operatorName) operatorName.textContent = owner ? "Owner account" : staff ? "Staff account" : signedIn ? "Signed-in account" : "Guest workspace";
    if (operatorRole) operatorRole.textContent = access.detail;
    if (secureMark) {
      secureMark.title = access.title;
      secureMark.dataset.state = access.state;
    }
    window.dispatchEvent(new window.CustomEvent("motorboy:auth-state", {
      detail: { role: state.profile?.role || null, authorizationStatus: state.authorizationStatus }
    }));
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch {
      return {};
    }
  }

  async function apiJson(url, { method = "GET", token = "", body = null } = {}) {
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
      method,
      headers,
      cache: "no-store",
      credentials: "same-origin",
      ...(body === null ? {} : { body: JSON.stringify(body) })
    });
    const payload = await readJson(response);
    if (!response.ok || payload.ok === false) {
      const error = new Error(String(payload.message || payload.error || `Request failed (${response.status})`));
      error.code = String(payload.error || "request_failed");
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function loadSupabaseSdk() {
    if (window.MotorBoySupabaseSdk?.createClient) return Promise.resolve(window.MotorBoySupabaseSdk);
    if (state.sdkPromise) return state.sdkPromise;
    state.sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/assets/supabase-client.js";
      script.async = true;
      script.onload = () => {
        if (window.MotorBoySupabaseSdk?.createClient) resolve(window.MotorBoySupabaseSdk);
        else reject(new Error("Supabase browser client bundle did not initialize."));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Supabase browser client bundle could not be loaded."));
      };
      document.head.append(script);
    }).finally(() => {
      state.sdkPromise = null;
    });
    return state.sdkPromise;
  }

  async function currentAccessToken() {
    if (!state.client) throw new Error("Supabase authentication is not configured.");
    const { data, error } = await state.client.auth.getSession();
    if (error) throw new Error("Unable to read the signed-in session.");
    const token = data?.session?.access_token;
    if (!token) throw new Error("Sign in to access Studio account controls.");
    return token;
  }

  async function refreshServerProfile(session = state.session) {
    state.session = session || null;
    state.profile = null;
    state.authorizationStatus = session?.access_token ? "checking" : "guest";
    updateAuthUi();
    if (!session?.access_token) {
      setAuthMessage(state.config?.configured
        ? "Invite-only sign-in is ready. Ask an Owner to invite your email before signing in."
        : "Authentication is not configured on this deployment.", state.config?.configured ? "info" : "error");
      return null;
    }
    try {
      const payload = await apiJson("/api/auth?action=session", { token: session.access_token });
      state.profile = payload.user || null;
      if (state.profile?.role === "owner" || state.profile?.role === "staff") {
        state.authorizationStatus = "verified";
        setAuthMessage(`Signed in as ${state.profile.role}.`, "success");
        if (window.location.pathname === "/auth/supabase/callback") {
          window.history.replaceState({}, document.title, `${window.location.origin}/`);
        }
      } else {
        state.authorizationStatus = "denied";
        setAuthMessage("This account is signed in but has not been granted Studio access. Ask an Owner for an invitation.", "error");
      }
    } catch (error) {
      state.profile = null;
      if (error.status === 403 || error.code === "invite_required") {
        state.authorizationStatus = "denied";
        setAuthMessage("This email has no Owner or Staff invitation. Ask the Owner to invite it.", "error");
      } else if (error.status === 401) {
        state.authorizationStatus = "expired";
        setAuthMessage("Your sign-in has expired. Request a fresh email link.", "error");
      } else {
        state.authorizationStatus = "unavailable";
        setAuthMessage("Could not verify the account with the Studio server. Try again when online.", "error");
      }
    }
    updateAuthUi();
    return state.profile;
  }

  async function initializeAuthOnce() {
    if (window.location.pathname === "/auth/supabase/callback") openAuthDialog();
    if (state.client) return state.profile;
    const sendButton = $("authSendLink");
    if (sendButton) sendButton.disabled = true;
    try {
      state.config = await apiJson("/api/auth?action=config");
    } catch {
      state.config = { configured: false };
      setAuthMessage("Authentication service is unavailable. Local tools remain available.", "error");
    }

    if (!state.config?.configured) {
      setAuthMessage("Supabase Email Auth needs server configuration. Sign-in is unavailable until it is set up.", "error");
      return;
    }

    let sdk;
    try {
      sdk = await loadSupabaseSdk();
    } catch (error) {
      console.warn("Supabase browser client bundle could not be loaded", error?.message || error);
      setAuthMessage("Supabase browser client bundle could not be loaded. Reconnect and try again.", "error");
      return;
    }

    try {
      state.client = sdk.createClient(state.config.supabaseUrl, state.config.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: "pkce",
          storageKey: "motorboy.studio.supabase.auth.v1"
        }
      });
      if (sendButton) sendButton.disabled = false;
      const { data } = state.client.auth.onAuthStateChange((_event, session) => {
        state.session = session || null;
        state.profile = null;
        state.authorizationStatus = session?.access_token ? "checking" : "guest";
        updateAuthUi();
        window.setTimeout(() => void refreshServerProfile(session || null), 0);
      });
      window.addEventListener("pagehide", () => data?.subscription?.unsubscribe?.(), { once: true });
      const { data: sessionData, error } = await state.client.auth.getSession();
      if (error) throw error;
      state.session = sessionData?.session || null;
      if (state.session?.access_token) await refreshServerProfile(state.session);
      else {
        updateAuthUi();
        if (window.location.pathname === "/auth/supabase/callback") {
          const callbackError = new URLSearchParams(window.location.search).get("error_description") || new URLSearchParams(window.location.search).get("error");
          if (callbackError) setAuthMessage("The email link could not be completed. Request a new link and open it on this device.", "error");
          else setAuthMessage("Open the sign-in link in the same browser where you requested it.", "info");
        } else {
          setAuthMessage("Invite-only sign-in is ready. Ask an Owner to invite your email before signing in.", "info");
        }
      }
    } catch (error) {
      console.warn("Supabase session initialization failed", error);
      state.authorizationStatus = state.session?.access_token ? "unavailable" : "guest";
      updateAuthUi();
      setAuthMessage("Could not initialize the sign-in session. Check the configured Supabase URL and redirect allowlist.", "error");
    }
  }

  async function initializeAuth() {
    if (state.client) return state.profile;
    if (state.authInitialization) return state.authInitialization;
    state.authInitialization = initializeAuthOnce();
    try {
      return await state.authInitialization;
    } finally {
      state.authInitialization = null;
    }
  }

  async function sendSignInLink(event) {
    event.preventDefault();
    if (!state.client || !state.config?.configured) return;
    const email = String($("authEmail")?.value || "").trim().toLowerCase();
    if (!email) return;
    const button = $("authSendLink");
    button.disabled = true;
    setAuthMessage("Sending a one-time sign-in email…", "info");
    try {
      const { error } = await state.client.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: state.config.callbackUrl
        }
      });
      if (error) throw error;
      setAuthMessage("If this email was invited, a one-time link has been sent. Open it in the same browser where you requested it.", "success");
    } catch (error) {
      console.warn("Supabase email link request failed", error?.message || error);
      // Keep responses non-enumerating: never disclose whether an address exists.
      setAuthMessage("The sign-in request could not be completed. If the account is invited, check the address and try again shortly.", "error");
    } finally {
      button.disabled = false;
    }
  }

  async function signOut() {
    if (!state.client) return;
    const { error } = await state.client.auth.signOut();
    if (error) {
      setAuthMessage("Sign-out did not complete. Please retry.", "error");
      return;
    }
    state.session = null;
    state.profile = null;
    state.authorizationStatus = "guest";
    updateAuthUi();
    setAuthMessage("Signed out. Local tools remain available.", "success");
  }

  async function inviteStaff(event) {
    event.preventDefault();
    if (state.profile?.role !== "owner") {
      setInviteMessage("Only an Owner can invite staff.", "error");
      return;
    }
    const email = String($("authInviteEmail")?.value || "").trim().toLowerCase();
    const button = $("authInviteButton");
    button.disabled = true;
    setInviteMessage("Creating a Staff invitation…", "info");
    try {
      const token = await currentAccessToken();
      const result = await apiJson("/api/auth?action=invite", { method: "POST", token, body: { email } });
      $("authInviteEmail").value = "";
      setInviteMessage(`Staff invitation sent to ${result.user?.email || email}. The user must confirm from the email link.`, "success");
    } catch (error) {
      const message = error.code === "account_exists_or_invite_rejected"
        ? "That address is already registered or Supabase rejected the invitation. Review it in Supabase Auth before retrying."
        : error.code === "invite_not_configured"
          ? "Staff invitations need the server-side Supabase service-role key."
          : error.code === "owner_role_required"
            ? "Only the server-authorized Owner can invite staff."
            : "Invitation failed. Check the Supabase Auth and email delivery configuration.";
      setInviteMessage(message, "error");
    } finally {
      button.disabled = false;
    }
  }

  function hasStoredAuthSession() {
    try {
      return Boolean(window.localStorage.getItem("motorboy.studio.supabase.auth.v1"));
    } catch {
      return false;
    }
  }

  function attachListeners() {
    const openAccountSettings = () => {
      openAuthDialog();
      void initializeAuth();
    };
    $("authOpen")?.addEventListener("click", openAccountSettings);
    $("motherRoleStatus")?.addEventListener("click", openAccountSettings);
    $("authClose")?.addEventListener("click", () => authDialog?.close?.());
    $("authSignInForm")?.addEventListener("submit", sendSignInLink);
    $("authSignOut")?.addEventListener("click", () => void signOut());
    $("authInviteForm")?.addEventListener("submit", inviteStaff);
  }

  window.MotorBoyAuth = Object.freeze({
    getSession: () => state.session,
    getProfile: () => state.profile,
    getAccessToken: currentAccessToken,
    refresh: () => refreshServerProfile(state.session),
    openDialog: openAuthDialog
  });

  attachListeners();
  updateAuthUi();
  if (window.location.pathname === "/auth/supabase/callback" || hasStoredAuthSession()) void initializeAuth();
})();
