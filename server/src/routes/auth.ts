import { Router } from "express";
import { hashPassword, isSupportedPasswordForLogin, isValidPassword, verifyPassword } from "../auth/passwords.js";
import { issueAccessToken, type UserRole } from "../auth/tokens.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../http/errors.js";

interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: Date;
}

interface LoginUser extends PublicUser {
  password_hash: string;
}

const router = Router();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidEmail(email: string): boolean {
  return email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

router.post("/auth/signup", async (request, response) => {
  if (!isRecord(request.body)) {
    throw new HttpError(400, "A JSON request body is required.");
  }

  const { name, email, password } = request.body;

  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 120) {
    throw new HttpError(400, "Name must be between 1 and 120 characters.");
  }

  if (typeof email !== "string" || !isValidEmail(email.trim())) {
    throw new HttpError(400, "A valid email address is required.");
  }

  if (typeof password !== "string" || !isValidPassword(password)) {
    throw new HttpError(400, "Password must be at least 8 characters and no more than 72 UTF-8 bytes.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const result = await pool.query<PublicUser>(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'fan')
     RETURNING id, name, email, role, created_at`,
    [name.trim(), normalizedEmail, passwordHash],
  );
  const user = result.rows[0];

  if (!user) {
    throw new Error("User signup did not return the created user.");
  }

  response.status(201).json({
    user,
    token: issueAccessToken({ id: user.id, email: user.email, role: user.role }),
  });
});

router.post("/auth/login", async (request, response) => {
  if (!isRecord(request.body)) {
    throw new HttpError(400, "A JSON request body is required.");
  }

  const { email, password } = request.body;

  if (typeof email !== "string" || !isValidEmail(email.trim()) || typeof password !== "string") {
    throw new HttpError(400, "A valid email address and password are required.");
  }

  if (!isSupportedPasswordForLogin(password)) {
    throw new HttpError(400, "Password must be no more than 72 UTF-8 bytes.");
  }

  const result = await pool.query<LoginUser>(
    `SELECT id, name, email, role, created_at, password_hash
     FROM users
     WHERE email = $1`,
    [email.trim().toLowerCase()],
  );
  const user = result.rows[0];
  const passwordMatches = user ? await verifyPassword(password, user.password_hash) : false;

  if (!user || !passwordMatches) {
    throw new HttpError(401, "Invalid email or password.");
  }

  const { password_hash: _passwordHash, ...publicUser } = user;
  response.status(200).json({
    user: publicUser,
    token: issueAccessToken({ id: user.id, email: user.email, role: user.role }),
  });
});

export default router;
