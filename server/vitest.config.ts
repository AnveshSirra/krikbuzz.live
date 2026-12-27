import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      DATABASE_URL: "postgresql://test:test@localhost:5432/test?sslmode=require",
      JWT_SECRET: "test-only-secret-at-least-32-characters",
    },
  },
});
