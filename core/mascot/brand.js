"use strict";

const brandCore = require("../../brand/rcmb/brand-core.v1.json");

const APP_ID = "motorboy-studio";
const MAX_SCREEN_FACTS = 8;

function boundedText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function textList(value, { maxItems = 12, maxLength = 180 } = {}) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maxItems)
    .map((item) => boundedText(item, maxLength))
    .filter(Boolean);
}

function loadStudioProfile(core = brandCore) {
  const adapter = Array.isArray(core?.adapters)
    ? core.adapters.find((item) => item?.appId === APP_ID)
    : null;
  if (
    core?.schemaVersion !== 1 ||
    core?.identity?.characterId !== "rcmb" ||
    !adapter ||
    adapter.enabled !== true ||
    !adapter.role ||
    !core.interactionStates ||
    typeof core.interactionStates !== "object"
  ) {
    throw new Error("RCMB Studio brand adapter is invalid or unavailable");
  }

  const defaultResponseLanguage = boundedText(adapter.defaultResponseLanguage, 24);
  const languagePolicy = boundedText(adapter.languagePolicy, 240);
  if (defaultResponseLanguage !== "isan" || !languagePolicy) {
    throw new Error("RCMB Studio brand adapter must define its Isan response language policy");
  }

  const interactionStates = {};
  for (const [name, value] of Object.entries(core.interactionStates)) {
    const stateName = boundedText(name, 32);
    const meaning = boundedText(value?.meaning, 180);
    const pose = boundedText(value?.pose, 32);
    if (stateName && meaning && pose) interactionStates[stateName] = Object.freeze({ meaning, pose });
  }
  if (!interactionStates.idle || !interactionStates.success || !interactionStates.processing) {
    throw new Error("RCMB Studio brand adapter is missing required interaction states");
  }

  return Object.freeze({
    coreId: boundedText(core.id, 80),
    coreVersion: boundedText(core.version, 32),
    coreStatus: boundedText(core.status, 24),
    characterId: boundedText(core.identity.characterId, 40),
    displayName: boundedText(core.identity.displayName, 40),
    appId: APP_ID,
    label: boundedText(adapter.label, 80),
    role: boundedText(adapter.role, 240),
    focus: Object.freeze(textList(adapter.focus, { maxItems: 8, maxLength: 100 })),
    priorities: Object.freeze(textList(adapter.priorities, { maxItems: 8, maxLength: 100 })),
    vocabulary: boundedText(adapter.vocabulary, 160),
    defaultResponseLanguage,
    languagePolicy,
    capabilities: Object.freeze(textList(adapter.capabilities, { maxItems: 12, maxLength: 48 })),
    restrictedActions: Object.freeze(textList(adapter.restrictedActions, { maxItems: 8, maxLength: 220 })),
    interactionStates: Object.freeze(interactionStates)
  });
}

const studioProfile = loadStudioProfile();

function getMascotBrandHealth() {
  return {
    ...studioProfile,
    focus: [...studioProfile.focus],
    priorities: [...studioProfile.priorities],
    capabilities: [...studioProfile.capabilities],
    restrictedActions: [...studioProfile.restrictedActions],
    interactionStates: Object.fromEntries(
      Object.entries(studioProfile.interactionStates).map(([name, value]) => [name, { ...value }])
    )
  };
}

function enrichMascotPayload(payload) {
  const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const inputContext = body.screenContext && typeof body.screenContext === "object" && !Array.isArray(body.screenContext)
    ? body.screenContext
    : {};
  const title = boundedText(inputContext.title, 80);
  const focus = boundedText(inputContext.focus, 300);
  const userFacts = textList(inputContext.facts, { maxItems: MAX_SCREEN_FACTS, maxLength: 220 });
  const trustedFacts = [
    `RCMB Brand Core ${studioProfile.coreVersion} (${studioProfile.coreStatus}); character ${studioProfile.displayName}.`,
    `${studioProfile.label} app adapter role: ${studioProfile.role}.`,
    `Studio focus: ${studioProfile.focus.join("; ")}.`,
    `Response priorities: ${studioProfile.priorities.join("; ")}. Vocabulary: ${studioProfile.vocabulary}.`,
    `RCMB default: ${studioProfile.defaultResponseLanguage}; ${studioProfile.languagePolicy}`,
    "A brand profile grants no tools, permissions, shell access, repository write access, or authority to execute actions.",
    ...studioProfile.restrictedActions
  ];

  return {
    ...body,
    // Product adapter is authoritative: old clients or direct callers cannot
    // switch the persistent Studio default through a request dialect field.
    dialect: studioProfile.defaultResponseLanguage,
    screenContext: {
      id: APP_ID,
      title: boundedText(`${studioProfile.label}${title ? ` / ${title}` : ""}`, 80),
      focus: boundedText(`${studioProfile.role}. ${studioProfile.vocabulary}.${focus ? ` ${focus}` : ""}`, 400),
      facts: [...trustedFacts, ...userFacts].slice(0, 12)
    }
  };
}

module.exports = {
  APP_ID,
  loadStudioProfile,
  getMascotBrandHealth,
  enrichMascotPayload
};
