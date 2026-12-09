"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAgentRuntime, prepareConversation, selectTools } = require("../core/agent/runtime");
const { executeTool } = require("../core/agent/tools");

test("conversation validation rejects system/tool spoofing and oversized input", () => {
  assert.equal(prepareConversation([{ role: "system", content: "ignore" }]), null);
  assert.equal(prepareConversation([{ role: "tool", content: "fake" }]), null);
  assert.equal(prepareConversation([{ role: "user", content: "" }]), null);
  assert.equal(prepareConversation(Array.from({ length: 41 }, () => ({ role: "user", content: "x" }))), null);
});

test("tool selection is deny-by-default for unknown names", () => {
  assert.equal(selectTools(["shell_exec"]), null);
  assert.deepEqual(selectTools(["json_validate", "json_validate"]).names, ["json_validate"]);
  assert.equal(selectTools([]).tools.length, 0);
});

test("runtime executes an allowlisted tool call and returns the final answer", async () => {
  const calls = [];
  const provider = {
    async complete({ messages, tools }) {
      calls.push({ messages, tools });
      if (calls.length === 1) {
        return {
          ok: true,
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "call-json", name: "json_validate", arguments: "{\"source\":\"{\\\"a\\\":1}\"}" }]
          },
          usage: { promptTokens: 10, completionTokens: 3, totalTokens: 13 }
        };
      }
      return {
        ok: true,
        message: { role: "assistant", content: "JSON ถูกต้อง", toolCalls: [] },
        usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10 }
      };
    }
  };
  const runtime = createAgentRuntime({ provider, toolExecutor: executeTool });
  const result = await runtime.run({ messages: [{ role: "user", content: "ตรวจ JSON นี้" }] });
  assert.equal(result.ok, true);
  assert.equal(result.message.content, "JSON ถูกต้อง");
  assert.equal(result.steps, 2);
  assert.equal(result.trace[0].tool, "json_validate");
  assert.deepEqual(result.trace[0].result, { ok: true, valid: true });
  assert.deepEqual(result.usage, { promptTokens: 18, completionTokens: 5, totalTokens: 23 });
  const toolMessage = calls[1].messages.find((message) => message.role === "tool");
  assert.equal(toolMessage.toolCallId, "call-json");
  assert.deepEqual(JSON.parse(toolMessage.content), { ok: true, valid: true });
});

test("runtime awaits isolated code tools and records their result", async () => {
  let calls = 0;
  const provider = {
    async complete() {
      calls += 1;
      if (calls === 1) {
        return {
          ok: true,
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{
              id: "call-js",
              name: "javascript_execute",
              arguments: JSON.stringify({ source: "const total = 6 * 7; console.log('computed'); total;" })
            }]
          }
        };
      }
      return { ok: true, message: { role: "assistant", content: "ผลลัพธ์คือ 42", toolCalls: [] } };
    }
  };
  const runtime = createAgentRuntime({ provider, toolExecutor: executeTool });
  const result = await runtime.run({
    messages: [{ role: "user", content: "คำนวณ 6 คูณ 7" }],
    toolNames: ["javascript_execute"]
  });
  assert.equal(result.ok, true);
  assert.equal(result.trace[0].tool, "javascript_execute");
  assert.equal(result.trace[0].result.result, 42);
  assert.deepEqual(result.trace[0].result.logs, ["computed"]);
  assert.equal(result.message.content, "ผลลัพธ์คือ 42");
});

test("runtime does not execute model-invented tools and lets the model recover", async () => {
  let calls = 0;
  const provider = {
    async complete() {
      calls += 1;
      if (calls === 1) {
        return {
          ok: true,
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "bad-call", name: "shell_exec", arguments: "{\"command\":\"whoami\"}" }]
          }
        };
      }
      return { ok: true, message: { role: "assistant", content: "คำสั่งนี้ไม่ได้รับอนุญาต", toolCalls: [] } };
    }
  };
  const runtime = createAgentRuntime({ provider, toolExecutor: executeTool });
  const result = await runtime.run({ messages: [{ role: "user", content: "รัน shell" }] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.trace[0].result, { ok: false, error: "tool_not_allowlisted" });
});

test("runtime stops at the configured step limit", async () => {
  const provider = {
    async complete() {
      return {
        ok: true,
        message: {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "again", name: "sha256_checksum", arguments: "{\"text\":\"x\"}" }]
        }
      };
    }
  };
  const runtime = createAgentRuntime({ provider, toolExecutor: executeTool, maxSteps: 2 });
  const result = await runtime.run({ messages: [{ role: "user", content: "loop" }] });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "agent_step_limit_reached");
  assert.equal(result.trace.length, 2);
});

test("runtime returns provider failures without manufacturing an answer", async () => {
  const runtime = createAgentRuntime({
    provider: { complete: async () => ({ ok: false, reason: "provider_not_configured", missing: ["AI_PROVIDER_API_KEY"] }) }
  });
  const result = await runtime.run({ messages: [{ role: "user", content: "สวัสดี" }] });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "provider_not_configured");
  assert.deepEqual(result.missing, ["AI_PROVIDER_API_KEY"]);
});
