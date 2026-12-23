"use strict";

// Migration hygiene gate: filenames must start at 0001, increment by one,
// match the documented naming pattern, and contain non-empty SQL. It does not
// apply migrations (Supabase CLI owns execution); it prevents gaps and typos.

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const dir = path.join(ROOT, "migrations");

const failures = [];
if (!fs.existsSync(dir)) {
  failures.push("migrations/ directory is missing");
} else {
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  files.forEach((name, index) => {
    const expectedNumber = index + 1;
    const match = /^(\d{4})_[a-z0-9][a-z0-9_-]*\.sql$/.exec(name);
    if (!match) {
      failures.push(`${name}: name must be NNNN_snake_description.sql`);
      return;
    }
    const number = Number(match[1]);
    if (number !== expectedNumber) {
      failures.push(`${name}: expected sequence number ${String(expectedNumber).padStart(4, "0")}`);
    }
    const sql = fs.readFileSync(path.join(dir, name), "utf8").trim();
    if (sql.length < 16) failures.push(`${name}: SQL content is too small/empty`);
  });
  if (files.length === 0) failures.push("migrations/ contains no .sql files");
}

if (failures.length) {
  console.error("Migration check failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log("Migration check: OK");
