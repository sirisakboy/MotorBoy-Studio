"use strict";

(() => {
  const result = document.getElementById("oauth-popup-result");
  if (!result) return;

  const provider = result.dataset.provider;
  if (provider !== "github" && provider !== "gitlab") return;

  let targetOrigin;
  try {
    const target = new URL(result.dataset.targetOrigin || "");
    if (!["https:", "http:"].includes(target.protocol) || target.origin !== result.dataset.targetOrigin) return;
    targetOrigin = target.origin;
  } catch {
    return;
  }

  const payload = {
    type: result.dataset.ok === "true" ? "OAUTH_AUTH_SUCCESS" : "OAUTH_AUTH_ERROR",
    provider,
    message: String(result.dataset.message || "").slice(0, 240)
  };

  if (window.opener && !window.opener.closed && typeof window.opener.postMessage === "function") {
    window.opener.postMessage(payload, targetOrigin);
  }
  window.close();
})();
