import express, {
  type ErrorRequestHandler,
  type Express,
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

export function createApp(options: {
  simulateBall?: MatchSimulation;
  chatRateLimiter?: RateLimiter;
  moderateChatMessage?: ChatModerator;
  askMatch?: MatchQuestionHandler;
  askRateLimiter?: RateLimiter;
  inningsSummary?: InningsSummaryHandler;
} = {}): Express {
  const app = express();

  app.disable("x-powered-by");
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


