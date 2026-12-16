/* Shared Pyodide runtime adapter for Developer Lab and Terminal. */
(() => {
  "use strict";

  const MAX_SOURCE_BYTES = 20_000;
  const MAX_RUN_MS = 45_000;
  const MAX_INPUT_FILES = 10;
  const MAX_INPUT_FILE_BYTES = 1_000_000;
  const MAX_FILES_BYTES = 2_000_000;
  const MAX_OUTPUT_FILES = 10;
  const MAX_OUTPUT_FILE_BYTES = 1_000_000;
  const TEXT_EXTENSIONS = new Set(["txt", "csv", "tsv", "json", "md", "py"]);
  const SCRIPT_URL = new URL(
    document.currentScript?.src || "./assets/python-runner.js",
    document.baseURI || window.location.href
  );
  const WORKER_URL = new URL("./python-worker.js", SCRIPT_URL);
  let worker = null;
  let pending = null;
  let requestId = 0;

  function resetWorker() {
    try { worker?.terminate(); } catch { /* optional */ }
    worker = null;
    if (pending) {
      clearTimeout(pending.timeout);
      pending = null;
    }
  }

  function ensureWorker() {
    if (worker) return worker;
    if (typeof window.Worker !== "function") throw new Error("Web Worker is not supported in this browser");
    worker = new window.Worker(WORKER_URL.href, { name: "motorboy-python-sandbox" });
    worker.onmessage = (event) => {
      const message = event.data || {};
      if (!pending || message.id !== pending.id) return;
      if (message.type === "progress") {
        pending.onProgress?.(message);
        return;
      }
      if (message.type !== "result") return;
      const current = pending;
      clearTimeout(current.timeout);
      pending = null;
      current.resolve(message);
    };
    worker.onerror = (event) => {
      const current = pending;
      resetWorker();
      if (current) current.reject(new Error(event?.message || "Python worker failed"));
    };
    return worker;
  }

  function validFileName(name) {
    if (typeof name !== "string" || name.length < 1 || name.length > 120) return false;
    if ([".", ".."].includes(name) || /[\\/\u0000-\u001f\u007f]/.test(name)) return false;
    const extension = name.includes(".") ? name.split(".").at(-1).toLowerCase() : "";
    return TEXT_EXTENSIONS.has(extension);
  }

  async function readSelectedFiles(fileList) {
    const selected = Array.from(fileList || []);
    if (selected.length > MAX_INPUT_FILES) throw new Error(`Select no more than ${MAX_INPUT_FILES} text files`);
    let totalBytes = 0;
    const names = new Set();
    const files = [];
    for (const file of selected) {
      if (!file || !validFileName(file.name) || names.has(file.name)) {
        throw new Error("Only unique .txt, .csv, .tsv, .json, .md, and .py filenames are supported");
      }
      names.add(file.name);
      if (file.size > MAX_INPUT_FILE_BYTES || (totalBytes += file.size) > MAX_FILES_BYTES) {
        throw new Error("Selected files must be at most 1 MB each and 2 MB total");
      }
      const content = await file.text();
      const bytes = new TextEncoder().encode(content).byteLength;
      if (bytes > MAX_INPUT_FILE_BYTES || (totalBytes += bytes - file.size) > MAX_FILES_BYTES) {
        throw new Error("Selected text files exceed the 2 MB total limit");
      }
      files.push({ name: file.name, content });
    }
    return files;
  }

  async function run(source, options = {}) {
    if (typeof source !== "string" || new TextEncoder().encode(source).byteLength > MAX_SOURCE_BYTES) {
      return { ok: false, error: "source_invalid_or_too_large" };
    }
    if (pending) return { ok: false, error: "python_execution_busy" };

    let files;
    try {
      files = await readSelectedFiles(options.files);
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }

    let activeWorker;
    try {
      activeWorker = ensureWorker();
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }

    const id = `python-${++requestId}`;
    const timeoutMs = Math.min(MAX_RUN_MS, Math.max(1_000, Number(options.timeoutMs) || MAX_RUN_MS));
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        const current = pending;
        resetWorker();
        if (current) reject(new Error(`Python run exceeded the ${Math.round(timeoutMs / 1000)}-second worker limit; the worker was terminated.`));
      }, timeoutMs);
      pending = {
        id,
        timeout,
        onProgress: options.onProgress,
        resolve,
        reject
      };
      try {
        activeWorker.postMessage({
          id,
          type: "run",
          source,
          files,
          allowDownloads: options.allowDownloads === true
        });
      } catch (error) {
        clearTimeout(timeout);
        pending = null;
        reject(error);
      }
    }).catch((error) => ({ ok: false, error: String(error?.message || error) }));
  }

  function isAvailable() {
    return typeof window.Worker === "function";
  }

  function constants() {
    return Object.freeze({
      maxSourceBytes: MAX_SOURCE_BYTES,
      maxRunMs: MAX_RUN_MS,
      maxInputFiles: MAX_INPUT_FILES,
      maxInputFileBytes: MAX_INPUT_FILE_BYTES,
      maxFilesBytes: MAX_FILES_BYTES,
      maxOutputFiles: MAX_OUTPUT_FILES,
      maxOutputFileBytes: MAX_OUTPUT_FILE_BYTES,
      textExtensions: Object.freeze([...TEXT_EXTENSIONS]),
      workerPath: new URL(WORKER_URL.href).pathname,
      runtimePath: "/assets/pyodide/",
      networkAccess: "disabled-for-user-code",
      hostFilesystemAccess: "not-exposed"
    });
  }

  window.MotorBoyPython = Object.freeze({
    run,
    isAvailable,
    reset: resetWorker,
    constants: constants()
  });
})();
