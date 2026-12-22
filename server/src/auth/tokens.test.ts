import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { InvalidTokenError, issueAccessToken, verifyAccessToken } from "./tokens.js";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "fan@example.test",
  role: "fan" as const,
};

let originalSecret: string | undefined;

beforeEach(() => {
  originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
});

afterEach(() => {
  if (originalSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalSecret;
  }
});

describe("access tokens", () => {
  it("round-trips the authenticated user identity", () => {
    const token = issueAccessToken(user);

    expect(verifyAccessToken(token)).toEqual(user);
  });

  it("rejects malformed or tampered tokens", () => {
    const token = issueAccessToken(user);

    expect(() => verifyAccessToken("not-a-token")).toThrow(InvalidTokenError);
    expect(() => verifyAccessToken(`${token.slice(0, -1)}x`)).toThrow(InvalidTokenError);
  });

  it("reports a missing JWT secret clearly", () => {
    delete process.env.JWT_SECRET;

    expect(() => issueAccessToken(user)).toThrow("JWT_SECRET is required");
  });
});
