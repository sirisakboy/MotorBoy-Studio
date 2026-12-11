import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "node_modules/**/*", "assets/**/*", "core/**/*", "api/**/*", "tests/**/*", "scripts/**/*", "server.js", "sw.js"]
  },
  firebaseRulesPlugin.configs["flat/recommended"]
];
