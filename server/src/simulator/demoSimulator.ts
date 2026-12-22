import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";

export class DemoSimulator {
  private interval: ReturnType<typeof setInterval> | undefined;
  private pendingTick: Promise<void> | undefined;

  constructor(
    private readonly tick: () => Promise<void>,
    private readonly intervalMs = 2_000,
    private readonly onError: (error: unknown) => void = (error) => {
      console.error("Demo simulator tick failed.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
    },
  ) {
    if (!Number.isInteger(intervalMs) || intervalMs < 1) {
      throw new Error("Simulator interval must be a positive integer.");
    }
  }

  get isRunning(): boolean {
    return this.interval !== undefined;
  }

  start(): void {
    if (this.interval) {
      return;
    }

    this.interval = setInterval(() => {
      void this.runTick();
    }, this.intervalMs);
    this.interval.unref?.();
    void this.runTick();
  }

  async stop(): Promise<void> {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }

    await this.pendingTick;
  }

  private runTick(): Promise<void> {
    if (this.pendingTick) {
      return this.pendingTick;
    }

    let pendingTick: Promise<void>;
    pendingTick = Promise.resolve()
      .then(() => this.tick())
      .catch((error: unknown) => {
        this.onError(error);
      })
      .finally(() => {
        if (this.pendingTick === pendingTick) {
          this.pendingTick = undefined;
        }
      });
    this.pendingTick = pendingTick;

    return pendingTick;
  }
}
