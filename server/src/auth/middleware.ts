import type { NextFunction, Request, Response } from "express";
import { InvalidTokenError, verifyAccessToken, type UserRole } from "./tokens.js";

export function authenticate(request: Request, response: Response, next: NextFunction): void {
  const authorization = request.get("authorization");
  const parts = authorization?.trim().split(/\s+/) ?? [];

  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer" || !parts[1]) {
    response.status(401).json({ error: "Authentication required." });
    return;
  }

  try {
    request.authUser = verifyAccessToken(parts[1]);
    next();
  } catch (error) {
    if (error instanceof InvalidTokenError) {
      response.status(401).json({ error: "Invalid or expired bearer token." });
      return;
    }

    next(error);
  }
}

export function optionalAuthenticate(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  const authorization = request.get("authorization");
  const parts = authorization?.trim().split(/\s+/) ?? [];

  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer" || !parts[1]) {
    next();
    return;
  }

  try {
    request.authUser = verifyAccessToken(parts[1]);
  } catch (error) {
    if (!(error instanceof InvalidTokenError)) {
      next(error);
      return;
    }
  }

  next();
}

export function requireRole(role: UserRole) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!request.authUser) {
      response.status(401).json({ error: "Authentication required." });
      return;
    }

    if (request.authUser.role !== role) {
      response.status(403).json({ error: "Forbidden." });
      return;
    }

    next();
  };
}

export function requireAnyRole(...roles: UserRole[]) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!request.authUser) {
      response.status(401).json({ error: "Authentication required." });
      return;
    }

    if (!roles.includes(request.authUser.role)) {
      response.status(403).json({ error: "Forbidden." });
      return;
    }

    next();
  };
}
