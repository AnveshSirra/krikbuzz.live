import type { AuthenticatedUser } from "../auth/tokens.js";

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

export {};
