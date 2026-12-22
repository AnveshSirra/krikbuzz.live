import { hashPassword, isValidPassword } from "../auth/passwords.js";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { pool } from "./pool.js";

interface SeedUser {
  name: string;
  email: string;
  password: string;
  role: "fan" | "admin";
}

const sampleDeliveries = [
  { over: 1, ball: 1, runs: 1, extras: 0, wicket: null, dismissed: null, commentary: "Worked into the leg side for one." },
  { over: 1, ball: 2, runs: 0, extras: 2, wicket: null, dismissed: null, commentary: "Wide down the leg side." },
  { over: 1, ball: 3, runs: 4, extras: 0, wicket: null, dismissed: null, commentary: "Driven through the covers for four." },
  { over: 1, ball: 4, runs: 1, extras: 1, wicket: null, dismissed: null, commentary: "A single, plus one extra." },
  { over: 1, ball: 5, runs: 0, extras: 0, wicket: "caught", dismissed: "R. Opener", commentary: "Caught at mid-off." },
  { over: 1, ball: 6, runs: 4, extras: 0, wicket: null, dismissed: null, commentary: "Pulled away to the boundary." },
];

function getSeedUser(
  role: SeedUser["role"],
  name: string,
  emailVariable: string,
  passwordVariable: string,
  fallbackEmail: string,
): SeedUser {
  const email = (process.env[emailVariable] ?? fallbackEmail).trim().toLowerCase();
  const password = process.env[passwordVariable];

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    throw new Error(`${emailVariable} must be a valid email address.`);
  }

  if (!password || !isValidPassword(password)) {
    throw new Error(
      `${passwordVariable} must be set to a password of at least 12 characters and no more than 72 UTF-8 bytes.`,
    );
  }

  return { name, email, password, role };
}

async function main(): Promise<void> {
  const users = [
    getSeedUser("fan", "Demo Fan", "DEMO_FAN_EMAIL", "DEMO_FAN_PASSWORD", "demo-fan@example.test"),
    getSeedUser("admin", "Demo Admin", "DEMO_ADMIN_EMAIL", "DEMO_ADMIN_PASSWORD", "demo-admin@example.test"),
  ];
  const hashes = await Promise.all(users.map((user) => hashPassword(user.password)));
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const matchResult = await client.query<{ id: string }>(
      `INSERT INTO matches (slug, title, team_a, team_b, venue, status, score)
       VALUES ('demo', 'Krikbuzz Demo: Tigers vs Falcons', 'Tigers', 'Falcons',
               'Krikbuzz Arena', 'live', $1::jsonb)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [JSON.stringify({ innings: 1, runs: 13, wickets: 1, overs: "1.0" })],
    );
    const match =
      matchResult.rows[0] ??
      (await client.query<{ id: string }>("SELECT id FROM matches WHERE slug = 'demo'")).rows[0];

    if (!match) {
      throw new Error("Unable to find or create the demo match.");
    }

    for (const delivery of sampleDeliveries) {
      await client.query(
        `INSERT INTO deliveries
           (match_id, over_number, ball_in_over, runs_off_bat, extras,
            wicket_type, dismissed_player, commentary)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (match_id, over_number, ball_in_over) DO NOTHING`,
        [
          match.id,
          delivery.over,
          delivery.ball,
          delivery.runs,
          delivery.extras,
          delivery.wicket,
          delivery.dismissed,
          delivery.commentary,
        ],
      );
    }

    for (const [index, user] of users.entries()) {
      await client.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role = EXCLUDED.role`,
        [user.name, user.email, hashes[index], user.role],
      );
    }

    await client.query("COMMIT");
    console.log("Seed complete: demo match, sample deliveries, fan account, and admin account ensured.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed.", {
      code: getErrorCode(error) ?? "unknown",
      message: getSafeErrorMessage(error),
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
