import { describe, expect, it } from "vitest";
import { withMatchSerialization } from "./matchSerialization.js";

describe("withMatchSerialization", () => {
  it("serializes operations for one match without blocking other matches", async () => {
    const operations: string[] = [];
    let releaseFirst!: () => void;
    const firstWait = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withMatchSerialization("match-a", async () => {
      operations.push("first-start");
      await firstWait;
      operations.push("first-end");
    });
    const second = withMatchSerialization("match-a", async () => {
      operations.push("second");
    });
    const independent = withMatchSerialization("match-b", async () => {
      operations.push("independent");
    });

    await independent;
    await Promise.resolve();
    expect(operations).toContain("first-start");
    expect(operations).toContain("independent");
    expect(operations).not.toContain("second");

    releaseFirst();
    await Promise.all([first, second]);
    expect(operations).toEqual(["first-start", "independent", "first-end", "second"]);
  });
});
