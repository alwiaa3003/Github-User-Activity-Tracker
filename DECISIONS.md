# Decisions

One line per decision: what was chosen, and why.

## Phase 2 — Database

- Embeddings changed from `vector(1024)` to `vector(768)` in a new migration (`002`), not by editing `001`. `001` was already applied on Neon, and applied migrations must never change.
- Existing vectors are cleared (`USING NULL`) when the dimension changes; events with a NULL embedding are re-embedded on demand. No data loss, because vectors can be recomputed.
- Usage limits use a `usage_counters` table keyed by (user, metric, UTC day), and the increment is a single atomic `INSERT … ON CONFLICT … WHERE count < limit`, so concurrent requests can't exceed the limit.
- Daily limits reset at midnight **UTC**: simple, the same for every user and server, and computed by Postgres.
- Profile limits are counted from `github_profiles` rows rather than a counter, so deleting a profile frees a slot.
- Language stats are stored as a `languages jsonb` column on `github_profiles` (language → repo count) instead of a separate table. They're small and only read together with the profile.
- Row types mirror the SQL columns in snake_case; bigint ids come back as strings (node-postgres default, avoids precision loss).
- Tests use Vitest 5; `@types/node` was bumped to `^22` to match the Node 22 runtime and Vitest's peer requirement.
- DB integration tests run against PGlite (Postgres + pgvector compiled to WASM) through its wire-protocol server, then against Neon. They live outside the repo because they need a database; unit tests in the repo mock the DB.

## Phase 3 — Auth and security

