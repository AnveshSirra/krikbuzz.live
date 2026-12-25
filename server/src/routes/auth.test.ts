import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../auth/passwords.js";
import { issueAccessToken, verifyAccessToken } from "../auth/tokens.js";

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
}));

vi.mock("../db/pool.js", () => ({
  pool: { query: queryMock },
}));

import { createApp } from "../app.js";

const previousJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

let server: Server;
let baseUrl: string;
const simulateBall = vi.fn(async () => ({
  ball: {
    id: "00000000-0000-4000-8000-000000000003",
    seq: 1,
    match_id: "demo",
    innings: 1,
    over_number: 1,
    ball_in_over: 1,
    runs_off_bat: 1,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: null,
    non_striker: null,
    bowler: null,
    commentary: "Played for 1.",
    created_at: new Date("2026-01-01T00:00:00.000Z"),
  },
  scorecard: { runs: 1, wickets: 0, legalBalls: 1, overs: "0.1", runRate: 6 },
}));

beforeAll(async () => {
  server = createApp({ simulateBall }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(() => {
  queryMock.mockReset();
  simulateBall.mockClear();
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  if (previousJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = previousJwtSecret;
  }
});

describe("M1 auth routes and RBAC", () => {
  it("POST /api/auth/signup validates inputs with 400", async () => {
    for (const payload of [
      {},
      { name: "  ", email: "fan@example.test", password: "password123" },
      { name: "Fan", email: "not-an-email", password: "password123" },
      { name: "Fan", email: "fan@example.test", password: "short" },
      { name: "Fan", email: "fan@example.test", password: "a".repeat(73) },
    ]) {
      const response = await fetch(`${baseUrl}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(400);
    }

    expect(queryMock).not.toHaveBeenCalled();
  });

  it("POST /api/auth/signup hashes password with bcrypt, forces role 'fan', and omits password_hash", async () => {
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    queryMock.mockResolvedValueOnce({
      rows: [{
        id: "00000000-0000-4000-8000-000000000010",
        name: "A Fan",
        email: "fan@example.test",
        role: "fan",
        created_at: createdAt,
      }],
    });

    const response = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "  A Fan  ",
        email: "  FAN@Example.Test ",
        password: "strong-password-123",
        role: "admin", // Must be ignored server-side.
      }),
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      token: string;
      user: Record<string, unknown>;
    };
    expect(body.user).toEqual({
      id: "00000000-0000-4000-8000-000000000010",
      name: "A Fan",
      email: "fan@example.test",
      role: "fan",
      created_at: createdAt.toISOString(),
    });
    expect(body.user).not.toHaveProperty("password_hash");
    expect(verifyAccessToken(body.token)).toEqual({
      id: "00000000-0000-4000-8000-000000000010",
      email: "fan@example.test",
      role: "fan",
    });

    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/VALUES \(\$1, \$2, \$3, 'fan'\)/);
    expect(sql).not.toMatch(/RETURNING[\s\S]*password_hash/i);
    expect(params[0]).toBe("A Fan");
    expect(params[1]).toBe("fan@example.test");
    expect(typeof params[2]).toBe("string");
    expect(String(params[2])).toMatch(/^\$2[aby]\$12\$/);
    expect(params[2]).not.toBe("strong-password-123");
  });

  it("POST /api/auth/signup rejects duplicate emails with 409", async () => {
    queryMock.mockRejectedValueOnce(Object.assign(new Error("duplicate key"), { code: "23505" }));

    const response = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Existing Fan",
        email: "fan@example.test",
        password: "strong-password-123",
      }),
    });

    expect(response.status).toBe(409);
  });

  it("POST /api/auth/login returns { token, user } without password_hash and rejects invalid credentials with 401", async () => {
    const password = "correct-password-123";
    const passwordHash = await hashPassword(password);
    const createdAt = new Date("2026-01-01T00:00:00.000Z");

    queryMock.mockResolvedValueOnce({
      rows: [{
        id: "00000000-0000-4000-8000-000000000011",
        name: "Fan User",
        email: "fan@example.test",
        role: "fan",
        created_at: createdAt,
        password_hash: passwordHash,
      }],
    });

    const okResponse = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "FAN@example.test", password }),
    });
    expect(okResponse.status).toBe(200);
    const okBody = (await okResponse.json()) as {
      token: string;
      user: Record<string, unknown>;
    };
    expect(okBody.user).not.toHaveProperty("password_hash");
    expect(okBody.user.role).toBe("fan");
    expect(verifyAccessToken(okBody.token)).toEqual({
      id: "00000000-0000-4000-8000-000000000011",
      email: "fan@example.test",
      role: "fan",
    });

    // Wrong password -> 401
    queryMock.mockResolvedValueOnce({
      rows: [{
        id: "00000000-0000-4000-8000-000000000011",
        name: "Fan User",
        email: "fan@example.test",
        role: "fan",
        created_at: createdAt,
        password_hash: passwordHash,
      }],
    });
    const wrongPassResponse = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "fan@example.test", password: "wrong-password" }),
    });
    expect(wrongPassResponse.status).toBe(401);

    // Unknown email -> 401
    queryMock.mockResolvedValueOnce({ rows: [] });
    const unknownEmailResponse = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.test", password }),
    });
    expect(unknownEmailResponse.status).toBe(401);
  });

  it("enforces 401 for missing/invalid bearer tokens and 403 for non-admins on simulate", async () => {
    const missingToken = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: "POST" });
    expect(missingToken.status).toBe(401);

    const badToken = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: { Authorization: "Bearer not-a-valid-jwt" },
    });
    expect(badToken.status).toBe(401);

    const fanToken = issueAccessToken({
      id: "00000000-0000-4000-8000-000000000020",
      email: "fan@example.test",
      role: "fan",
    });
    const modToken = issueAccessToken({
      id: "00000000-0000-4000-8000-000000000021",
      email: "mod@example.test",
      role: "moderator",
    });
    const adminToken = issueAccessToken({
      id: "00000000-0000-4000-8000-000000000022",
      email: "admin@example.test",
      role: "admin",
    });

    expect(
      (await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${fanToken}` },
      })).status,
    ).toBe(403);

    expect(
      (await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${modToken}` },
      })).status,
    ).toBe(403);

    expect(simulateBall).not.toHaveBeenCalled();

    const adminResponse = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminResponse.status).toBe(201);
    expect(simulateBall).toHaveBeenCalledOnce();
  });
});
