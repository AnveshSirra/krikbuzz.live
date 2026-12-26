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

## M5: Live chat, rate limits, and moderation

Run `npm --prefix server run db:schema` after deploying M5; this idempotently creates `chat_messages`, adds the match/history index, adds `users.muted_until`, and allows the `moderator` role. Existing fan and admin accounts remain unchanged. Signup continues to create fans; assign the moderator role through your trusted database/admin provisioning process, not public signup.

`GET /api/matches/:matchId/chat` is public. It returns `{ "messages": [...] }` in chronological order and excludes soft-deleted messages. `limit` defaults to 50 and accepts 1–100; `before` accepts an ISO timestamp or a message UUID:

```text
GET /api/matches/demo/chat?limit=50
GET /api/matches/demo/chat?limit=50&before=2026-10-01T10:00:00.000Z
```

Each message has `id`, `matchId`, `userId`, `userName`, `body`, and ISO `createdAt` fields. Match slugs such as `demo` and match UUIDs are accepted.

- `POST /api/matches/:matchId/chat` requires `Authorization: Bearer <JWT>` and JSON `{ "text": "Great shot!" }` (`{ "body": "Great shot!" }` is also accepted as a backwards-compatible alias when `text` is omitted). The trimmed message must contain 1–300 characters. Success is `201` with `{ "message": { ... } }`.
- A user with an active mute receives `403` with `remainingSeconds` and `mutedUntil`.
- Each user may post at most 5 messages per match in a rolling 10-second window. This rate limit is enforced **first**, before any moderation runs. A burst beyond that returns `429`, a `Retry-After` header, and `{ "error": "Too many messages. Please slow down." }`.
- Deterministic local checks run **before** Gemini moderation to catch known abuse immediately without spending a Gemini API call: profanity/slurs (matched case-insensitively as whole words using Unicode-aware boundaries; configure via server-only `CHAT_BANNED_WORDS`), repeated-character flooding (8+ consecutive identical characters so normal cheers like `"YESSSSS!"` or `"Wooooow!"` pass), multiple links, IP-address links, and common link shorteners (`bit.ly`, `tinyurl.com`, `t.co`, `goo.gl`, including `www.` subdomains). Matches are immediately rejected with `422`.
- Messages that pass the local checks are moderated with Gemini using the server-only `GEMINI_API_KEY` environment variable and a 4-second timeout (`4000` ms) so chat stays responsive. Set `GEMINI_MODEL` to override the model (defaults to `gemini-3.5-flash-lite`). Abusive messages flagged by Gemini are blocked with `422`.
- If `GEMINI_API_KEY` is unset, `GEMINI_MODEL` is invalid, or the Gemini API call fails, times out, or returns an invalid response, moderation automatically falls back to the deterministic local filter result (blocking disallowed messages with `422` and allowing clean messages through).
- `DELETE /api/matches/:matchId/chat/:messageId` requires a Bearer token and is available to the message owner, admins, and moderators. It soft-deletes the message.
- `POST /api/admin/users/:userId/mute` is admin/moderator-only and accepts `{ "durationMinutes": 1 }` through `{ "durationMinutes": 1440 }`; use `0` to unmute. The response includes `userId` and `mutedUntil`.

Chat shares the existing unauthenticated `/ws?matchId=demo` match room. Live messages use `{ "type": "chat:message", "message": { ... } }`; deletions use `{ "type": "chat:deleted", "matchId": "demo", "messageId": "..." }`. These events are transient notifications; chat history remains in PostgreSQL and can be fetched after reconnecting. For HTTPS deployments connect over `wss://` and use the deployed API/WebSocket origin.

### Thunder Client walkthrough

Use an API request environment variable such as `{{baseUrl}}` (`http://localhost:3001` locally) and set `{{fanToken}}` / `{{adminToken}}` to JWTs returned by `/api/auth/login`. Set `{{messageId}}` from the successful POST response.