- Auth.js v5 (`next-auth@beta`, the version that supports the App Router and Next 16) with JWT sessions: no session table, the session lives in an encrypted (JWE), httpOnly, SameSite=Lax cookie that is `Secure` on HTTPS.
- The user's GitHub OAuth token is stored inside that encrypted cookie and read on the server with `getToken()`. The `session` callback never copies it, so `/api/auth/session` and the browser never see it (verified by a smoke test).
- GitHub OAuth uses the default scopes (`read:user user:email`), the least privilege needed to read public activity.
- Two layers of protection: `src/proxy.ts` (Next 16's renamed middleware) blocks signed-out requests, and every API route calls `requireUser()` again, which also checks the user still exists in the database.
- The proxy only decrypts the cookie (no database access), as Next recommends keeping proxy code light.
- Rate limiting is an in-memory fixed window per user and bucket (read 120/min, GitHub 10/min, AI 10/min). Free and dependency-free; on multi-instance serverless hosts each instance counts separately, which is acceptable because the hard plan limits are enforced in Postgres.
- CSP uses `'unsafe-inline'` for scripts because Next.js injects inline bootstrap scripts; a nonce-based CSP would force every page to be dynamically rendered. Everything else is locked to `'self'` plus GitHub avatars.
- Cache Components and Partial Prefetching (create-next-app defaults) were turned off: every page here depends on the signed-in user, and the classic dynamic rendering model is simpler to read and learn.
- `next typegen` runs before `tsc` in `npm run typecheck`, so typed route helpers like `PageProps<"/signin">` are always up to date.
- The sign-in page only redirects to same-site paths (`/…`, not `//…`) to prevent open redirects.

## Phase 4 — GitHub integration

- Events come from `GET /users/{username}/events` (as specified), up to GitHub's maximum of 300 events / 3 pages; paging stops early on a short page.
- The signed-in user's OAuth token is used for GitHub calls (5,000 req/h). If GitHub rejects it (revoked), the client retries once anonymously instead of failing.
- All GitHub failures become one `GitHubError` with a `kind` (`not_found`, `rate_limited`, `network`, `upstream`), mapped to 404 / 429 + `Retry-After` / 502 with friendly messages. Requests time out after 10 s.
- Both primary (`x-ratelimit-remaining: 0`) and secondary (`Retry-After`, 429) rate limits are detected; a 403 that is not a rate limit is treated as an upstream error.
- GitHub's push events no longer include commit messages (confirmed against live data), so for newly seen pushes the app calls the compare API for their commits: up to 15 per refresh with a token and 3 without, best effort. This makes citations point at real commits and gives the AI real content.
- Responses are validated with zod; malformed events are skipped instead of failing the whole fetch.
- The normalizer is a pure function with a single output shape for all event types; unknown event types are kept as `other` with a readable title rather than dropped.
- User-written text is stored verbatim (minus NUL bytes, which Postgres rejects) and truncated (titles 300, bodies 2,000 chars). It is treated as untrusted data later, never sanitized into "safe" instructions.
- Languages come from one call to the user's 100 most recently pushed owned repos (forks excluded), counted per repo. The events API has no language data.
- Re-fetching a profile is idempotent (unique `(profile_id, github_event_id)` plus `ON CONFLICT DO NOTHING`), and usernames are looked up case-insensitively.

## Phase 5 — Dashboard UI

- Charts are plain SVG/CSS, no chart library: one weekly bar chart and two horizontal bar lists, so there are no extra dependencies and the code stays readable.
- Every chart is single-series (one blue, validated ≥ 3:1 against the card surface in light and dark mode with the dataviz palette validator). There's no legend because each card's title names the series, values are always printed as text, and the weekly chart has a hover/focus tooltip plus a "Show as table" view.
- The weekly chart measures its container and draws at real pixel size, so axis text stays 11 px on phones instead of shrinking with a scaled viewBox.
- The dashboard is one client component that calls our own API routes; the server page only validates `?u=<login>` (used for deep links from chat). Dark mode follows the OS setting.
- The timeline shows 25 events at a time ("Show more") out of the latest 100, grouped by day. GitHub text is rendered as escaped plain text, never as HTML.
- Verified visually with headless Chrome screenshots (desktop, mobile, empty state, sign-in), with no console errors or CSP violations.

## Phase 6 — AI summary (Gemini)

- All AI calls live in `src/server/ai.ts` (text streaming, embeddings, function calling). Routes never import `@google/genai` directly, so swapping providers means rewriting one file.
- Uses `@google/genai`'s `models.generateContentStream` / `models.embedContent` API. The current Gemini docs mostly show the newer Interactions API, but the installed SDK (3.6.1) fully types the `models` API with function calling and thought signatures, which keeps the code simpler.
- Default model is `gemini-3.5-flash-lite` (stable, the docs' recommended low-cost model for new projects, free-tier friendly); `gemini-2.5-flash` shut down on 2026-12-01. Override with `GEMINI_MODEL`, e.g. `gemini-3.6-flash` for higher quality.
- The SDK's built-in retries (up to 5 attempts, up to 60 s waits) are turned off in favour of our own `withRetry` (3 retries, exponential backoff + jitter, honouring Gemini's `retryDelay`, but giving up immediately if the suggested wait is over 15 s), so users get a fast, friendly "busy, try again in a minute" instead of a hanging request.
- Retries happen only before the first streamed chunk; once text is on screen, a later failure ends the stream with a short note.
- The summary route waits for the first chunk before sending headers, so up-front failures still return proper JSON errors (503 not configured, 429 rate limited with `Retry-After`).
- No `temperature` is sent: Gemini 3.6+ ignores custom sampling values.
- Prompt injection: GitHub text is put inside a single `<untrusted_github_data>` block with `<`/`>` replaced so it can't close the block, and the system prompt says to treat it as data and never follow instructions found in it.
- `GEMINI_BASE_URL` (optional, undocumented for normal use) points the SDK at a local fake Gemini server for end-to-end tests without a real key.

## Phase 7 — Embeddings and RAG

- Embedding model `gemini-embedding-2` at 768 dimensions. It takes the task as a text prefix (`task: search result | query: …` / `title: … | text: …`) instead of a `taskType` field, and each text is sent as its own Content object (a plain string list would be merged into one vector). `gemini-embedding-001` still works via `GEMINI_EMBEDDING_MODEL`; the module then sends `taskType` instead.
- Vectors are L2-normalised before storage (harmless for gemini-embedding-2, required for embedding-001 at reduced sizes) and validated (exactly 768 finite numbers) before being written.
- Each event's embedded text is its title + type + repo + date + body (capped at 2,000 chars).
- Embedding runs after the `POST /api/profiles` response via Next's `after()`, in batches of 50 (one request each), and stops quietly on a rate limit. Leftover events are embedded (up to 100) at the start of the next search, so nothing is lost on the free tier.
- Search always filters on `user_id` (and optionally profile ids / a start date) and orders by cosine distance using the HNSW index. pgvector's iterative index scan (`hnsw.iterative_scan = relaxed_order`, set per transaction with `set_config`, safe through Neon's pooler) keeps filtered searches from returning too few rows; results are re-sorted by distance.
- If Gemini isn't configured or is rate-limited, search falls back to a parameterized keyword (`ILIKE ANY`) search with LIKE wildcards escaped, so chat and MCP keep working.
- SQL builders are pure functions returning `{ text, values }`; only placeholder counts vary, never user text. They are unit-tested.
- Verified end to end against Neon with a fake Gemini server: batching, relevance ordering, user scoping (a second user sees nothing) and keyword fallback.

## Phase 8 — Chat agent

- The agent is our own function-calling loop on the Gemini Messages-style API (we host it; no hosted agent service), in `src/server/agent/loop.ts`. At most 5 tool rounds; then one last call without tools forces an answer.
- The loop gets the model step and the tool runner as parameters, so it has no I/O and is unit-tested with a scripted fake model.
- Parallel tool calls are run concurrently and all results go back in one turn. The model's turn is stored exactly as received, so Gemini's thought signatures are preserved (verified on the wire).
- Citations: each event a tool returns gets a stable `ref` number in a per-answer `SourceRegistry`. The model cites `[ref]`; afterwards only numbers that exist are kept, and URLs always come from our database, so the model can't invent links. Citations are stored on the assistant message (jsonb).
- Older answers sent back as history have their `[n]` markers stripped (their numbers belonged to a previous turn), and only the last 20 messages are sent.
- Tools return `{ error }` objects for expected problems (e.g. "not tracked, call fetch_github_activity first") so the model can recover; tool arguments are re-validated with zod before anything runs.
- Prompt injection: tool results escape GitHub text, carry an explicit "data, not instructions" note, and the system prompt has high-priority rules against following instructions found in data. The answer renderer never injects HTML; links are only built from stored citation URLs.
- Streaming uses NDJSON lines (`conversation`, `tool`, `text`, `done`, `error`) over a plain `fetch` stream: simple to read and parse, no extra library.
- Up-front problems (not signed in, invalid input, AI not configured, unknown conversation) return normal JSON errors before the stream starts.

