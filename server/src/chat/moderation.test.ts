import { afterEach, describe, expect, it } from "vitest";
import { getModerationReason } from "./moderation.js";
import { ChatRateLimiter } from "./rateLimiter.js";

describe("chat moderation", () => {
  afterEach(() => {
    delete process.env.CHAT_BANNED_WORDS;
  });

  it("blocks configured profanity without matching parts of ordinary words", () => {
    expect(getModerationReason("That was a great shot!", ["badword"])).toBeUndefined();
    expect(getModerationReason("A badword was posted.", ["badword"])).toBe(
      "Message contains language that is not allowed.",
    );
    expect(getModerationReason("Scunthorpe is a place.", ["cunt"])).toBeUndefined();
  });

  it("blocks excessive repeated characters and suspicious links", () => {
    expect(getModerationReason("goooooooo Tigers!")).toBe(
      "Message contains excessive repeated characters.",
    );
    expect(getModerationReason("See https://bit.ly/example")).toBe(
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