1. **Check history:** send `GET {{baseUrl}}/api/matches/demo/chat`. Expect `200` and a `messages` array (possibly empty).
2. **Post a message:** send `POST {{baseUrl}}/api/matches/demo/chat`, add `Authorization: Bearer {{fanToken}}` and `Content-Type: application/json`, and use `{ "text": "Great shot!" }` (`{ "body": "Great shot!" }` also works as an alias). Expect `201`; save `message.id` as `{{messageId}}`.
3. **Check moderation:** repeat the POST with abusive text or a blocked term (for example `shit`) in `text`. Expect `422` with a moderation reason; no message is created.
4. **Check burst limiting:** send five valid POST requests within 10 seconds, then send a sixth for the same user and match. The sixth should return `429` before calling Gemini moderation and include `Retry-After`. Wait for that interval before continuing to post as this user.
5. **Delete the message:** send `DELETE {{baseUrl}}/api/matches/demo/chat/{{messageId}}` with `Authorization: Bearer {{fanToken}}`. Expect `200`; the message disappears from subsequent history reads.
6. **Mute and unmute:** send `POST {{baseUrl}}/api/admin/users/{{fanUserId}}/mute` with `Authorization: Bearer {{adminToken}}`, JSON content type, and `{ "durationMinutes": 1 }`. A post using `{{fanToken}}` should return `403` with the remaining duration. Repeat the admin request with `{ "durationMinutes": 0 }`; subsequent fan messages can be submitted again.

Connect a WebSocket client to `{{baseUrl}}/ws?matchId=demo` (use `ws://` locally, `wss://` in production) while posting/deleting messages to observe the two chat event types live.

## M6: Non-blocking ball commentary & grounded Ask the Match

M6 adds a shared Gemini client (`server/src/ai/gemini.ts`) that sends the API key strictly in the `x-goog-api-key` header with `AbortController` timeouts and secret-safe error handling. No database schema changes are required beyond Part 2/M5.

### M6a — Non-blocking ball commentary

- After `COMMIT` and `publishCommittedBall()`, both `server/src/simulator/simulateBall.ts` and `server/src/db/adminDelivery.ts` invoke `scheduleBallCommentary()` **without awaiting it** so ball persistence and `type: "ball"` fan-out are never blocked. In `adminDelivery.ts`, AI commentary is skipped when an explicit `input.commentary` value is provided.
- `generateBallCommentary()` sends only delivery facts (innings, over, ball, runs, extras, legality, wicket, players), enforces a `4000` ms timeout, sanitizes output to a single line, and caps length at 200 characters.
- Generated commentary is **both** persisted via `UPDATE deliveries SET commentary = $2 WHERE id = $1` **and** broadcast as a live transient WebSocket event without modifying `seq`:

```json
{
  "type": "commentary",
  "match_id": "demo",
  "seq": 42,
  "id": "delivery-uuid",
  "commentary": "Crisply driven through extra cover for four!"
}
```

- Controlled by `ENABLE_AI_COMMENTARY` (defaults to `true` when unset; set to `false` to disable). On unset `GEMINI_API_KEY`, `429`, invalid model, network error, timeout, or empty response, the deterministic fallback commentary already saved on the delivery is preserved; provider and persistence failures do not expose raw error details.

### M6b — Grounded "Ask the Match"

- `POST /api/matches/:id/ask` accepts `"demo"` or a match UUID and is **public** with optional `Authorization: Bearer <JWT>` auth (an invalid or expired optional token falls back to public IP-based rate limiting).
- Request body: `{ "question": "Who is the top scorer?" }`. The trimmed question must be 1–300 characters; otherwise the API returns `400`. Unknown matches return `404`. Success returns `200` with `{ "answer": "..." }`.
- Rate limit: 10 requests per 60 seconds per `user:<id>` when authenticated or `ip:<addr>` otherwise. Exceeding the limit returns `429` with a `Retry-After` header and `{ "error": "Too many questions. Please slow down." }`.
- Grounding & fallback: `server/src/ai/matchContext.ts` deterministically computes match metadata, current and per-innings scorecards (reusing `scorecard.ts`), sorted batting/bowling summaries (including extras in runs conceded), wickets, and the last 10 deliveries in sequence order. `server/src/ai/askMatch.ts` passes only that structured context and the separately serialized user question to `callGeminiGenerateContent()` at `temperature: 0`. Unsupported and prompt-injection questions are refused before the model call; a model answer with ungrounded numeric claims falls back to the deterministic answer. If `GEMINI_API_KEY` is unset or Gemini fails, times out, returns `429`, or returns an empty response, the endpoint still returns HTTP `200` with a concise deterministic fallback for supported stats (score, overs, run rate, wickets, top scorer, top bowler, recent delivery) or an explicit refusal.

### Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | unset | Server-only key sent via `x-goog-api-key`. When unset, M6a keeps deterministic commentary and M6b uses deterministic stats fallback/refusals. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Optional model override for Gemini calls. |
| `ENABLE_AI_COMMENTARY` | `true` | Optional flag to enable/disable M6a (`false`, `0`, `no`, `off` disable AI commentary calls). |

