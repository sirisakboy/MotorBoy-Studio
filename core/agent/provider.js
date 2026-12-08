"use strict";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;
const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_MESSAGES = 60;
const MAX_TOOLS = 20;
const MAX_TOOL_CALLS = 4;

function cleanString(value, maxLength = 0) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return maxLength > 0 ? trimmed.slice(0, maxLength) : trimmed;
}

function validBaseUrl(raw) {
  try {
    const url = new URL(raw);
    const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    if (url.protocol !== "https:" && !localHttp) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

function publicStatus(config) {
  return Object.freeze({
    configured: config.configured,
    provider: config.configured ? "openai-compatible" : null,
    authMode: config.configured ? config.authMode : null,
    model: config.configured ? config.model : null,
    missing: Object.freeze([...config.missing])
  });
}

function readConfig(env = process.env, runtime = {}) {
  const authMode = cleanString(env.AI_PROVIDER_AUTH_MODE, 40) || "api-key";
  const requestedBaseUrl = cleanString(env.AI_PROVIDER_BASE_URL, 500);
  const baseUrlRaw = requestedBaseUrl || (authMode === "vercel-oidc" ? "https://ai-gateway.vercel.sh/v1" : "");
  const apiKey = cleanString(env.AI_PROVIDER_API_KEY, 4000);
  const oidcToken = cleanString(runtime.oidcToken || env.VERCEL_OIDC_TOKEN, 8000);
  const model = cleanString(env.AI_PROVIDER_MODEL, 200);
  const baseUrl = validBaseUrl(baseUrlRaw);
  const timeoutCandidate = Number(env.AI_PROVIDER_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutCandidate) && timeoutCandidate > 0
    ? Math.min(Math.floor(timeoutCandidate), MAX_TIMEOUT_MS)
    : DEFAULT_TIMEOUT_MS;
  const missing = [];
  if (!["api-key", "vercel-oidc"].includes(authMode)) missing.push("AI_PROVIDER_AUTH_MODE_INVALID");
  if (!baseUrlRaw) missing.push("AI_PROVIDER_BASE_URL");
  else if (!baseUrl) missing.push("AI_PROVIDER_BASE_URL_INVALID");
  if (authMode === "vercel-oidc") {
    if (!baseUrl || new URL(baseUrl).origin !== "https://ai-gateway.vercel.sh") {
      missing.push("AI_PROVIDER_BASE_URL_INVALID_FOR_VERCEL_OIDC");
    }
    if (!oidcToken) missing.push("VERCEL_OIDC_TOKEN");
  } else if (!apiKey) {
    missing.push("AI_PROVIDER_API_KEY");
  }
  if (!model) missing.push("AI_PROVIDER_MODEL");
  return {
    configured: missing.length === 0,
    authMode,
    baseUrl,
    credential: authMode === "vercel-oidc" ? oidcToken : apiKey,
    model,
    timeoutMs,
    missing
  };
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return null;
  const normalized = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") return null;
    const role = message.role;
    if (!["system", "user", "assistant", "tool"].includes(role)) return null;
    const content = typeof message.content === "string" ? message.content : "";
    if (Buffer.byteLength(content, "utf8") > 48 * 1024) return null;
    if (role === "tool") {
      if (typeof message.toolCallId !== "string" || !message.toolCallId || message.toolCallId.length > 120) return null;
      normalized.push({
        role,
        content,
        tool_call_id: message.toolCallId,
        name: cleanString(message.name, 80)
      });
      continue;
    }
    if (role === "assistant" && Array.isArray(message.toolCalls)) {
      const toolCalls = [];
      for (const call of message.toolCalls.slice(0, 8)) {
        if (!call || typeof call.id !== "string" || typeof call.name !== "string" || typeof call.arguments !== "string") return null;
        if (!/^[a-z][a-z0-9_-]{0,63}$/.test(call.name) || call.arguments.length > 100_000) return null;
        toolCalls.push({
          id: call.id.slice(0, 120),
          type: "function",
          function: { name: call.name, arguments: call.arguments }
        });
      }
      normalized.push({ role, content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
      continue;
    }
    normalized.push({ role, content });
  }
  return normalized;
}

function normalizeTools(tools) {
  if (!Array.isArray(tools)) return [];
  return tools.slice(0, MAX_TOOLS).filter((tool) => tool && tool.type === "function" && tool.function &&
    typeof tool.function.name === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(tool.function.name));
}

function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => {
    if (typeof part === "string") return part;
    if (part && typeof part.text === "string") return part.text;
    return "";
  }).join("").slice(0, 100_000);
}

function normalizeToolCalls(toolCalls) {
  if (!Array.isArray(toolCalls)) return [];
  const normalized = [];
  for (const call of toolCalls.slice(0, MAX_TOOL_CALLS)) {
    if (!call || typeof call.id !== "string" || !call.function ||
        typeof call.function.name !== "string" || typeof call.function.arguments !== "string") continue;
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(call.function.name) || call.function.arguments.length > 100_000) continue;
    normalized.push({
      id: call.id.slice(0, 120),
      name: call.function.name,
      arguments: call.function.arguments
    });
  }
  return normalized;
}

