import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateBallCommentary,
  isAiCommentaryEnabled,
  MAX_COMMENTARY_LENGTH,
  sanitizeCommentary,
  scheduleBallCommentary,
  type CommentaryBallInput,
} from "./commentary.js";

const originalGeminiApiKey = process.env.GEMINI_API_KEY;
const originalGeminiModel = process.env.GEMINI_MODEL;
const originalEnableAiCommentary = process.env.ENABLE_AI_COMMENTARY;

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function makeBall(overrides: Partial<CommentaryBallInput> = {}): CommentaryBallInput {
  return {
    id: "00000000-0000-4000-8000-000000000099",
    seq: 7,
    innings: 1,
    over_number: 2,
    ball_in_over: 3,
    runs_off_bat: 4,
    extras: 0,
    is_legal: true,
    wicket_type: null,
    dismissed_player: null,
    striker: "Arjun Rao",
    non_striker: "Kabir Sen",
    bowler: "Dev Malhotra",
    ...overrides,
  };
}

function makeGeminiResponse(text: string): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason: "STOP",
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

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
}

describe("ball commentary", () => {
  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.ENABLE_AI_COMMENTARY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.ENABLE_AI_COMMENTARY;
  });

  afterAll(() => {
    restoreEnv("GEMINI_API_KEY", originalGeminiApiKey);
    restoreEnv("GEMINI_MODEL", originalGeminiModel);
    restoreEnv("ENABLE_AI_COMMENTARY", originalEnableAiCommentary);
  });

  it("defaults ENABLE_AI_COMMENTARY to true and honors explicit false values", () => {
    expect(isAiCommentaryEnabled()).toBe(true);
    process.env.ENABLE_AI_COMMENTARY = "true";
    expect(isAiCommentaryEnabled()).toBe(true);
    process.env.ENABLE_AI_COMMENTARY = "1";
    expect(isAiCommentaryEnabled()).toBe(true);
    process.env.ENABLE_AI_COMMENTARY = "false";
    expect(isAiCommentaryEnabled()).toBe(false);
    process.env.ENABLE_AI_COMMENTARY = "0";
    expect(isAiCommentaryEnabled()).toBe(false);
    process.env.ENABLE_AI_COMMENTARY = "off";
    expect(isAiCommentaryEnabled()).toBe(false);
  });

  it("sanitizes multiline output, removes surrounding quotes, and caps length at 200 chars", () => {
    expect(sanitizeCommentary('  "Cracked\nthrough\t\textra cover\r\nfor four!"  '))
      .toBe("Cracked through extra cover for four!");
    expect(sanitizeCommentary("   \n\t  ")).toBeNull();

    const longLine = "Great shot ".repeat(30);
    const sanitized = sanitizeCommentary(longLine);
    expect(sanitized).not.toBeNull();
    expect(sanitized!.length).toBeLessThanOrEqual(MAX_COMMENTARY_LENGTH);
    expect(sanitized).not.toMatch(/[\r\n\t]/);
  });

  it("returns null without calling fetch when disabled or when GEMINI_API_KEY is unset", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    expect(await generateBallCommentary(makeBall(), { fetchImpl: fetchMock })).toBeNull();

    process.env.GEMINI_API_KEY = "test-key";
    process.env.ENABLE_AI_COMMENTARY = "false";
    expect(await generateBallCommentary(makeBall(), { fetchImpl: fetchMock })).toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends only ball fields to Gemini and returns sanitized single-line commentary", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(makeGeminiResponse("  Rao threads\nDev Malhotra through cover for four!  "));

    const ballWithExtra = Object.assign(makeBall(), {
      secretNote: "DO_NOT_SEND_THIS",
      commentary: "Played for 4.",
    });

    const text = await generateBallCommentary(ballWithExtra, { fetchImpl: fetchMock });

    expect(text).toBe("Rao threads Dev Malhotra through cover for four!");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0]!;
    const bodyString = String(init?.body);
    expect(bodyString).not.toContain("DO_NOT_SEND_THIS");
    expect(bodyString).not.toContain("Played for 4.");
    expect(bodyString).not.toContain(ballWithExtra.id);
    expect(bodyString).toContain("Arjun Rao");
    expect(bodyString).toContain("Dev Malhotra");
    expect(bodyString).toContain("runs_off_bat");
  });

  it("returns null gracefully on 429, invalid model, network error, timeout, and empty response", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValueOnce(makeGeminiResponse("   "))
      .mockImplementationOnce((_url, init) => (
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const error = new Error("Aborted");
            error.name = "AbortError";
            reject(error);
          });
        })
      ));

    const ball = makeBall();
    expect(await generateBallCommentary(ball, { fetchImpl: fetchMock })).toBeNull();
    expect(await generateBallCommentary(ball, { fetchImpl: fetchMock, model: "bad-model" })).toBeNull();
    expect(await generateBallCommentary(ball, { fetchImpl: fetchMock })).toBeNull();
    expect(await generateBallCommentary(ball, { fetchImpl: fetchMock })).toBeNull();
    expect(await generateBallCommentary(ball, { fetchImpl: fetchMock, timeoutMs: 25 })).toBeNull();
  });

  it("scheduleBallCommentary persists then publishes without blocking the caller", async () => {
    const ball = makeBall();
    const events: string[] = [];
    let releaseGenerate!: (value: string | null) => void;
    const generateCommentary = vi.fn(
      () => new Promise<string | null>((resolve) => {
        releaseGenerate = resolve;
      }),
    );
    const query = vi.fn(async (sql: string, values: unknown[]) => {
      events.push("db_update");
      expect(sql).toBe("UPDATE deliveries SET commentary = $2 WHERE id = $1");
      expect(values).toEqual([ball.id, "Crunched through the covers for four!"]);
      return { rowCount: 1 };
    });
    const publishCommentary = vi.fn((matchId, publicMatchId, update) => {
      events.push("publish");
      expect(matchId).toBe("00000000-0000-4000-8000-000000000001");
      expect(publicMatchId).toBe("demo");
      expect(update).toEqual({
        match_id: "demo",
        seq: ball.seq,
        id: ball.id,
        commentary: "Crunched through the covers for four!",
      });
    });

    scheduleBallCommentary("00000000-0000-4000-8000-000000000001", "demo", ball, {
      generateCommentary,
      query,
      publishCommentary,
    });

    expect(query).not.toHaveBeenCalled();
    expect(publishCommentary).not.toHaveBeenCalled();

    releaseGenerate("Crunched through the covers for four!");
    await flushMicrotasks();

    expect(events).toEqual(["db_update", "publish"]);
    expect(query).toHaveBeenCalledOnce();
    expect(publishCommentary).toHaveBeenCalledOnce();
  });

  it("scheduleBallCommentary skips DB update and broadcast when generation returns null or errors", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ball = makeBall();
    const query = vi.fn(async () => ({ rowCount: 1 }));
    const publishCommentary = vi.fn();

    scheduleBallCommentary("match-1", "demo", ball, {
      generateCommentary: async () => null,
      query,
      publishCommentary,
    });
    scheduleBallCommentary("match-1", "demo", ball, {
      generateCommentary: async () => {
        throw new Error("boom");
      },
      query,
      publishCommentary,
    });
    await flushMicrotasks();

    expect(query).not.toHaveBeenCalled();
    expect(publishCommentary).not.toHaveBeenCalled();
  });

  it("does not log raw persistence errors or broadcast commentary after a failed update", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const query = vi.fn(async () => {
      throw new Error("request failed with secret-api-key");
    });
    const publishCommentary = vi.fn();

    scheduleBallCommentary("match-1", "demo", makeBall(), {
      generateCommentary: async () => "Driven through cover for four.",
      query,
      publishCommentary,
    });
    await flushMicrotasks();

    expect(query).toHaveBeenCalledOnce();
    expect(publishCommentary).not.toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-api-key");
  });
});