### Live smoke-test commands (Render)

Set `baseUrl` to `https://krikbuzz-live-y46q.onrender.com` in Thunder Client, or run the commands below in your terminal:

```bash
# M6a: watch live ball + transient commentary frames over WebSocket (e.g. wscat or Thunder Client WS)
npx wscat -c "wss://krikbuzz-live-y46q.onrender.com/ws?matchId=demo"

# M6a: confirm persisted commentary on recent balls
curl -s "https://krikbuzz-live-y46q.onrender.com/api/matches/demo/balls?since=0"

# M6b: grounded stats question (expect 200 { "answer": "..." })
curl -s -X POST "https://krikbuzz-live-y46q.onrender.com/api/matches/demo/ask" \
  -H "Content-Type: application/json" \
  -d '{"question":"What is the current score and run rate?"}'

# M6b: unsupported question (expect 200 refusal referencing only recorded match facts)
curl -s -X POST "https://krikbuzz-live-y46q.onrender.com/api/matches/demo/ask" \
  -H "Content-Type: application/json" \
  -d '{"question":"Who won the toss and what is the weather forecast?"}'

# M6b: validation (expect 400) and missing match (expect 404)
curl -i -X POST "https://krikbuzz-live-y46q.onrender.com/api/matches/demo/ask" \
  -H "Content-Type: application/json" \
  -d '{"question":"   "}'
curl -i -X POST "https://krikbuzz-live-y46q.onrender.com/api/matches/does-not-exist/ask" \
  -H "Content-Type: application/json" \
  -d '{"question":"What is the score?"}'

# M6b: burst rate limit (11th request within 60s returns 429 with Retry-After)
for i in $(seq 1 11); do
  curl -s -o /dev/null -w "req $i -> %{http_code}\n" \
    -X POST "https://krikbuzz-live-y46q.onrender.com/api/matches/demo/ask" \
    -H "Content-Type: application/json" \
    -d '{"question":"What is the score?"}'
done
```

For PowerShell, replace the rate-limit loop with:

```powershell
1..11 | ForEach-Object {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -Method Post `
      -Uri "https://krikbuzz-live-y46q.onrender.com/api/matches/demo/ask" `
      -ContentType "application/json" `
      -Body '{"question":"What is the score?"}'
    "req $_ -> $($res.StatusCode)"
  } catch {
    "req $_ -> $([int]$_.Exception.Response.StatusCode)"
  }
}
```
## G1: Optional Redis scaling (multi-instance safe)

`REDIS_URL` is optional. When unset/empty, the server uses the existing in-memory realtime fan-out and in-memory chat/ask rate limiters (no behavior change, safe for local dev and tests). When set, the server enables:

- Redis pub/sub for cross-instance WebSocket fan-out of `ball`, `commentary`, `leaderboard`, and chat events on match-scoped channels (`krikbuzz:match:<matchId>`). Each instance subscribes per active match and ignores its own origin id to prevent duplicate local delivery while still fanning out to local WebSocket clients.
- Redis-backed distributed rate limiting (atomic `INCR` + `PEXPIRE` Lua script) for chat (`POST /matches/:id/chat`) and Ask-the-Match (`POST /matches/:id/ask`) with the same 429 contract/headers. On Redis errors the limiter falls back to in-memory limiting.
- Graceful degradation/cleanup: Redis client errors are logged without secrets/URLs, and connections are closed on shutdown.

```powershell
# in-memory mode (default)
npm --prefix server run dev

