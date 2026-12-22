import { Pool } from "pg";
import { getDatabaseUrl } from "../config/env.js";
import { getErrorCode } from "../http/errors.js";

export const pool = new Pool({
  connectionString: getDatabaseUrl(),
  ssl: { rejectUnauthorized: true },
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (error) => {
  console.error("Unexpected idle PostgreSQL client error.", {
    code: getErrorCode(error) ?? "unknown",
  });
});
