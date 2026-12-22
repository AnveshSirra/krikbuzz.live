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

  it("accepts eight characters and rejects shorter passwords or values over 72 UTF-8 bytes", () => {
    expect(isValidPassword("1234567")).toBe(false);
    expect(isValidPassword("12345678")).toBe(true);
    expect(isValidPassword("a".repeat(73))).toBe(false);
    expect(isValidPassword("😀".repeat(18))).toBe(true);
    expect(isValidPassword("😀".repeat(19))).toBe(false);
    expect(isValidPassword("valid-password-123")).toBe(true);
  });
});