# Redis mode (two instances; requires local Redis)
$env:REDIS_URL = 'redis://127.0.0.1:6379'
$env:PORT='3001'; npm --prefix server run start   # terminal 1
$env:PORT='3002'; npm --prefix server run start   # terminal 2
# connect ws clients to different instances:
#   ws://localhost:3001/ws?matchId=demo
#   ws://localhost:3002/ws?matchId=demo
```

## G2: Grounded AI innings summary

`GET /api/matches/:id/innings-summary` is public and accepts `"demo"` or a match UUID, with an optional `innings` query parameter (defaults to the match's current innings). Unknown matches or innings without recorded data return `404`; invalid `innings` values return `400`.

The response includes `summary`, `source` (`"gemini"` or `"fallback"`), `scorecard`, `inningsOptions`, `hasDeliveries`, and `aggregates` (runs, wickets, overs, run rate, boundary/dot/extras counts, top scorer/bowler, wicket highlights, and recent key deliveries in sequence order). When no deliveries exist for an innings, the endpoint returns `200` with an explicit empty deterministic summary.

When `GEMINI_API_KEY` is configured, `server/src/ai/inningsSummary.ts` sends the structured innings facts separately from the grounding instructions at `temperature: 0` through the M6 `callGeminiGenerateContent()` client, and accepts the AI text only if every numeric claim appears in the deterministic facts. Otherwise it returns the deterministic summary. No API keys or raw provider errors are logged.

The web app exposes this via a mobile-first **Summary** screen (`web/src/components/InningsSummaryPanel.tsx`) with innings selection, manual refresh, debounced refresh on new live balls, loading, empty/no-balls, and error states.

## Cricket engines and completed-match UI

The repository includes the IPL 2025 Final (RCB vs PBKS) as a canonical, replayable match dataset. The web app uses the same `MatchSnapshot`, `CanonicalDelivery`, innings ledger, state machine, and analytics functions for live WebSocket deliveries and the completed replay:

- The replay reconstructs RCB 190/9 and PBKS 184/7, RCB's 6-run win, Krunal Pandya's Player-of-the-Match award, required batter and bowler figures, extras, fall of wickets, events, and impact-player substitutions.
- Live and completed views share CRR, RRR, target, runs required, and legal-balls remaining calculations.
- Scorecards include batting R/B/4s/6s/SR/dismissal rows, bowling O/M/R/W/Econ/0s/4s/6s/WD/NB rows, extras, fall-of-wickets, partnerships, matchups, match events, and squad/impact-player separation.
- The navigation shell has a minimal "Krikbuzz" top bar and synchronized side/bottom navigation buttons for Live Match, Completed Matches, IPL 2025 Final, Scorecard, Analytics, Chat & Predictions, and Ask.
- Analytics include a scoring-breakdown donut, over-by-over Manhattan chart, phase table, top-performer lists, wagon wheel, pitch map, pitch-length and handedness legends, and deterministic spatial fallbacks keyed to delivery sequence.
- Replay controls support play/pause, 0.5x/1x/2x/4x speed, reset, end, stepping, and seeking.

### Engineering and fallback rules

- Non-UI logic remains in `web/src/engines`, `web/src/data`, and `web/src/types`; React components consume snapshots and analytics outputs only.
- State-machine innings and scorecard calculations guard against zero legal balls and avoid division by zero in run-rate/economy/percentage calculations.
- Live WebSocket subscriptions are retained when navigating between match modes or replay controls. Delivery arrays are replayed from canonical sequences and are not appended to live state.
- Spatial and wagon-wheel values use real values when supplied and deterministic, delivery-sequence-based fallbacks otherwise.
- Gemini commentary and AI answer failures—including HTTP 429 quota/rate-limit responses—preserve deterministic fallback commentary or grounded deterministic answers without exposing raw provider errors.

### Baseline and verification

The shared cricket engine baseline is recorded in Git commit `0b07e1c` (`feat: add cricket engines, replay support, and passing unit tests`). The subsequent UI/chart rollout builds on that baseline.

Verification commands:

```powershell
npm --prefix web run build
npm --prefix server run build
npm --prefix web test -- --run
```

Current verification:

- Web production build: passes.
- Server TypeScript build: passes.
- Web Vitest suite: 3 test files, 16 tests, 0 failures.
- Existing live WebSocket, auth, chat, predictions, innings summary, and fallback commentary functionality remains intact.

### UI/chart QA fixes

- Navigation match/view state is derived explicitly by the active section and match mode, keeping desktop side-bar and mobile bottom-bar selection synchronized.
- Bottom navigation remains visible while the match area scrolls, and the top-level app layout prevents horizontal page overflow.
- Scorecards now expose runs needed and balls left for chase innings with finite-number formatting guards.
- Bowling tables include dot, boundary, wide, and no-ball figures while staying horizontally contained on narrow screens.
- Scorecard, replay, and match-event sections separate current partnerships, fall-of-wickets, matchups, impact substitutions, and squads.
- Analytics show explicit zero-data states, finite phase run-rates, inning-filtered top performers, and bounded wagon-wheel/pitch-map SVG layouts.
- Replay position changes rebuild from the canonical delivery prefix rather than appending to live delivery state.
