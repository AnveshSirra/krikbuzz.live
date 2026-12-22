import { describe, expect, it } from "vitest";
import { hashPassword, isValidPassword, verifyPassword } from "./passwords.js";

describe("password helpers", () => {
  it("stores a one-way hash that verifies the original password", async () => {
    const password = "test-password-123";
    const hash = await hashPassword(password);

    expect(hash).not.toBe(password);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword("different-password", hash)).toBe(false);
  });

  it("rejects passwords that are too short or exceed bcrypt's byte limit", () => {
    expect(isValidPassword("short")).toBe(false);
    expect(isValidPassword("a".repeat(73))).toBe(false);
    expect(isValidPassword("valid-password-123")).toBe(true);
  });
});
