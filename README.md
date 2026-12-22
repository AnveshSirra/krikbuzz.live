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

The seeded account emails default to the reserved test addresses `demo-fan@example.test` and `demo-admin@example.test`; override them with `DEMO_FAN_EMAIL` and `DEMO_ADMIN_EMAIL` if needed. Seed passwords must be at least 12 characters and no more than 72 UTF-8 bytes. They are bcrypt-hashed before insertion and are never logged or returned by the API. Rerunning the seed updates those demo accounts to the supplied passwords, so set the desired values before each run.

Start the API with `npm --prefix server run dev` after schema setup and seeding. Signup and login are available at `/api/auth/signup` and `/api/auth/login`. Match reads, including `/api/matches`, `/api/matches/:slug/deliveries`, and `/api/matches/:id/balls?since=<seq>`, are public. Admins can add matches and deliveries under `/api/admin` and trigger one ball with `POST /api/matches/:id/simulate`; signup always creates a `fan` account.

The server starts a simulator for the seeded `demo` match, adding a ball immediately and then every three seconds. An innings ends after its configured over limit or ten wickets; the demo starts another innings on the next tick without deleting historical balls or resetting their sequence numbers. It stops cleanly on `SIGINT` or `SIGTERM`.
