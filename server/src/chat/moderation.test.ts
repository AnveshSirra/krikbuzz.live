import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GEMINI_MODEL } from "../config/env.js";
import { getModerationReason, moderateChatMessage } from "./moderation.js";
import { ChatRateLimiter } from "./rateLimiter.js";

const originalGeminiApiKey = process.env.GEMINI_API_KEY;
const originalGeminiModel = process.env.GEMINI_MODEL;

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function geminiJsonResponse(text: string, finishReason = "STOP"): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason,
          content: {
            parts: [{ text }],
          },
        },
      ],
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

describe("chat moderation", () => {
  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.CHAT_BANNED_WORDS;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.CHAT_BANNED_WORDS;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  afterAll(() => {
    restoreEnv("GEMINI_API_KEY", originalGeminiApiKey);
    restoreEnv("GEMINI_MODEL", originalGeminiModel);
  });

  it("blocks configured profanity without matching parts of ordinary words", () => {
    expect(getModerationReason("That was a great shot!", ["badword"])).toBeUndefined();
    expect(getModerationReason("A badword was posted.", ["badword"])).toBe(
      "Message contains language that is not allowed.",
    );
    expect(getModerationReason("Scunthorpe is a place.", ["cunt"])).toBeUndefined();
  });

  it("allows normal cricket cheers while blocking excessive repeated characters and suspicious links", () => {
    expect(getModerationReason("YESSSSS! What a shot!")).toBeUndefined();
    expect(getModerationReason("Wooooow, six!!")).toBeUndefined();
    expect(getModerationReason("NOOOOOO!")).toBeUndefined();
    expect(getModerationReason("goooooooo Tigers!")).toBe(
      "Message contains excessive repeated characters.",
    );
    expect(getModerationReason("See https://bit.ly/example")).toBe(
      "Message contains a suspicious link.",
    );
    expect(getModerationReason("See https://www.bit.ly/example")).toBe(
      "Message contains a suspicious link.",
    );
    expect(getModerationReason("See https://127.0.0.1/spam")).toBe(
      "Message contains a suspicious link.",
    );
    expect(getModerationReason("Great innings from the opener!")).toBeUndefined();
  });

  it("uses the configured banned word list", () => {
    process.env.CHAT_BANNED_WORDS = "rude,unacceptable";
    expect(getModerationReason("That was rude.")).toBe(
      "Message contains language that is not allowed.",
    );
    expect(getModerationReason("That was profanity.")).toBeUndefined();
  });

  it("blocks locally without calling Gemini when GEMINI_API_KEY is unset and falls back for clean messages", async () => {
    const fetchMock = vi.fn();

    const blocked = await moderateChatMessage("That was shit.", { fetchImpl: fetchMock });
    expect(blocked).toEqual({
      reason: "Message contains language that is not allowed.",
      source: "local",
    });

    const allowed = await moderateChatMessage("What a cover drive!", { fetchImpl: fetchMock });
    expect(allowed).toEqual({
      reason: undefined,
      source: "fallback",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks banned words, repeated-character flooding, and shortened links before calling Gemini", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>();

    expect(await moderateChatMessage("That was shit.", { fetchImpl: fetchMock })).toEqual({
      reason: "Message contains language that is not allowed.",
      source: "local",
    });
    expect(await moderateChatMessage("goooooooooooooo Tigers!", { fetchImpl: fetchMock })).toEqual({
      reason: "Message contains excessive repeated characters.",
      source: "local",
    });
    expect(await moderateChatMessage("Free tickets at https://bit.ly/example", { fetchImpl: fetchMock })).toEqual({
      reason: "Message contains a suspicious link.",
      source: "local",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the default Gemini model and x-goog-api-key header to allow or block messages", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(geminiJsonResponse('{"blocked":false,"reason":""}'))
      .mockResolvedValueOnce(
        geminiJsonResponse('{"blocked":true,"reason":"Abusive language directed at another fan."}'),
      );

    const allowed = await moderateChatMessage("Brilliant yorker!", { fetchImpl: fetchMock });
    expect(allowed).toEqual({ reason: undefined, source: "gemini" });

    const blocked = await moderateChatMessage("You are worthless, get lost", { fetchImpl: fetchMock });
    expect(blocked).toEqual({
      reason: "Abusive language directed at another fan.",
      source: "gemini",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_GEMINI_MODEL)}:generateContent`,
    );
    expect(String(url)).not.toContain("test-key");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "x-goog-api-key": "test-key",
    });
  });

  it("uses GEMINI_MODEL when configured and handles safety blocks", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-custom-test-model";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const result = await moderateChatMessage("Abusive message", { fetchImpl: fetchMock });
    expect(result).toEqual({
      reason: "Message violates chat moderation guidelines.",
      source: "gemini",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      "/models/gemini-custom-test-model:generateContent",
    );
  });

  it("handles candidate SAFETY blocks and caps overly long block reasons", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(geminiJsonResponse("", "SAFETY"))
      .mockResolvedValueOnce(
        geminiJsonResponse(JSON.stringify({ blocked: true, reason: "x".repeat(500) })),
      );

    expect(await moderateChatMessage("Abusive message", { fetchImpl: fetchMock })).toEqual({
      reason: "Message violates chat moderation guidelines.",
      source: "gemini",
    });

    const longReason = await moderateChatMessage("Abusive message", { fetchImpl: fetchMock });
    expect(longReason.source).toBe("gemini");
    expect(longReason.reason).toHaveLength(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back gracefully for clean messages when Gemini returns a fenced JSON block or invalid payload", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(geminiJsonResponse('```json\n{"blocked":true,"reason":"Harassment"}\n```'))
      .mockResolvedValueOnce(geminiJsonResponse("not valid json"));

    expect(await moderateChatMessage("Mean comment", { fetchImpl: fetchMock })).toEqual({
      reason: "Harassment",
      source: "gemini",
    });
    expect(await moderateChatMessage("Brilliant bowling spell!", { fetchImpl: fetchMock })).toEqual({
      reason: undefined,
      source: "fallback",
    });
  });

  it("falls back gracefully for clean messages when Gemini errors or receives an invalid model", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "nonexistent-model";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("model not found", { status: 404 }))
      .mockRejectedValueOnce(new Error("network down"));

    expect(await moderateChatMessage("Good line and length!", { fetchImpl: fetchMock })).toEqual({
      reason: undefined,
      source: "fallback",
    });
    expect(await moderateChatMessage("Close LBW shout!", { fetchImpl: fetchMock })).toEqual({
      reason: undefined,
      source: "fallback",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts and falls back gracefully for clean messages when Gemini times out", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>((_url, init) => (
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        });
      })
    ));

    const result = await moderateChatMessage("Nice fielding!", {
      fetchImpl: fetchMock,
      timeoutMs: 25,
    });
    expect(result).toEqual({
      reason: undefined,
      source: "fallback",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("ChatRateLimiter", () => {
  it("limits each user and match independently within a sliding window", () => {
    let now = 1_000;
    const limiter = new ChatRateLimiter({
      maximumMessages: 2,
      windowMs: 10_000,
      now: () => now,
    });

    expect(limiter.consume("user-1", "match-1").allowed).toBe(true);
    expect(limiter.consume("user-1", "match-1").allowed).toBe(true);
    expect(limiter.consume("user-1", "match-1")).toEqual({
      allowed: false,
      retryAfterMs: 10_000,
    });
    expect(limiter.consume("user-2", "match-1").allowed).toBe(true);
    expect(limiter.consume("user-1", "match-2").allowed).toBe(true);

    now += 10_001;
    expect(limiter.consume("user-1", "match-1").allowed).toBe(true);
    limiter.reset();
    expect(limiter.consume("user-1", "match-1").allowed).toBe(true);
  });
});
