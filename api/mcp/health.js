"use strict";

const { MCP_TOOLS, PROTOCOL_VERSION } = require("../mcp.js");

module.exports = function mcpHealth(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "method_not_allowed" }));
    return;
  }
  res.statusCode = 200;
  res.end(JSON.stringify({
    ok: true,
    name: "motorboy-studio",
    version: "1.1.0",
    protocolVersion: PROTOCOL_VERSION,
    transport: "http-json-rpc",
    endpoint: "/api/mcp",
    readOnly: true,
    authentication: "none",
    capabilities: {
      tools: { listChanged: false },
      prompts: { listChanged: false },
      resources: { listChanged: false, subscribe: false }
    },
    tools: MCP_TOOLS.map((tool) => tool.name)
  }));
};
