"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readConfig, createModelProvider } = require("../core/agent/provider");

const config = {
  AI_PROVIDER_BASE_URL: "https://models.example.com/v1",
  AI_PROVIDER_API_KEY: "test-key-not-a-secret",
  AI_PROVIDER_MODEL: "test-model"
};

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

test("provider config is fail-closed and validates HTTPS endpoints", () => {
  const missing = readConfig({});
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missing, ["AI_PROVIDER_BASE_URL", "AI_PROVIDER_API_KEY", "AI_PROVIDER_MODEL"]);
  const insecure = readConfig({ ...config, AI_PROVIDER_BASE_URL: "http://models.example.com/v1" });
  assert.equal(insecure.configured, false);
  assert.ok(insecure.missing.includes("AI_PROVIDER_BASE_URL_INVALID"));
  const local = readConfig({ ...config, AI_PROVIDER_BASE_URL: "http://localhost:11434/v1" });
  assert.equal(local.configured, true);
});

test("provider does not call the network when configuration is missing", async () => {
  let calls = 0;
  const provider = createModelProvider({
    env: {},
    fetchImpl: async () => { calls += 1; return jsonResponse({}); }
  });
  const result = await provider.complete({ messages: [{ role: "user", content: "hello" }] });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "provider_not_configured");
  assert.equal(calls, 0);
});

test("OpenAI-compatible provider sends server-side auth and normalizes tool calls", async () => {
  const calls = [];
  const provider = createModelProvider({
    env: config,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({
        choices: [{
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: "call-1",
              type: "function",
              function: { name: "sha256_checksum", arguments: "{\"text\":\"hello\"}" }
            }]
          }
        }],
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 }
      });
    }
  });
  const result = await provider.complete({
    messages: [{ role: "user", content: "hash hello" }],
    tools: [{
      type: "function",
      function: {
        name: "sha256_checksum",
        description: "hash",
        parameters: { type: "object", properties: { text: { type: "string" } } }
      }
    }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.message.toolCalls[0].name, "sha256_checksum");
  assert.equal(result.usage.totalTokens, 6);
  assert.equal(calls[0].url, "https://models.example.com/v1/chat/completions");
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-key-not-a-secret");
  assert.equal(calls[0].init.redirect, "manual");
  const requestBody = JSON.parse(calls[0].init.body);
  assert.equal(requestBody.model, "test-model");
  assert.equal(requestBody.tools[0].function.name, "sha256_checksum");
});

test("provider blocks redirects and sanitizes HTTP failures", async () => {
  const redirect = createModelProvider({
    env: config,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } })
  });
  assert.deepEqual(await redirect.complete({ messages: [{ role: "user", content: "hello" }] }), {
    ok: false,
    reason: "provider_redirect_blocked",
    status: 302
  });
  const failure = createModelProvider({
    env: config,
    fetchImpl: async () => new Response("secret upstream detail", { status: 429 })
  });
  assert.deepEqual(await failure.complete({ messages: [{ role: "user", content: "hello" }] }), {
    ok: false,
    reason: "provider_http_error",
    status: 429
  });
});

test("provider rejects malformed and oversized upstream responses", async () => {
  const malformed = createModelProvider({
    env: config,
    fetchImpl: async () => new Response("not-json", { status: 200 })
  });
  assert.equal((await malformed.complete({ messages: [{ role: "user", content: "hello" }] })).reason, "provider_response_invalid");
  const huge = createModelProvider({
    env: config,
    fetchImpl: async () => new Response("{}", {
      status: 200,
      headers: { "content-length": String(2 * 1024 * 1024) }
    })
  });
  assert.equal((await huge.complete({ messages: [{ role: "user", content: "hello" }] })).reason, "provider_response_too_large");
});

test("provider aborts slow upstream requests", async () => {
  const provider = createModelProvider({
    env: { ...config, AI_PROVIDER_TIMEOUT_MS: "10" },
    fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
      const keepAlive = setTimeout(() => reject(new Error("abort event did not fire")), 500);
      init.signal.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        reject(new Error("aborted"));
      }, { once: true });
    })
  });
  const result = await provider.complete({ messages: [{ role: "user", content: "hello" }] });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "provider_request_aborted");
});
