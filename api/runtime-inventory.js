"use strict";

// Read-only Vercel Serverless Function runtime inventory.
// This endpoint deliberately does not inspect PATH, execute binaries,
// enumerate environment variables, or expose filesystem/host details.
module.exports = function runtimeInventory(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }

  const nodeVersion = process.versions.node || "";
  const majorVersion = Number.parseInt(nodeVersion.split(".")[0], 10) || null;
  const isVercel = process.env.VERCEL === "1";

  res.status(200).json({
    schemaVersion: 1,
    checkedAt: new Date().toISOString(),
    provider: isVercel ? "Vercel" : "Node.js host (provider unverified)",
    runtime: {
      name: "Node.js Serverless Function",
      majorVersion,
      platform: process.platform,
      architecture: process.arch
    },
    inventory: [
      { id: "nodejs-runtime", status: "available", scope: "serverless-function-runtime" },
      { id: "quickjs-wasm", status: "available", scope: "allowlisted-javascript-isolate" },
      { id: "sucrase-transpiler", status: "available", scope: "typescript-transpile-no-type-check" },
      { id: "git-cli", status: "unknown", reason: "host-binary-inventory-not-exposed" },
      { id: "python", status: "unknown", reason: "host-binary-inventory-not-exposed" },
      { id: "java", status: "unknown", reason: "host-binary-inventory-not-exposed" },
      { id: "adb", status: "unknown", reason: "host-binary-inventory-not-exposed" },
      { id: "serial-usb", status: "unknown", reason: "cloud-hardware-access-not-exposed" }
    ],
    capabilities: {
      serverlessFunction: true,
      isolatedCodeExecution: Object.freeze(["javascript", "typescript-transpile-only"]),
      arbitraryCommandExecution: "not-exposed",
      interactiveShell: "not-exposed",
      persistentHostAccess: "not-available",
      hostBinaryInventory: "not-probed",
      usbSerialAccess: "not-available"
    }
  });
};
