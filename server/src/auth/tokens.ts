import jwt, { type JwtPayload } from "jsonwebtoken";
import { getJwtSecret } from "../config/env.js";

export type UserRole = "fan" | "admin" | "moderator";

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

export class InvalidTokenError extends Error {
  constructor() {
    super("Invalid or expired token.");
    this.name = "InvalidTokenError";
  }
}

export function issueAccessToken(user: AuthenticatedUser): string {
  return jwt.sign(
    { email: user.email, role: user.role },
    getJwtSecret(),
    {
      algorithm: "HS256",
      subject: user.id,
      expiresIn: "1h",
    },
  );
}

export function verifyAccessToken(token: string): AuthenticatedUser {
  let payload: string | JwtPayload;

  try {
    payload = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      throw new InvalidTokenError();
    }

    throw error;
  }

  if (
    typeof payload !== "object" ||
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    (payload.role !== "fan" && payload.role !== "admin" && payload.role !== "moderator")
  ) {
    throw new InvalidTokenError();
  }

  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
  };
}
