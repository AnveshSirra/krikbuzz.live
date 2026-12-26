import express, {
  type ErrorRequestHandler,
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import authRouter from "./routes/auth.js";
import type { ChatModerator } from "./chat/moderation.js";
import type { RateLimiter } from "./chat/rateLimiter.js";
import { createChatRouter } from "./routes/chat.js";
import {
  createMatchesRouter,
  type InningsSummaryHandler,
  type MatchQuestionHandler,
  type MatchSimulation,
} from "./routes/matches.js";
import { getErrorCode, getSafeErrorMessage, HttpError } from "./http/errors.js";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
];

function getAllowedOrigins(): Set<string> {
  const configured = (process.env.CORS_ORIGINS ?? process.env.WEB_ORIGIN ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]);
}

function isAllowedOrigin(origin: string, allowedOrigins: Set<string>): boolean {
  if (allowedOrigins.has(origin)) {
    return true;
  }
  try {
    const url = new URL(origin);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export function createApp(options: {
  simulateBall?: MatchSimulation;
  chatRateLimiter?: RateLimiter;
  moderateChatMessage?: ChatModerator;
  askMatch?: MatchQuestionHandler;
  askRateLimiter?: RateLimiter;
  inningsSummary?: InningsSummaryHandler;
} = {}): Express {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.disable("x-powered-by");
  app.use((request: Request, response: Response, next: NextFunction) => {
    const origin = request.header("origin");
    if (origin && isAllowedOrigin(origin, allowedOrigins)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      response.setHeader("Access-Control-Max-Age", "86400");
    }

    if (request.method === "OPTIONS") {
      response.status(204).end();
      return;
    }

    next();
  });
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.use("/api", authRouter);
  app.use("/api", createChatRouter(options.chatRateLimiter, options.moderateChatMessage));
  app.use("/api", createMatchesRouter(options.simulateBall, {
    askMatch: options.askMatch,
    askRateLimiter: options.askRateLimiter,
    inningsSummary: options.inningsSummary,
  }));
  app.use((_request, response) => {
    response.status(404).json({ error: "Not found." });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    if (error instanceof HttpError) {
      response.status(error.status).json({ error: error.message });
      return;
    }

    const errorType =
      typeof error === "object" && error !== null && "type" in error && typeof error.type === "string"
        ? error.type
        : undefined;
    if (errorType === "entity.parse.failed") {
      response.status(400).json({ error: "Request body must contain valid JSON." });
      return;
    }

    const code = getErrorCode(error);
    if (code === "23505") {
      response.status(409).json({ error: "A record with these values already exists." });
      return;
    }
    if (code === "23503") {
      response.status(409).json({ error: "The requested record is related to existing data." });
      return;
    }
    if (code === "23514" || code === "22P02") {
      response.status(400).json({ error: "The request contains invalid data." });
      return;
    }

    console.error("Unhandled API error.", {
      code: code ?? "unknown",
      message: getSafeErrorMessage(error),
    });
    response.status(500).json({ error: "Internal server error." });
  };
  app.use(errorHandler);

  return app;
}


