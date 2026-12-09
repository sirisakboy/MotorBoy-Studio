"use strict";

// Read-only inventory. Built-in extension manifests are not third-party
// plugins; the project intentionally has no external plugin code loader.
const registry = require("../../plugins/registry.json");

module.exports = function pluginInventory(req, res) {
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
    schemaVersion: registry.schemaVersion,
    runtime: registry.runtime,
    externalPluginRuntime: registry.externalPluginRuntime,
    plugins: registry.plugins,
    externalPlugins: registry.externalPlugins,
    counts: {
      builtin: registry.plugins.length,
      external: registry.externalPlugins.length
    }
  }));
};
