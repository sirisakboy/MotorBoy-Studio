"use strict";

// Bounded JavaScript/TypeScript execution in an isolated QuickJS WebAssembly
// runtime. The guest receives no host functions other than a bounded console.
// There is no filesystem, network, process, environment, timer, or require bridge.

const { newQuickJSWASMModuleFromVariant } = require("quickjs-emscripten");
const quickJsSingleFile = require("@jitl/quickjs-singlefile-cjs-release-sync");
const { transform } = require("sucrase");

const MAX_SOURCE_BYTES = 20_000;
const MAX_OUTPUT_CHARS = 20_000;
const MAX_LOG_ENTRIES = 100;
const MAX_LOG_ENTRY_CHARS = 2_000;
const EXECUTION_TIMEOUT_MS = 500;
const MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
const STACK_LIMIT_BYTES = 512 * 1024;

let quickJsModulePromise;

function quickJsModule() {
  if (!quickJsModulePromise) quickJsModulePromise = newQuickJSWASMModuleFromVariant(quickJsSingleFile);
  return quickJsModulePromise;
}

function validSource(source) {
  return typeof source === "string" && Buffer.byteLength(source, "utf8") <= MAX_SOURCE_BYTES;
}

function displayValue(value) {
  if (typeof value === "string") return value;
  if (value === undefined) return "undefined";
  if (typeof value === "bigint") return `${value}n`;
  try {
    const serialized = JSON.stringify(value, (_key, item) => typeof item === "bigint" ? `${item}n` : item);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return String(value);
  }
}

function boundedText(value, max) {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function safeResult(value) {
  if (value === undefined) return { value: null };
  if (value === null || ["string", "boolean"].includes(typeof value)) return { value };
  if (typeof value === "number") return { value: Number.isFinite(value) ? value : String(value) };
  if (typeof value === "bigint") return { value: `${value}n` };
  const serialized = displayValue(value);
  if (serialized.length > MAX_OUTPUT_CHARS) {
    return { value: serialized.slice(0, MAX_OUTPUT_CHARS), truncated: true };
  }
  try {
    return { value: JSON.parse(serialized) };
  } catch {
    return { value: boundedText(serialized, MAX_OUTPUT_CHARS) };
  }
}

function transpileTypeScript(source) {
  // Sucrase removes types; it intentionally does not type-check or resolve modules.
  return transform(source, {
    filePath: "snippet.ts",
    transforms: ["typescript"],
    disableESTransforms: true,
    preserveDynamicImport: true
  }).code;
}

async function executeSandboxedCode(language, source) {
  if (!["javascript", "typescript"].includes(language)) {
    return { ok: false, error: "unsupported_code_language" };
  }
  if (!validSource(source)) return { ok: false, error: "source_invalid_or_too_large" };

  let executable = source;
  if (language === "typescript") {
    try {
      executable = transpileTypeScript(source);
    } catch (error) {
      return {
        ok: false,
        error: "typescript_transpile_failed",
        message: boundedText(error && error.message ? error.message : "TypeScript syntax error", 1000)
      };
    }
  }

  let runtime;
  let context;
  const logs = [];
  let logCharacters = 0;
  let outputTruncated = false;
  try {
    const module = await quickJsModule();
    runtime = module.newRuntime();
    runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);
    runtime.setMaxStackSize(STACK_LIMIT_BYTES);
    const deadline = Date.now() + EXECUTION_TIMEOUT_MS;
    runtime.setInterruptHandler(() => Date.now() > deadline);
    context = runtime.newContext();

    const consoleObject = context.newObject();
    for (const level of ["log", "info", "warn", "error", "debug"]) {
      const fn = context.newFunction(level, (...handles) => {
        if (logs.length >= MAX_LOG_ENTRIES) {
          outputTruncated = true;
          return;
        }
        const line = boundedText(handles.map((handle) => {
          try {
            return displayValue(context.dump(handle));
          } catch {
            return "[unserializable]";
          }
        }).join(" "), MAX_LOG_ENTRY_CHARS);
        if (logCharacters + line.length + 1 > MAX_OUTPUT_CHARS) {
          outputTruncated = true;
          return;
        }
        logs.push(line);
        logCharacters += line.length + 1;
      });
      context.setProp(consoleObject, level, fn);
      fn.dispose();
    }
    context.setProp(context.global, "console", consoleObject);
    consoleObject.dispose();

    const evaluated = context.evalCode(executable, "snippet.js");
    if (evaluated.error) {
      let detail;
      try {
        detail = context.dump(evaluated.error);
      } catch {
        detail = { message: "Execution failed" };
      } finally {
        evaluated.error.dispose();
      }
      const name = typeof detail?.name === "string" ? detail.name : "Error";
      const message = typeof detail?.message === "string" ? detail.message : "Execution failed";
      const interrupted = name === "InternalError" && message === "interrupted";
      return {
        ok: false,
        error: interrupted ? "execution_limit_exceeded" : "code_runtime_error",
        message: `${name}: ${boundedText(message, 1000)}`,
        language,
        logs,
        ...(outputTruncated ? { outputTruncated: true } : {})
      };
    }

    const rawResult = context.dump(evaluated.value);
    evaluated.value.dispose();
    const normalized = safeResult(rawResult);

    const pending = runtime.executePendingJobs(100);
    if (pending.error) {
      const detail = context.dump(pending.error);
      pending.error.dispose();
      return {
        ok: false,
        error: "code_runtime_error",
        message: boundedText(displayValue(detail), 1000),
        language,
        logs
      };
    }

    return {
      ok: true,
      language,
      result: normalized.value,
      ...(normalized.truncated ? { resultTruncated: true } : {}),
      logs,
      ...(outputTruncated ? { outputTruncated: true } : {}),
      limits: {
        timeoutMs: EXECUTION_TIMEOUT_MS,
        memoryBytes: MEMORY_LIMIT_BYTES,
        sourceBytes: Buffer.byteLength(executable, "utf8")
      }
    };
  } catch (error) {
    return {
      ok: false,
      error: "code_runtime_unavailable",
      message: boundedText(error && error.message ? error.message : "QuickJS runtime unavailable", 1000),
      language,
      logs
    };
  } finally {
    if (context) context.dispose();
    if (runtime) runtime.dispose();
  }
}

module.exports = {
  MAX_SOURCE_BYTES,
  MAX_OUTPUT_CHARS,
  MAX_LOG_ENTRIES,
  EXECUTION_TIMEOUT_MS,
  MEMORY_LIMIT_BYTES,
  executeSandboxedCode,
  transpileTypeScript
};