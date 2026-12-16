(() => {
  "use strict";

  // Portable RCMB presentation hooks. This deliberately does not include chat,
  // API/fetch calls, storage, or any MotorBoy Studio DOM assumptions; the browser
  // loads only the pose image selected through the host-provided asset paths.
  const VERSION = "1.0.0";
  const STATE_NAMES = Object.freeze([
    "idle", "thinking", "explaining", "processing", "waiting",
    "success", "warning", "error", "offline", "cancelled"
  ]);
  const STATE_SET = new Set(STATE_NAMES);
  const SAFE_ASSET_PROTOCOLS = new Set(["http:", "https:", "file:"]);
  const DEFAULT_POSE_PATHS = Object.freeze({
    idle: "rcmb-poses/01_idle.webp",
    welcome: "rcmb-poses/02_welcome.webp",
    explain: "rcmb-poses/03_explain.webp",
    think: "rcmb-poses/04_think.webp",
    work: "rcmb-poses/05_working.webp",
    scan: "rcmb-poses/06_scanning.webp",
    connect: "rcmb-poses/07_connecting.webp",
    wait: "rcmb-poses/08_waiting.webp",
    happy: "rcmb-poses/09_success.webp",
    alert: "rcmb-poses/10_alert.webp",
    serious: "rcmb-poses/11_error.webp",
    tired_happy: "rcmb-poses/12_tired_happy.webp",
    offline: "ai-poses/pose-offline.webp"
  });
  const DEFAULT_INTERACTION_STATES = Object.freeze({
    idle: Object.freeze({ pose: "idle" }),
    thinking: Object.freeze({ pose: "think" }),
    explaining: Object.freeze({ pose: "explain" }),
    processing: Object.freeze({ pose: "work" }),
    waiting: Object.freeze({ pose: "wait" }),
    success: Object.freeze({ pose: "happy" }),
    warning: Object.freeze({ pose: "alert" }),
    error: Object.freeze({ pose: "serious" }),
    offline: Object.freeze({ pose: "offline" }),
    cancelled: Object.freeze({ pose: "idle" })
  });

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function report(options, message) {
    if (typeof options.onDiagnostic === "function") {
      try { options.onDiagnostic(message); } catch { /* diagnostics must not interrupt the host app */ }
      return;
    }
    if (window.console?.warn) window.console.warn(`[RCMB] ${message}`);
  }

  function copyPosePaths(value) {
    const paths = Object.assign(Object.create(null), DEFAULT_POSE_PATHS);
    if (value === undefined) return Object.freeze(paths);
    if (!isRecord(value)) throw new TypeError("RCMB posePaths must be an object");
    for (const [name, path] of Object.entries(value)) {
      if (name.length <= 48 && typeof path === "string" && path.trim()) paths[name] = path.trim();
    }
    return Object.freeze(paths);
  }

  function normalizeInteractionStates(value, posePaths, options) {
    if (!isRecord(value)) throw new TypeError("RCMB interactionStates must be an object");
    const states = {};
    for (const [name, definition] of Object.entries(value)) {
      if (!STATE_SET.has(name)) {
        report(options, `unknown interaction state '${name}' ignored`);
        continue;
      }
      const pose = typeof definition?.pose === "string" ? definition.pose.trim() : "";
      if (!pose || !Object.hasOwn(posePaths, pose)) {
        report(options, `state '${name}' has an unavailable pose; state ignored`);
        continue;
      }
      states[name] = Object.freeze({ pose });
    }
    if (!Object.hasOwn(states, "idle")) throw new TypeError("RCMB interactionStates must define an idle pose");
    return Object.freeze(states);
  }

  function createController(options = {}) {
    if (!isRecord(options)) throw new TypeError("RCMB controller options must be an object");
    const element = options.element;
    if (!element || typeof element.setAttribute !== "function" || !element.dataset) {
      throw new TypeError("RCMB controller requires an image-like element with dataset support");
    }
    if (typeof document === "undefined" || !document.baseURI) {
      throw new Error("RCMB controller requires a browser document");
    }

    const rawBase = typeof options.assetBaseUrl === "string" && options.assetBaseUrl.trim()
      ? options.assetBaseUrl.trim()
      : "./assets/mascot/";
    const assetRoot = new URL(rawBase.endsWith("/") ? rawBase : `${rawBase}/`, document.baseURI);
    const posePaths = copyPosePaths(options.posePaths);
    let interactionStates = normalizeInteractionStates(
      options.interactionStates || DEFAULT_INTERACTION_STATES,
      posePaths,
      options
    );
    let currentState = null;

    function sourceFor(pose) {
      const path = posePaths[pose];
      if (typeof path !== "string" || !path) return "";
      try {
        const source = new URL(path, assetRoot);
        if (!SAFE_ASSET_PROTOCOLS.has(source.protocol)) return "";
        return source.href;
      } catch {
        return "";
      }
    }

    function apply(name) {
      const definition = interactionStates[name];
      const source = definition ? sourceFor(definition.pose) : "";
      if (!source) {
        report(options, `could not resolve the '${name}' pose; keeping the current presentation`);
        return false;
      }
      element.setAttribute("src", source);
      element.dataset.rcmbState = name;
      currentState = name;
      return true;
    }

    function setInteractionStates(nextStates) {
      let normalized;
      try {
        normalized = normalizeInteractionStates(nextStates, posePaths, options);
      } catch (error) {
        report(options, error?.message || "invalid interaction states");
        return false;
      }
      interactionStates = normalized;
      if (currentState && !Object.hasOwn(interactionStates, currentState)) apply("idle");
      else if (currentState) apply(currentState);
      return true;
    }

    function setState(name, evidence = {}) {
      if (typeof name !== "string" || !STATE_SET.has(name) || !Object.hasOwn(interactionStates, name)) {
        const label = typeof name === "string" ? name.slice(0, 64) : typeof name;
        report(options, `unknown or disabled interaction state '${label}'; falling back to idle`);
        apply("idle");
        return false;
      }
      if (name === "success" && evidence?.verified !== true) {
        report(options, "success requires a verified host-operation result");
        return false;
      }
      if (name === "processing" && (typeof evidence?.operationId !== "string" || !evidence.operationId.trim())) {
        report(options, "processing requires an active host-operation id");
        return false;
      }
      return apply(name);
    }

    apply("idle");
    return Object.freeze({
      version: VERSION,
      configure: setInteractionStates,
      setState,
      getState: () => currentState
    });
  }

  window.RCMBBrand = Object.freeze({
    version: VERSION,
    stateNames: STATE_NAMES,
    defaultPosePaths: DEFAULT_POSE_PATHS,
    defaultInteractionStates: DEFAULT_INTERACTION_STATES,
    createController
  });
})();
