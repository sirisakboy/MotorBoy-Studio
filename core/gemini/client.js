"use strict";

let genaiModulePromise = null;

async function loadGenAI() {
  if (!genaiModulePromise) {
    genaiModulePromise = import("@google/genai");
  }
  return genaiModulePromise;
}

function getApiKey() {
  return String(process.env.GEMINI_API_KEY || "").trim();
}

async function getGeminiClient() {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  const { GoogleGenAI } = await loadGenAI();
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}

async function getTtsGeminiClient() {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  const { GoogleGenAI } = await loadGenAI();
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}

const MODELS = Object.freeze({
  TEXT: "gemini-4-hydrogen",
  TRANSCRIBE: "gemini-3.5-transcribe",
  TTS: "gemini-3.8-flash-lite-tts"
});

module.exports = {
  MODELS,
  getApiKey,
  getGeminiClient,
  getTtsGeminiClient,
  loadGenAI
};
