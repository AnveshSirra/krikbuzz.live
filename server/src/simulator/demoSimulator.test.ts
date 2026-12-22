import { afterEach, describe, expect, it, vi } from "vitest";
import { DemoSimulator } from "./demoSimulator.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("DemoSimulator", () => {
  it("ticks immediately and at the configured interval until stopped", async () => {
    vi.useFakeTimers();
    const tick = vi.fn().mockResolvedValue(undefined);
    const simulator = new DemoSimulator(tick, 3_000);

    simulator.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(tick).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(tick).toHaveBeenCalledTimes(2);
    expect(simulator.isRunning).toBe(true);

    await simulator.stop();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(tick).toHaveBeenCalledTimes(2);
    expect(simulator.isRunning).toBe(false);
  });

  it("does not overlap ticks and waits for an active tick during shutdown", async () => {
    vi.useFakeTimers();
    let finishTick: (() => void) | undefined;
    const tick = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishTick = resolve;
        }),
    );
    const simulator = new DemoSimulator(tick, 1_000);

    simulator.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(tick).toHaveBeenCalledTimes(1);

    const stopping = simulator.stop();
    finishTick?.();
    await stopping;
    expect(simulator.isRunning).toBe(false);
  });
});
