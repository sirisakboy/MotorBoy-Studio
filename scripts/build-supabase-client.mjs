import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  absWorkingDir: ROOT,
  entryPoints: ["src/supabase-browser-client.js"],
  outfile: "assets/supabase-client.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2020",
  charset: "utf8",
  minify: true,
  banner: {
    js: "// Generated Supabase browser SDK bridge; public key only, no service-role credentials.\n"
  }
});

console.log("Built assets/supabase-client.js");
