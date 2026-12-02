"use strict";

const { Pool } = require("pg");

let pool;

function getPool() {
  if (!process.env.DATABASE_URL) {
    const error = new Error("database_not_configured");
    error.statusCode = 503;
    throw error;
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
      statement_timeout: 8000,
      query_timeout: 9000,
      ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true }
    });
    pool.on("error", (error) => {
      // Do not log connection strings, query values, or customer data.
      console.error("postgres_pool_error", error.code || "unknown");
    });
  }
  return pool;
}

module.exports = { getPool };
