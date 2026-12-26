import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
const envResult = dotenv.config({ path: envPath, quiet: true });

if (envResult.error && (envResult.error as NodeJS.ErrnoException).code !== "ENOENT") {
  throw new Error("Unable to load the project .env file.");
}

export function getDatabaseUrl(): string {
  const value = process.env.DATABASE_URL;

  if (!value) {
    throw new Error("DATABASE_URL is required in the project .env file or process environment.");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  if (
    (url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
    url.searchParams.get("sslmode") !== "require"
  ) {
    throw new Error("DATABASE_URL must use PostgreSQL with sslmode=require.");
  }

  return value;
}

export function getJwtSecret(): string {
  const value = process.env.JWT_SECRET;

  if (!value) {
    throw new Error("JWT_SECRET is required in the project .env file or process environment.");
  }

  if (Buffer.byteLength(value, "utf8") < 32) {
    throw new Error("JWT_SECRET must be at least 32 bytes long.");
  }

  return value;
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export function getGeminiApiKey(): string | undefined {
  const value = process.env.GEMINI_API_KEY?.trim();
  return value ? value : undefined;
}

export function getGeminiModel(): string {
  const value = process.env.GEMINI_MODEL?.trim();
  return value ? value : DEFAULT_GEMINI_MODEL;
}

export function getRedisUrl(): string | undefined {
  const value = process.env.REDIS_URL?.trim();
  return value ? value : undefined;
}

export function getSimulatorIntervalMs(): number {
  const raw = process.env.SIMULATOR_INTERVAL_MS?.trim();
  if (!raw) {
    return 4_000;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 500 || value > 300_000) {
    throw new Error("SIMULATOR_INTERVAL_MS must be an integer between 500 and 300000.");
  }
  return value;
}

export function isSimulatorEnabled(): boolean {
  const raw = process.env.SIMULATOR_ENABLED?.trim().toLowerCase();
  if (!raw) {
    return true;
  }
  return raw !== "false" && raw !== "0" && raw !== "off";
}

export function shouldResetDemoOnStart(): boolean {
  const raw = process.env.SIMULATOR_RESET_DEMO_ON_START?.trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "on";
}

export function assertRuntimeConfig(): void {
  getDatabaseUrl();
  getJwtSecret();
}
