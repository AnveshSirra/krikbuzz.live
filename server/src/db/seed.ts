import { hashPassword, isValidPassword } from "../auth/passwords.js";
import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { computeScorecard } from "../scorecard.js";
import { FALCONS_PLAYERS, TIGERS_PLAYERS } from "../simulator/players.js";
import { pool } from "./pool.js";

interface SeedUser {
  name: string;
  email: string;
  password: string;
  role: "fan" | "admin";
}

const sampleDeliveries = [
  { over: 1, ball: 1, runs: 1, extras: 0, isLegal: true, wicket: null, dismissed: null, striker: TIGERS_PLAYERS[0], nonStriker: TIGERS_PLAYERS[1], bowler: FALCONS_PLAYERS[0], commentary: "Worked into the leg side for one." },
  { over: 1, ball: 2, runs: 0, extras: 2, isLegal: false, wicket: null, dismissed: null, striker: TIGERS_PLAYERS[1], nonStriker: TIGERS_PLAYERS[0], bowler: FALCONS_PLAYERS[0], commentary: "Wide down the leg side." },
  { over: 1, ball: 3, runs: 4, extras: 0, isLegal: true, wicket: null, dismissed: null, striker: TIGERS_PLAYERS[1], nonStriker: TIGERS_PLAYERS[0], bowler: FALCONS_PLAYERS[0], commentary: "Driven through the covers for four." },
  { over: 1, ball: 4, runs: 1, extras: 1, isLegal: true, wicket: null, dismissed: null, striker: TIGERS_PLAYERS[1], nonStriker: TIGERS_PLAYERS[0], bowler: FALCONS_PLAYERS[0], commentary: "A single, plus one extra." },
  { over: 1, ball: 5, runs: 0, extras: 0, isLegal: true, wicket: "caught", dismissed: TIGERS_PLAYERS[0], striker: TIGERS_PLAYERS[0], nonStriker: TIGERS_PLAYERS[1], bowler: FALCONS_PLAYERS[0], commentary: "Caught at mid-off." },
  { over: 1, ball: 6, runs: 4, extras: 0, isLegal: true, wicket: null, dismissed: null, striker: TIGERS_PLAYERS[2], nonStriker: TIGERS_PLAYERS[1], bowler: FALCONS_PLAYERS[0], commentary: "Pulled away to the boundary." },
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
      `${passwordVariable} must be set to a password of at least 8 characters and no more than 72 UTF-8 bytes.`,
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

    const matchResult = await client.query<{ id: string; current_innings: number }>(
      `INSERT INTO matches (slug, title, team_a, team_b, venue, status, score)
       VALUES ('demo', 'Krikbuzz Demo: Tigers vs Falcons', 'Tigers', 'Falcons',
               'Krikbuzz Arena', 'live', $1::jsonb)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id, current_innings`,
      [JSON.stringify({ innings: 1, runs: 13, wickets: 1, overs: "0.5" })],
    );
    const match =
      matchResult.rows[0] ??
      (
        await client.query<{ id: string; current_innings: number }>(
          "SELECT id, current_innings FROM matches WHERE slug = 'demo'",
        )
      ).rows[0];

    if (!match) {
      throw new Error("Unable to find or create the demo match.");
    }

    for (const delivery of sampleDeliveries) {
      await client.query(
        `INSERT INTO deliveries
           (match_id, innings, over_number, ball_in_over, runs_off_bat, extras, is_legal,
            wicket_type, dismissed_player, striker, non_striker, bowler, commentary)
         VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (match_id, innings, over_number, ball_in_over) DO UPDATE
         SET runs_off_bat = EXCLUDED.runs_off_bat,
             extras = EXCLUDED.extras,
             is_legal = EXCLUDED.is_legal,
             wicket_type = EXCLUDED.wicket_type,
             dismissed_player = EXCLUDED.dismissed_player,
             striker = EXCLUDED.striker,
             non_striker = EXCLUDED.non_striker,
             bowler = EXCLUDED.bowler,
             commentary = EXCLUDED.commentary`,
        [
          match.id,
          delivery.over,
          delivery.ball,
          delivery.runs,
          delivery.extras,
          delivery.isLegal,
          delivery.wicket,
          delivery.dismissed,
          delivery.striker,
          delivery.nonStriker,
          delivery.bowler,
          delivery.commentary,
        ],
      );
    }

    const deliveryResult = await client.query<{
      runs_off_bat: number;
      extras: number;
      is_legal: boolean;
      wicket_type: string | null;
    }>(
      `SELECT runs_off_bat, extras, is_legal, wicket_type
       FROM deliveries
       WHERE match_id = $1 AND innings = $2
       ORDER BY seq`,
      [match.id, match.current_innings],
    );
    const scorecard = computeScorecard(
      deliveryResult.rows.map((delivery) => ({
        runs_bat: delivery.runs_off_bat,
        runs_extras: delivery.extras,
        is_legal: delivery.is_legal,
        is_wicket: delivery.wicket_type !== null,
      })),
    );
    const score = { innings: match.current_innings, ...scorecard };
    await client.query(
      `UPDATE matches
       SET score = $2::jsonb, updated_at = now()
       WHERE id = $1 AND score IS DISTINCT FROM $2::jsonb`,
      [match.id, JSON.stringify(score)],
    );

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