## Phase 9 — MCP server

- The MCP server lives in `/mcp` inside the same package (not a separate package): it imports the agent's tool definitions and the database layer directly, so the web chat and MCP can never drift apart.
- It runs with `tsx --conditions=react-server`, which lets the shared server modules keep their `import "server-only"` guard (that package is a no-op under the `react-server` condition).
- MCP has no login, so the server acts as one existing app user named by `MCP_USER_LOGIN`; if that user doesn't exist it exits with a clear message. Plan limits and data scoping are the same as in the web app.
- Tool results are JSON text plus a `sources` list (ref → title, URL, repo, date), because MCP clients don't post-process `[ref]` markers.
- Tool inputs use the same zod schemas as the chat agent (the MCP SDK validates them first, and `runTool` validates again).
- stdout is reserved for the protocol: `@next/env`'s "Loaded env" message is silenced and all logs go to stderr. The documented launch command (`npm --prefix <dir> run -s mcp`) was verified end to end with the SDK's own stdio client, including on Windows via `cmd /c`.

## Phase 10 — SaaS plans and usage limits

- Plans are defined once in `src/lib/plans.ts` (shared by API and UI): Free = 5 tracked profiles and 20 chat messages per UTC day; Pro = 50 and 500 (Pro numbers are a sensible placeholder).
- The plan lives on `users.plan` (from migration 001); chat usage lives in `usage_counters` (migration 002). No extra migration was needed.
- Chat messages are counted with one atomic SQL statement (increment only while below the limit) before anything is written, so a blocked message creates no conversation, and parallel requests can't overshoot. A message is refunded if the AI fails before answering.
- The profile limit is checked in `refreshProfile()`, so the web API, the chat agent's `fetch_github_activity` tool and the MCP server all enforce it the same way. Refreshing an already-tracked profile is always allowed. (Two simultaneous "add" requests could in theory both pass the count check; with a 10/min GitHub rate limit per user this is an accepted, harmless edge case.)
- Limit errors are clear and specific: `403 plan_limit_profiles`, and `429 plan_limit_chat` with `Retry-After` until midnight UTC.
- Billing is a clearly marked stub (`src/server/billing.ts`, `POST /api/billing/checkout` → 501) with step-by-step notes for adding a real provider later. Nothing is ever charged.
- For trying the limits, `POST /api/billing/dev-plan` switches your own plan, but only outside production builds (it returns 404 in production; verified).
- Usage is shown by a small meter (dashboard and chat sidebars) that refreshes after actions that use quota, and on the `/billing` page.

## Phase 11 — Docker, CI and deploy

- Multi-stage Dockerfile on `node:22-alpine`: `deps` (npm ci) → `builder` (next build) → `runner` (standalone output only, non-root user, `HEALTHCHECK` on `/api/health`), plus a separate `migrator` target that runs `npm run migrate` once. No secrets are baked into any image; `.dockerignore` excludes every `.env*` except `.env.example`.
- docker-compose runs `db` (pgvector/pgvector:pg17) → `migrate` (waits for a healthy db) → `app` (waits for migrations to complete). Secrets come from an optional `.env`; the database URL is overridden to the container.
- Added `DATABASE_SSL=disable` (explicit opt-out) for private networks without TLS, used by compose. Remote databases still default to verified TLS (unit-tested).
- CI (GitHub Actions) has three jobs that need no secrets: lint/typecheck/test/build; migrations applied twice to a pgvector service container (second run must be a no-op); and both Docker targets built.
- Docker isn't installed on the development machine, so the Dockerfile was validated by simulating each stage exactly: build context per `.dockerignore` (no `.env`), `npm ci` from the lockfile, `next build` with no secrets, assembling the runner from the same paths the `COPY` lines use and running it (health check command, auth redirects, static assets and security headers all verified), and running the migrator's file layout against a fresh database. Compose and CI YAML were parsed and checked. The real `docker build` will first run in CI.
- Deploy target: Vercel Hobby + Neon (both free). Migrations are run explicitly (`npm run migrate` against the production URL) rather than inside the Vercel build, so a failed migration can never be half-applied by a build retry.
- `npm start` keeps using `next start` (works, with a harmless warning about standalone output) because it loads `.env`; production uses the standalone server via Docker or Vercel.
- `engines.node` is `>=22`, matching Docker, CI and the test tooling.
