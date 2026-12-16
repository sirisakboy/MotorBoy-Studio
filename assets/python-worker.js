/*
 * MotorBoy Studio local Python runtime.
 * User code runs in this dedicated worker and a disposable Pyodide MEMFS workspace.
 * The only network requests allowed are same-origin reads of the pinned runtime assets.
 */
(() => {
  "use strict";

  const PYODIDE_VERSION = "0.26.4";
  const PYODIDE_BASE_URL = new URL("./pyodide/", self.location.href);
  const PYODIDE_FILES = new Set([
    "pyodide.asm.js",
    "pyodide.asm.wasm",
    "pyodide-lock.json",
    "python_stdlib.zip"
  ]);
  const MAX_SOURCE_BYTES = 20_000;
  const MAX_INPUT_FILES = 10;
  const MAX_INPUT_FILE_BYTES = 1_000_000;
  const MAX_FILES_BYTES = 2_000_000;
  const MAX_OUTPUT_FILES = 10;
  const MAX_OUTPUT_FILE_BYTES = 1_000_000;
  const MAX_OUTPUT_CHARS = 20_000;
  const MAX_RESULT_CHARS = 4_000;
  const MAX_WORKSPACE_DEPTH = 4;
  const WORKSPACE_PATH = "/workspace";
  const TEXT_EXTENSIONS = new Set(["txt", "csv", "tsv", "json", "md", "py"]);
  const nativeFetch = typeof self.fetch === "function" ? self.fetch.bind(self) : null;
  const nativeImportScripts = self.importScripts.bind(self);
  let pyodidePromise = null;
  let activeRun = false;
  let output = { stdout: "", stderr: "" };

  function appendOutput(key, value) {
    const current = output[key];
    const next = `${current}${String(value)}\n`;
    output[key] = next.length > MAX_OUTPUT_CHARS
      ? `${next.slice(0, MAX_OUTPUT_CHARS)}… [truncated]`
      : next;
  }

  function safeFilename(value) {
    if (typeof value !== "string" || value.length < 1 || value.length > 120) return false;
    if ([".", ".."].includes(value) || /[\\/\u0000-\u001f\u007f]/.test(value)) return false;
    const extension = value.includes(".") ? value.split(".").at(-1).toLowerCase() : "";
    return TEXT_EXTENSIONS.has(extension);
  }

  function safeRelativePath(value) {
    if (typeof value !== "string" || value.length > 240 || value.startsWith("/")) return false;
    const segments = value.split("/");
    if (!segments.length || segments.length > MAX_WORKSPACE_DEPTH || segments.some((part) => !part || part === "." || part === "..")) return false;
    return segments.slice(0, -1).every((part) => /^[a-zA-Z0-9_-]{1,64}$/.test(part)) && safeFilename(segments.at(-1));
  }

  function runtimeAssetUrl(input) {
    let url;
    try {
      const source = input && typeof input === "object" && typeof input.url === "string" ? input.url : input;
      url = new URL(String(source), self.location.href);
    } catch {
      throw new Error("Pyodide runtime attempted to load an invalid asset URL");
    }
    const relativePath = url.pathname.startsWith(PYODIDE_BASE_URL.pathname)
      ? url.pathname.slice(PYODIDE_BASE_URL.pathname.length)
      : "";
    if (
      url.origin !== self.location.origin || url.search || url.hash ||
      !PYODIDE_FILES.has(relativePath) || relativePath.includes("/")
    ) {
      throw new Error("Pyodide runtime may load only pinned same-origin assets");
    }
    return url;
  }

  function trustedRuntimeFetch(input, init = {}) {
    if (!nativeFetch) return Promise.reject(new Error("Fetch is not available in this browser"));
    let url;
    try {
      url = runtimeAssetUrl(input);
    } catch (error) {
      return Promise.reject(error);
    }
    return nativeFetch(url.href, {
      ...init,
      credentials: "same-origin",
      redirect: "error"
    });
  }

  function trustedRuntimeImportScripts(...inputs) {
    const urls = inputs.map((input) => runtimeAssetUrl(input));
    if (urls.some((url) => url.pathname !== `${PYODIDE_BASE_URL.pathname}pyodide.asm.js`)) {
      throw new Error("Pyodide may import only its pinned same-origin runtime script");
    }
    nativeImportScripts(...urls.map((url) => url.href));
  }

  function blockNetworkAndDynamicCodeLoading() {
    self.fetch = () => Promise.reject(new Error("Python network access is disabled"));
    self.XMLHttpRequest = class BlockedXMLHttpRequest {
      constructor() { throw new Error("Python network access is disabled"); }
    };
    self.WebSocket = class BlockedWebSocket {
      constructor() { throw new Error("Python network access is disabled"); }
    };
    self.EventSource = class BlockedEventSource {
      constructor() { throw new Error("Python network access is disabled"); }
    };
    self.importScripts = () => { throw new Error("Dynamic script loading is disabled"); };
  }

  async function loadPyodide() {
    if (!pyodidePromise) {
      pyodidePromise = (async () => {
        self.fetch = trustedRuntimeFetch;
        self.importScripts = trustedRuntimeImportScripts;
        nativeImportScripts(new URL("./pyodide/pyodide.js", self.location.href).href);
        return self.loadPyodide({ indexURL: PYODIDE_BASE_URL.href });
      })();
    }
    return pyodidePromise;
  }

  function removeTree(pyodide, path) {
    const fs = pyodide.FS;
    let stat;
    try { stat = fs.stat(path); } catch { return; }
    if (!fs.isDir(stat.mode)) {
      fs.unlink(path);
      return;
    }
    for (const name of fs.readdir(path)) {
      if (name === "." || name === "..") continue;
      removeTree(pyodide, `${path}/${name}`);
    }
    fs.rmdir(path);
  }

  function resetWorkspace(pyodide) {
    const fs = pyodide.FS;
    try { fs.mkdirTree(WORKSPACE_PATH); } catch { /* already exists */ }
    for (const name of fs.readdir(WORKSPACE_PATH)) {
      if (name === "." || name === "..") continue;
      removeTree(pyodide, `${WORKSPACE_PATH}/${name}`);
    }
    fs.chdir(WORKSPACE_PATH);
  }

  function collectChangedFiles(pyodide, originalFiles, includeContents) {
    const fs = pyodide.FS;
    const changedFiles = [];
    let changedBytes = 0;
    let omittedFiles = false;

    function visit(directory, prefix, depth) {
      if (depth > MAX_WORKSPACE_DEPTH) {
        omittedFiles = true;
        return;
      }
      for (const name of fs.readdir(directory)) {
        if (name === "." || name === "..") continue;
        const relativePath = prefix ? `${prefix}/${name}` : name;
        const absolutePath = `${directory}/${name}`;
        let stat;
        try { stat = fs.stat(absolutePath); } catch { continue; }
        if (fs.isDir(stat.mode)) {
          if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) omittedFiles = true;
          else visit(absolutePath, relativePath, depth + 1);
          continue;
        }
        if (!safeRelativePath(relativePath)) {
          omittedFiles = true;
          continue;
        }
        let bytes;
        let content;
        try {
          bytes = fs.readFile(absolutePath);
          content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          omittedFiles = true;
          continue;
        }
        if (originalFiles.get(relativePath) === content) continue;
        if (
          changedFiles.length >= MAX_OUTPUT_FILES ||
          bytes.byteLength > MAX_OUTPUT_FILE_BYTES ||
          changedBytes + bytes.byteLength > MAX_FILES_BYTES
        ) {
          omittedFiles = true;
          continue;
        }
        changedBytes += bytes.byteLength;
        changedFiles.push(includeContents
          ? { name: relativePath, content, operation: originalFiles.has(relativePath) ? "updated" : "created" }
          : { name: relativePath, operation: originalFiles.has(relativePath) ? "updated" : "created" });
      }
    }

    visit(WORKSPACE_PATH, "", 1);
    return { changedFiles, omittedFiles, changedBytes };
  }

  async function runPython(message) {
    if (activeRun) {
      self.postMessage({ id: message.id, type: "result", ok: false, error: "python_execution_busy" });
      return;
    }
    activeRun = true;
    const id = typeof message.id === "string" ? message.id.slice(0, 80) : "";
    const source = message.source;
    if (typeof source !== "string" || new TextEncoder().encode(source).byteLength > MAX_SOURCE_BYTES) {
      self.postMessage({ id, type: "result", ok: false, error: "source_invalid_or_too_large" });
      activeRun = false;
      return;
    }
    const inputFiles = Array.isArray(message.files) ? message.files : [];
    if (inputFiles.length > MAX_INPUT_FILES) {
      self.postMessage({ id, type: "result", ok: false, error: "python_workspace_too_many_files" });
      activeRun = false;
      return;
    }
    const validatedFiles = [];
    const fileNames = new Set();
    let inputBytes = 0;
    for (const file of inputFiles) {
      if (!file || !safeFilename(file.name) || typeof file.content !== "string" || fileNames.has(file.name)) {
        self.postMessage({ id, type: "result", ok: false, error: "python_workspace_file_invalid" });
        activeRun = false;
        return;
      }
      fileNames.add(file.name);
      const bytes = new TextEncoder().encode(file.content).byteLength;
      inputBytes += bytes;
      if (bytes > MAX_INPUT_FILE_BYTES || inputBytes > MAX_FILES_BYTES) {
        self.postMessage({ id, type: "result", ok: false, error: "python_workspace_files_too_large" });
        activeRun = false;
        return;
      }
      validatedFiles.push({ name: file.name, content: file.content });
    }

    output = { stdout: "", stderr: "" };
    self.postMessage({ id, type: "progress", status: "loading" });
    let pyodide;
    try {
      pyodide = await loadPyodide();
      blockNetworkAndDynamicCodeLoading();
      resetWorkspace(pyodide);
      const originalFiles = new Map();
      for (const file of validatedFiles) {
        const bytes = new TextEncoder().encode(file.content);
        pyodide.FS.writeFile(`${WORKSPACE_PATH}/${file.name}`, bytes);
        originalFiles.set(file.name, file.content);
      }
      pyodide.setStdout({ batched: (line) => appendOutput("stdout", line) });
      pyodide.setStderr({ batched: (line) => appendOutput("stderr", line) });

      const globals = pyodide.globals.get("dict")();
      globals.set("__name__", "__main__");
      let result;
      let resultText = null;
      try {
        result = await pyodide.runPythonAsync(source, { globals });
        if (result !== undefined && result !== null) resultText = String(result).slice(0, MAX_RESULT_CHARS);
      } finally {
        if (result && typeof result.destroy === "function") result.destroy();
        globals.destroy();
      }

      const includeContents = message.allowDownloads === true;
      const files = collectChangedFiles(pyodide, originalFiles, includeContents);
      self.postMessage({
        id,
        type: "result",
        ok: true,
        stdout: output.stdout,
        stderr: output.stderr,
        result: resultText,
        changedFiles: files.changedFiles,
        changedBytes: files.changedBytes,
        omittedFiles: files.omittedFiles,
        downloadsAllowed: includeContents,
        writeBlocked: !includeContents && files.changedFiles.length > 0,
        runtime: `Pyodide ${PYODIDE_VERSION}`
      });
    } catch (error) {
      blockNetworkAndDynamicCodeLoading();
      self.postMessage({
        id,
        type: "result",
        ok: false,
        error: String(error?.message || error).slice(0, 1000),
        stdout: output.stdout,
        stderr: output.stderr,
        runtime: `Pyodide ${PYODIDE_VERSION}`
      });
    } finally {
      try {
        if (pyodide) resetWorkspace(pyodide);
      } catch { /* worker timeout also clears the disposable virtual filesystem */ }
      activeRun = false;
    }
  }

  self.onmessage = (event) => {
    const message = event.data || {};
    if (message.type === "run") void runPython(message);
  };
})();
