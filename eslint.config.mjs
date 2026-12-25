import js from "@eslint/js";
import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

const browserGlobals = {
  window: "readonly",
  document: "readonly",
  navigator: "readonly",
  location: "readonly",
  localStorage: "readonly",
  sessionStorage: "readonly",
  fetch: "readonly",
  Image: "readonly",
  Blob: "readonly",
  File: "readonly",
  FileReader: "readonly",
  FormData: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  Event: "readonly",
  CustomEvent: "readonly",
  HTMLElement: "readonly",
  requestAnimationFrame: "readonly",
  cancelAnimationFrame: "readonly",
  importScripts: "readonly",
  self: "readonly",
  caches: "readonly",
  clients: "readonly"
};

const nodeGlobals = {
  process: "readonly",
  Buffer: "readonly",
  require: "readonly",
  module: "readonly",
  exports: "readonly",
  __dirname: "readonly",
  __filename: "readonly",
  globalThis: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  setImmediate: "readonly",
  console: "readonly",
  crypto: "readonly"
};

export default [
  {
    ignores: [
      "dist/**/*",
      "node_modules/**/*",
      "assets/pyodide/**/*",
      "vendor/**/*",
      "assets/firebase-cloud.js",
      "src/firebase-cloud.js",
      "assets/kline-client.js",
      "assets/supabase-client.js",
      "src/kline-client.js",
      "core/mascot/chat-backend.cjs",
      "assets/mascot-offline.js"
    ]
  },
  {
    files: ["**/*.js", "**/*.cjs", "**/*.mjs"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...nodeGlobals, ...browserGlobals }
    },
    rules: {
      // Baseline policy: errors block CI; warnings are tracked and tightened later.
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-undef": "off",
      "no-console": "off",
      "prefer-const": "warn",
      "no-dupe-keys": "error",
      "no-unreachable": "error",
      "use-isnan": "error",
      "valid-typeof": "error"
    }
  },
  firebaseRulesPlugin.configs["flat/recommended"]
];
