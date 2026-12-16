#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CORE_PATH = path.join(ROOT, "brand", "rcmb", "brand-core.v1.json");

function fail(message) {
  console.error(message);
  process.exitCode = 2;
}

function stringList(value, maxItems, maxLength) {
  return Array.isArray(value) && value.length <= maxItems && value.every((item) => (
    typeof item === "string" && item.trim().length > 0 && item.length <= maxLength
  ));
}

function validAdapter(adapter) {
  return Boolean(
    adapter &&
    /^[a-z0-9-]{3,64}$/.test(adapter.appId) &&
    typeof adapter.label === "string" && adapter.label.trim() && adapter.label.length <= 80 &&
    adapter.enabled === true &&
    typeof adapter.role === "string" && adapter.role.trim() && adapter.role.length <= 240 &&
    stringList(adapter.focus, 8, 100) &&
    stringList(adapter.priorities, 8, 100) &&
    typeof adapter.vocabulary === "string" && adapter.vocabulary.trim() && adapter.vocabulary.length <= 160 &&
    ((adapter.defaultResponseLanguage === undefined && adapter.languagePolicy === undefined) || (
      typeof adapter.defaultResponseLanguage === "string" && /^[a-z][a-z0-9-]{1,23}$/.test(adapter.defaultResponseLanguage) &&
      typeof adapter.languagePolicy === "string" && adapter.languagePolicy.trim() && adapter.languagePolicy.length <= 240
    )) &&
    stringList(adapter.capabilities, 12, 48) &&
    stringList(adapter.restrictedActions, 8, 220)
  );
}

function validCore(core) {
  const states = core?.interactionStates;
  const requiredStates = ["idle", "processing", "success"];
  return Boolean(
    core?.schemaVersion === 1 &&
    typeof core.id === "string" &&
    typeof core.version === "string" &&
    typeof core.status === "string" &&
    core.identity?.characterId === "rcmb" &&
    typeof core.identity.displayName === "string" &&
    stringList(core.identity.invariants, 12, 120) &&
    states && typeof states === "object" && !Array.isArray(states) &&
    requiredStates.every((name) => (
      typeof states[name]?.meaning === "string" &&
      typeof states[name]?.pose === "string"
    )) &&
    Object.values(states).every((state) => (
      typeof state?.meaning === "string" &&
      typeof state?.pose === "string"
    ))
  );
}

const appId = String(process.argv[2] || "").trim();
if (!appId) {
  fail("Usage: npm run rcmb:adapter -- <appId>\nRun without arguments only prints this usage; available appIds are listed in brand/rcmb/brand-core.v1.json.");
} else {
  try {
    const core = JSON.parse(fs.readFileSync(CORE_PATH, "utf8"));
    const adapter = Array.isArray(core.adapters)
      ? core.adapters.find((item) => item?.appId === appId)
      : null;
    if (!adapter) {
      const available = Array.isArray(core.adapters)
        ? core.adapters.map((item) => item?.appId).filter(Boolean).join(", ")
        : "none";
      fail(`Unknown RCMB appId '${appId}'. Available: ${available}`);
    } else if (!validCore(core) || !validAdapter(adapter)) {
      fail(`RCMB Brand Core or adapter '${appId}' failed validation.`);
    } else {
      const manifest = {
        schemaVersion: 1,
        core: {
          id: core.id,
          version: core.version,
          status: core.status
        },
        identity: {
          characterId: core.identity.characterId,
          displayName: core.identity.displayName,
          invariants: core.identity.invariants
        },
        adapter,
        interactionStates: core.interactionStates,
        presentation: {
          sdkVersion: "1.0.0",
          sdkScript: "./assets/rcmb-brand.js",
          assetBaseUrl: "./assets/mascot/"
        }
      };
      process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    }
  } catch (error) {
    fail(`Could not export the RCMB adapter: ${error?.message || error}`);
  }
}
