import { createServer } from "node:http";
import { createApp } from "./app.js";
import {
  assertRuntimeConfig,
  getSimulatorIntervalMs,
  isSimulatorEnabled,
  shouldResetDemoOnStart,
} from "./config/env.js";
import { pool } from "./db/pool.js";
import { getErrorCode, getSafeErrorMessage } from "./http/errors.js";
import { DemoSimulator } from "./simulator/demoSimulator.js";
import { simulateMatchBall } from "./simulator/simulateBall.js";
import { attachWebSocketHub } from "./realtime/webSocketHub.js";
import { initRedisResources } from "./realtime/redis.js";

assertRuntimeConfig();
const port = Number(process.env.PORT ?? 3001);

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

async function resetDemoMatch(): Promise<void> {
  const match = await pool.query<{ id: string }>(
    `SELECT id FROM matches WHERE slug = 'demo' LIMIT 1`,
  );
  const matchId = match.rows[0]?.id;
  if (!matchId) {
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM deliveries WHERE match_id = $1`, [matchId]);
    await client.query(`DELETE FROM predictions WHERE match_id = $1`, [matchId]);
    await client.query(
      `UPDATE matches
       SET status = 'live', current_innings = 1, score = '{}'::jsonb, updated_at = now()
       WHERE id = $1`,
      [matchId],
    );
    await client.query("COMMIT");
    console.log("Demo match reset to 0/0 (0.0 overs).");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const redis = await initRedisResources();
const app = createApp({
  chatRateLimiter: redis.chatRateLimiter,
  askRateLimiter: redis.askRateLimiter,
});
const server = createServer(app);
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;

const webSocketHub = attachWebSocketHub(server);
const simulatorIntervalMs = getSimulatorIntervalMs();
const simulatorEnabled = isSimulatorEnabled();
const simulator = new DemoSimulator(
  async () => {
    await simulateMatchBall("demo");
  },
  simulatorIntervalMs,
);

server.listen(port, "0.0.0.0", async () => {
  try {
    if (shouldResetDemoOnStart()) {
      await resetDemoMatch();
    }
    if (simulatorEnabled) {
      simulator.start();
      console.log(`Demo simulator enabled (every ${simulatorIntervalMs}ms).`);
    } else {
      console.log("Demo simulator disabled (SIMULATOR_ENABLED=false).");
    }
  } catch (error) {
    console.error("Server startup task failed.", {
      code: getErrorCode(error) ?? "unknown",
      message: getSafeErrorMessage(error),
    });
  }
  console.log(`Krikbuzz Live API listening on port ${port} (${redis.enabled ? "redis" : "in-memory"} realtime/rate-limit mode)`);
});

let shutdownPromise: Promise<void> | undefined;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  shutdownPromise = (async () => {
    console.log(`Received ${signal}; stopping demo simulator and API.`);
    await simulator.stop();
    await webSocketHub.close();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await redis.close();
    await pool.end();
  })();

  return shutdownPromise;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown(signal).catch((error: unknown) => {
      console.error("Server shutdown failed.", {
        code: getErrorCode(error) ?? "unknown",
        message: getSafeErrorMessage(error),
      });
      process.exitCode = 1;
    });
  });
}