async function readJsonLimited(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { tooLarge: true };
  let text = "";
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return { tooLarge: true };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } else {
    text = await response.text();
    if (Buffer.byteLength(text, "utf8") > limit) return { tooLarge: true };
  }
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { invalid: true };
  }
}

function createModelProvider({ env = process.env, fetchImpl = globalThis.fetch, oidcToken = "" } = {}) {
  const config = readConfig(env, { oidcToken });

  async function complete({ messages, tools = [], signal } = {}) {
    if (!config.configured) {
      return { ok: false, reason: "provider_not_configured", missing: [...config.missing] };
    }
    if (typeof fetchImpl !== "function") return { ok: false, reason: "provider_fetch_unavailable" };
    const wireMessages = normalizeMessages(messages);
    if (!wireMessages) return { ok: false, reason: "provider_messages_invalid" };
    const wireTools = normalizeTools(tools);
    const body = JSON.stringify({
      model: config.model,
      messages: wireMessages,
      ...(wireTools.length ? { tools: wireTools, tool_choice: "auto" } : {})
    });
    if (Buffer.byteLength(body, "utf8") > MAX_REQUEST_BYTES) return { ok: false, reason: "provider_request_too_large" };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), config.timeoutMs);
    if (typeof timeout.unref === "function") timeout.unref();
    const abortFromCaller = () => controller.abort("cancelled");
    if (signal && typeof signal.addEventListener === "function") {
      if (signal.aborted) controller.abort("cancelled");
      else signal.addEventListener("abort", abortFromCaller, { once: true });
    }

    let response;
    try {
      response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${config.credential}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body,
        redirect: "manual",
        signal: controller.signal
      });
    } catch (error) {
      return {
        ok: false,
        reason: controller.signal.aborted ? "provider_request_aborted" : "provider_network_error",
        detail: controller.signal.aborted ? String(controller.signal.reason || "aborted") : undefined
      };
    } finally {
      clearTimeout(timeout);
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", abortFromCaller);
      }
    }

    if (response.status >= 300 && response.status < 400) {
      return { ok: false, reason: "provider_redirect_blocked", status: response.status };
    }
    if (!response.ok) return { ok: false, reason: "provider_http_error", status: response.status };

    const parsed = await readJsonLimited(response, MAX_RESPONSE_BYTES);
    if (parsed.tooLarge) return { ok: false, reason: "provider_response_too_large" };
    if (parsed.invalid || !parsed.value || !Array.isArray(parsed.value.choices) || !parsed.value.choices[0]) {
      return { ok: false, reason: "provider_response_invalid" };
    }
    const message = parsed.value.choices[0].message;
    if (!message || typeof message !== "object") return { ok: false, reason: "provider_response_invalid" };
    const toolCalls = normalizeToolCalls(message.tool_calls);
    const content = contentText(message.content);
    if (!content && toolCalls.length === 0) return { ok: false, reason: "provider_empty_response" };

    const usage = parsed.value.usage && typeof parsed.value.usage === "object" ? {
      promptTokens: Number.isFinite(parsed.value.usage.prompt_tokens) ? parsed.value.usage.prompt_tokens : null,
      completionTokens: Number.isFinite(parsed.value.usage.completion_tokens) ? parsed.value.usage.completion_tokens : null,
      totalTokens: Number.isFinite(parsed.value.usage.total_tokens) ? parsed.value.usage.total_tokens : null
    } : null;

    return {
      ok: true,
      message: {
        role: "assistant",
        content,
        toolCalls
      },
      finishReason: cleanString(parsed.value.choices[0].finish_reason, 40) || null,
      usage
    };
  }

  return Object.freeze({
    status: publicStatus(config),
    complete
  });
}

module.exports = {
  MAX_REQUEST_BYTES,
  MAX_RESPONSE_BYTES,
  readConfig,
  validBaseUrl,
  normalizeMessages,
  createModelProvider
};
