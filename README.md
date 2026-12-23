# krikbuzz.live
Mobile-first real-time AI cricket match centre web app built with Node.js, Express, WebSockets (ws), React, and PostgreSQL—featuring live ball-by-ball scorecards, reconnect replay, pre-over predictions, fan chat, and grounded match Q&amp;A.

## Part 2: PostgreSQL and authentication

The API reads `DATABASE_URL` and `JWT_SECRET` from the process environment. It also loads the repository-root `.env` when present; environment variables already set by the host take precedence. Keep these values on the server and never add them to frontend code.

Run the following from the repository root in PowerShell:

```powershell
npm --prefix server run build
npm --prefix server test
npm --prefix server run db:schema
```

The schema command is safe to rerun. Seed demo data by setting strong passwords in the current PowerShell session, then running the seed command twice to verify it is idempotent:

```powershell
$env:DEMO_FAN_PASSWORD = 'set-a-strong-fan-password'
$env:DEMO_ADMIN_PASSWORD = 'set-a-strong-admin-password'
npm --prefix server run db:seed
npm --prefix server run db:seed
```

The seeded account emails default to the reserved test addresses `demo-fan@example.test` and `demo-admin@example.test`; override them with `DEMO_FAN_EMAIL` and `DEMO_ADMIN_EMAIL` if needed. Seed passwords must be at least 8 characters and no more than 72 UTF-8 bytes. They are bcrypt-hashed before insertion and are never logged or returned by the API. Rerunning the seed updates those demo accounts to the supplied passwords, so set the desired values before each run.

Start the API with `npm --prefix server run dev` after schema setup and seeding. Signup and login are available at `/api/auth/signup` and `/api/auth/login`. Match reads, including `/api/matches`, `/api/matches/:slug/deliveries`, and `/api/matches/:id/balls?since=<seq>`, are public. Admins can add matches and deliveries under `/api/admin` and trigger one ball with `POST /api/matches/:id/simulate`; signup always creates a `fan` account.

The server starts a simulator for the seeded `demo` match, adding a ball immediately and then every two seconds. An innings ends after its configured over limit or ten wickets; the demo starts another innings on the next tick without deleting historical balls or resetting their sequence numbers. It stops cleanly on `SIGINT` or `SIGTERM`.

## M3: WebSocket live feed

The WebSocket endpoint runs on the same host and port as the API. Connect without authentication using `ws://localhost:3001/ws?matchId=demo&since=0` (use `wss://` for HTTPS deployments). `matchId` must be `demo` or a match UUID. The optional `since` value is the last sequence number the client received; it defaults to `0`.

Each connection first receives persisted balls whose `seq` is greater than `since`, in ascending order, followed by live balls. Sequence values are increasing but may have gaps. To reconnect, pass the last successfully processed `seq`; do not increment it to infer the next sequence. Replay and live messages use the same shape:

```json
{
  "type": "ball",
  "seq": 42,
  "match_id": "demo",
  "innings": 1,
  "over_number": 3,
  "ball_in_over": 2,
  "over": 3,
  "ball": 2,
  "runs_off_bat": 4,
  "extras": 0,
  "runs": 4,
  "is_legal": true,
  "legality": true,
  "wicket_type": null,
  "wicket": null,
  "dismissed_player": null,
  "striker": "Aarav Sharma",
  "non_striker": "Kabir Sen",
  "bowler": "Dev Malhotra",
  "players": {
    "striker": "Aarav Sharma",
    "non_striker": "Kabir Sen",
    "bowler": "Dev Malhotra"
  },
  "commentary": "Played for 4.",
  "created_at": "2026-01-01T00:00:00.000Z",
  "scorecard": {
    "runs": 24,
    "wickets": 1,
    "legalBalls": 14,
    "overs": "2.2",
    "runRate": 10.285714285714286
  }
}
```

Run the 50-client local fan-out check against a running server with:

```powershell
npm --prefix server run test:load -- http://localhost:3001
```

The check verifies that all clients receive the same ball payloads and reports the first-to-last client receipt spread and the maximum time from `created_at` to receipt.

## M4: Predictions and leaderboard

- `POST /api/matches/:id/predictions` requires a Bearer token and accepts:

```json
{ "innings": 1, "over": 1, "bucket": "0-5" }
```

Buckets are `0-5`, `6-10`, and `11+`. Fans and admins may submit one prediction for the next unstarted over. The over locks on its first delivery, including a wide or no-ball. For a completed demo innings, the next accepted over is over 1 of the next innings.

- `GET /api/matches/:id/leaderboard` is public and returns:

```json
{
  "leaderboard": [
    { "rank": 1, "userId": "uuid", "name": "Fan Name", "points": 10, "predictions": 1 }
  ]
}
```

An over is scored after 6 legal balls or when the innings ends in that over. The score includes runs off the bat and extras:

- Exact bucket: 10 points
- Adjacent bucket: 3 points
- Bucket distance 2: 0 points

Predictions in overs that never start are voided with 0 points. Scoring is committed inside the same database transaction as the ball and is sent to match WebSocket clients as `{ "type": "leaderboard", "leaderboard": [...] }` without changing ball sequence or replay messages.
