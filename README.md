# GitHub User Activity Tracker

**Live demo:** https://github-user-activity-tracker.vercel.app

A full-stack AI SaaS. Sign in with GitHub, enter any GitHub username, and see that developer's recent activity (pushes, pull requests, issues, comments) on a dashboard. You get a short AI-written summary, and you can chat with the data in plain English ("What did she work on last week?", "Compare these two developers"). Every answer cites the real commits and PRs it came from.

> **Status:** All 11 phases are done. Decisions and their reasons are listed in [`DECISIONS.md`](DECISIONS.md).

## Features

- **Sign in with GitHub** (Auth.js). Every page and API route is protected.
- **Track developers:** enter a username to fetch their last ~90 days of public events (pushes with commit messages, PRs, reviews, issues, comments, releases).
- **Dashboard:** activity timeline, weekly activity chart, top repositories, languages and event-type counts.
- **AI summary:** a short Gemini-written overview, streamed as it's generated.
- **Chat:** ask questions in plain English. A tool-using agent searches the stored activity (pgvector), refreshes data from GitHub or compares developers, and answers with numbered citations linking to the real commits, PRs and issues.
- **MCP server:** the same tools for Claude Desktop and other MCP clients.
- **Plans:** Free and Pro limits enforced by the API, a usage meter, and a billing stub.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), TypeScript (strict), Tailwind CSS v4 |
| Backend | Next.js Route Handlers (`src/app/api/...`) |
| Database | Neon PostgreSQL + pgvector, raw SQL via `pg` (node-postgres), no ORM. Numbered `.sql` migrations in `/migrations` |
| Auth | Auth.js with GitHub OAuth |
| AI | Google Gemini via `@google/genai`, one key for chat, function calling and embeddings, all behind `src/server/ai.ts` |
| Embeddings | Gemini `gemini-embedding-2`, 768 dimensions, pgvector HNSW cosine index |
| Validation / security | zod, per-user rate limiting, secure headers, encrypted httpOnly session cookies |
| Tests | Vitest (external services mocked) |
| GitHub data | GitHub REST API `/users/{username}/events` |
| MCP | Standalone server in `/mcp` using `@modelcontextprotocol/sdk` |
| Ops | Docker, docker-compose, GitHub Actions |

## Local setup

Prerequisites: Node.js 22 or newer and npm. Docker is optional.

You'll need these free accounts and keys (all listed in [`.env.example`](.env.example)):

1. **Neon** (<https://console.neon.tech>): create a project, click *Connect*, turn on *Connection pooling*, and copy the string into `DATABASE_URL`.
2. **GitHub OAuth app** (<https://github.com/settings/developers> → *New OAuth App*): Homepage `http://localhost:3000`, callback `http://localhost:3000/api/auth/callback/github`. Put the Client ID and secret in `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET`.
3. **`AUTH_SECRET`**: run `npx auth secret`, or use any random string of 32 or more characters.
4. **Gemini API key** (<https://aistudio.google.com/apikey>) in `GEMINI_API_KEY`. Without it, the app still works except for summaries and chat, and search falls back to keywords.

```bash
npm install
cp .env.example .env      # then fill in the values above
npm run migrate           # creates the tables and enables pgvector
npm run dev               # http://localhost:3000
```

Smoke test: `curl http://localhost:3000/api/health` returns `{"status":"ok",...}`.

### Useful scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and serve (`next start` prints a harmless warning about standalone output; Docker and Vercel run the standalone server) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript type check (`tsc --noEmit`) |
| `npm test` / `npm run test:watch` | Unit tests (Vitest) |
| `npm run mcp` | Start the MCP server on stdio (see below) |
| `npm run migrate` | Apply pending SQL migrations |
| `npm run migrate:status` | List applied and pending migrations |
| `npm run db:up` / `npm run db:down` | Optional: start or stop a local Postgres container instead of Neon |

## Database

There's no ORM. The app talks to Postgres with plain SQL through [`pg`](https://node-postgres.com).

- **Migrations** live in [`migrations/`](migrations) as numbered files (`001_init.sql`, `002_…sql`). `npm run migrate` ([`scripts/migrate.ts`](scripts/migrate.ts)) applies the pending ones in order, each in its own transaction, and records them in a `schema_migrations` table with a checksum. If an applied file is later edited, the script stops with an error. To change the schema, add a new file; never edit an old one.
- **Access code** lives in [`src/server/db/`](src/server/db): a shared connection pool (`pool.ts`), a row type per table (`types.ts`), and small query functions per table (`users.ts`, `profiles.ts`, `activity.ts`, `conversations.ts`, `messages.ts`). Import it with `import { db } from "@/server/db"`. These modules are `server-only`, so they can never end up in a browser bundle.
- **Every query is parameterized** (`$1, $2, …`). User input is never concatenated into SQL. Bulk inserts pass arrays to `unnest()`, so the SQL text stays fixed.
- **Every query is scoped by user.** Functions take the signed-in `userId` and filter on it. One user can't read or write another user's profiles, events or conversations.
- **TLS:** connections to non-local hosts (Neon) always use TLS with certificate verification. `localhost` connections skip TLS, and `DATABASE_SSL=disable` turns it off for private networks like docker-compose.

### Schema

| Table | Purpose |
| --- | --- |
| `users` | People who sign in (GitHub id, login, plan `free`/`pro`) |
| `github_profiles` | GitHub accounts a user tracks (unique per user, case-insensitive login), with a `languages` jsonb breakdown |
| `activity_events` | Normalized events (type, repo, title, body, url, time, `details` jsonb) plus `embedding vector(768)` with an HNSW cosine index |
| `usage_counters` | Per-user, per-UTC-day counters for plan limits (e.g. chat messages) |
| `conversations` | Chat threads per user |
| `messages` | Chat messages with a `citations` jsonb array |
| `schema_migrations` | Bookkeeping for the migrate script |

## Environment variables

All variables are listed with comments in [`.env.example`](.env.example). None of them use the `NEXT_PUBLIC_` prefix, so none are sent to the browser.

| Variable | Used for | Where to get it |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection (Neon pooled string) | Neon dashboard → Connect → Connection pooling on |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Optional local Docker DB credentials | Choose your own |
| `AUTH_SECRET` | Signs and encrypts session cookies | `npx auth secret` |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | GitHub OAuth sign-in | <https://github.com/settings/developers> |
| `GEMINI_API_KEY` | Summaries, chat agent and embeddings | <https://aistudio.google.com/apikey> (free) |
| `GEMINI_MODEL` | Text model (default `gemini-3.5-flash-lite`) | — |
| `GEMINI_EMBEDDING_MODEL` | Embedding model (default `gemini-embedding-2`) | — |
| `MCP_USER_LOGIN` | Which app user the MCP server acts as | Your GitHub username |
| `GITHUB_TOKEN` | Optional: MCP server's own GitHub access | <https://github.com/settings/tokens> |
| `DATABASE_SSL` | Optional: `disable` for a database on a private network without TLS (set automatically by docker-compose) | — |

## API

All routes need a signed-in session and return JSON errors shaped like `{ "error": { "code", "message" } }`.

| Method & path | What it does |
| --- | --- |
| `GET /api/health` | Liveness check (public) |
| `GET /api/me` | Signed-in user and plan |
| `GET /api/profiles` | Profiles you track |
| `POST /api/profiles` `{ "username" }` | Fetch a GitHub user's recent activity and store it (201 new, 200 refreshed) |
| `GET /api/profiles/:login` | Dashboard data: profile, latest 100 events, top repos, weekly counts, counts by type |
| `DELETE /api/profiles/:login` | Stop tracking a profile and delete its events |
| `POST /api/profiles/:login/summary` | Streams (text/plain) a short Gemini summary of the stored activity |
| `POST /api/search` `{ query, username?, limit? }` | Semantic search over your stored events (keyword fallback if Gemini is unavailable) |
| `POST /api/chat` `{ message, conversationId? }` | Chat with the agent; streams NDJSON events (`conversation`, `tool`, `text`, `done` with citations, `error`) |
| `GET /api/conversations` | Your chats |
| `GET /api/usage` | Plan, limits and today's usage |
| `POST /api/billing/checkout` | **Billing stub**: always `501` until a payment provider is added |
| `POST /api/billing/dev-plan` `{ "plan": "free" \| "pro" }` | Development only: switch your own plan (404 in production) |
| `GET` / `DELETE /api/conversations/:id` | One chat's messages (with citations) / delete it |

GitHub errors are translated: unknown user → `404 github_not_found`, GitHub rate limit → `429 github_rate_limited` with `Retry-After`, network or GitHub outage → `502`.

## Plans and limits

| Plan | Tracked profiles | Chat messages per day | Price |
| --- | --- | --- | --- |
| Free | 5 | 20 | $0 |
| Pro | 50 | 500 | Not purchasable yet (billing is a stub) |

- Limits are enforced on the server. A 6th profile on Free returns `403 plan_limit_profiles`; the 21st chat message of the day returns `429 plan_limit_chat` with `Retry-After`. Daily counters reset at midnight UTC.
- The same limits apply to the chat agent's tools and to the MCP server.
- Usage is shown in the dashboard and chat sidebars and on the **Plan** page (`/billing`).
- **Billing is a stub.** `src/server/billing.ts` explains how to plug in a provider (checkout session, then a webhook calling `setPlanFromBilling`). In development you can switch plans from the Plan page to try the limits.

## MCP server (use the tools from Claude Desktop)

`mcp/server.ts` is a standalone [Model Context Protocol](https://modelcontextprotocol.io) server over **stdio**. It exposes the same three tools as the chat agent:

| Tool | What it does |
| --- | --- |
| `search_activity` | Semantic search over stored activity (`query`, optional `username`, `since_days`, `limit`) |
| `fetch_github_activity` | Fetch or refresh a GitHub user's activity and start tracking them (`username`) |
| `compare_users` | Compare 2–4 tracked users over the last N days (`usernames`, optional `days`) |

Results are JSON. Each event has a `ref`, and a `sources` list gives every ref's title and GitHub URL, so the client can cite real commits and PRs.

**It acts as one app user.** Sign in to the web app with GitHub once, then set `MCP_USER_LOGIN` to that GitHub username. Your tracked profiles, data and plan limits are shared with the web app. The server uses `DATABASE_URL` and `GEMINI_API_KEY` from `.env`. An optional `GITHUB_TOKEN` raises its GitHub rate limit.

Try it locally:

```bash
npm run mcp     # waits for an MCP client on stdin/stdout; logs go to stderr
```

**Claude Desktop:** open *Settings → Developer → Edit Config* (`claude_desktop_config.json`) and add the following, using the absolute path of this folder:

macOS / Linux:

```json
{
  "mcpServers": {
    "github-activity": {
      "command": "npm",
      "args": ["--prefix", "/absolute/path/to/github-user-activity-tracker", "run", "-s", "mcp"],
      "env": { "MCP_USER_LOGIN": "your-github-username" }
    }
  }
}
```

Windows (npm is a `.cmd` file, so start it through `cmd`):

```json
{
  "mcpServers": {
    "github-activity": {
      "command": "cmd",
      "args": ["/c", "npm", "--prefix", "C:\\path\\to\\github-user-activity-tracker", "run", "-s", "mcp"],
      "env": { "MCP_USER_LOGIN": "your-github-username" }
    }
  }
}
```

Restart Claude Desktop, and the three tools appear under the tools icon. `--prefix` makes npm run from the project folder, so `.env` and the TypeScript path aliases are found. `-s` keeps npm's own output off stdout, where it would break the protocol. Values in the config's `env` override `.env`.

## Security

- **Sign-in:** Auth.js with GitHub OAuth. Sessions are JWTs in an encrypted, httpOnly cookie (`Secure` on HTTPS, `SameSite=Lax`).
- **Every page and API route is protected.** `src/proxy.ts` redirects signed-out visitors to `/signin` and answers API calls with `401`. Each route also calls `requireUser()` before doing anything.
- **Secrets stay on the server.** No env variable uses the `NEXT_PUBLIC_` prefix. The user's GitHub token lives only inside the encrypted cookie and is read server-side; `/api/auth/session` never includes it.
- **Input validation:** every body and URL parameter is checked with zod (`src/lib/validation.ts`). Bodies are capped at 16 KB.
- **Rate limiting:** per-user limits per minute (reads 120, GitHub calls 10, AI calls 10) return `429` with `Retry-After`.
- **Headers:** Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, a strict Referrer-Policy, Permissions-Policy, and HSTS in production.
- **Errors:** unexpected errors are logged on the server and returned as a generic message, so no internals leak.

## Project structure

```text
src/
  app/                 Pages (/, /chat, /billing, /signin) and Route Handlers (app/api/...)
  components/          React UI: dashboard/, chat/, header, usage meter
  lib/                 Code shared by browser and server: zod schemas, plans, API types, formatters
  server/              Server-only code
    db/                Connection pool, row types, per-table query functions (raw SQL)
    github/            GitHub REST client and event normalizer
    rag/               Embedding job, similarity search and SQL builders
    agent/             Chat agent: tool loop, tools, citations
    ai.ts              The only module that talks to Gemini
    profiles-service.ts, usage.ts, billing.ts, http.ts, session.ts, ...
  auth.ts              Auth.js configuration
  proxy.ts             Route protection (Next 16 "proxy", formerly middleware)
mcp/server.ts          Standalone MCP server (stdio)
migrations/            Numbered .sql migrations
scripts/               migrate.ts and its helpers
docker/                Postgres init script
Dockerfile, docker-compose.yml, .github/workflows/ci.yml
```

## Testing

```bash
npm test
```

Unit tests (Vitest, next to the code as `*.test.ts`) cover event normalization, input validation, plan-limit checks, retry/backoff, similarity-search query building, citations, the agent loop, the GitHub client and the Gemini module. GitHub and Gemini are always mocked. The database layer, auth, streaming, MCP and the Docker build were also verified end to end against Neon during development (see `DECISIONS.md`).

## Roadmap: where each phase lives

| # | Phase | Status | Main code |
| --- | --- | --- | --- |
| 1 | Foundation | ✅ Done | `src/app`, `docker-compose.yml`, `.env.example`, `src/app/api/health/route.ts` |
| 2 | Database schema and migrations | ✅ Done | `migrations/`, `scripts/migrate.ts`, `src/server/db/` |
| 3 | Auth and security | ✅ Done | `src/auth.ts`, `src/proxy.ts`, `src/server/session.ts`, `src/server/http.ts`, `src/server/rate-limit.ts`, `src/lib/validation.ts`, `next.config.ts` (headers) |
| 4 | GitHub integration | ✅ Done | `src/server/github/client.ts`, `src/server/github/normalize.ts`, `src/server/profiles-service.ts`, `src/app/api/profiles/` |
| 5 | Dashboard UI | ✅ Done | `src/app/page.tsx`, `src/components/dashboard/` (search, timeline, top repos, languages, weekly SVG chart) |
| 6 | AI summary (streaming) | ✅ Done | `src/server/ai.ts`, `src/server/retry.ts`, `src/server/prompts.ts`, `src/app/api/profiles/[login]/summary/route.ts`, `src/components/dashboard/summary-panel.tsx` |
| 7 | Embeddings and RAG | ✅ Done | `src/server/rag/` (embedding job, search, SQL builders), `src/server/ai.ts` (`embedTexts`), `src/app/api/search/route.ts` |
| 8 | Chat agent with citations | ✅ Done | `src/server/agent/` (loop, tools, citations), `src/app/api/chat/route.ts`, `src/app/api/conversations/`, `src/components/chat/` |
| 9 | MCP server | ✅ Done | `mcp/server.ts` (reuses `src/server/agent/tools.ts`) |
| 10 | SaaS plans and usage limits | ✅ Done | `src/lib/plans.ts`, `src/server/usage.ts`, `src/server/billing.ts` (stub), `src/app/api/usage/`, `src/app/api/billing/`, `src/app/billing/page.tsx`, `src/components/usage-meter.tsx` |
| 11 | Docker, CI and deploy | ✅ Done | `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.github/workflows/ci.yml`, this README |

## Docker

The `Dockerfile` builds a small production image from Next.js's standalone output: a non-root user, a health check on `/api/health`, and no secrets baked in. A separate `migrator` target runs the SQL migrations once.

Run the whole stack locally (Postgres + pgvector, migrations, app):

```bash
cp .env.example .env     # fill in AUTH_* and GEMINI_API_KEY; DATABASE_URL is overridden for the container
docker compose up --build
# -> http://localhost:3000   (register a GitHub OAuth app with this callback URL)
```

Or build and run only the app image against Neon:

```bash
docker build -t activity-tracker .
docker run --rm -p 3000:3000 --env-file .env activity-tracker
```

`DATABASE_SSL=disable` is set automatically inside docker-compose, because the private container network has no TLS. Every other non-local database always uses verified TLS.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request, and needs no secrets:

1. **checks**: `npm ci`, lint, typecheck, unit tests, production build.
2. **migrations**: applies every migration to a throwaway Postgres + pgvector service container, then checks that a second run changes nothing.
3. **docker**: builds the `runner` and `migrator` images.

## Deploying to Vercel (Hobby) with Neon

Vercel's free Hobby plan (for personal, non-commercial projects) plus Neon's free tier run this app at no cost.

1. **Database.** In Neon, create a project (or use the one from local setup, ideally on a separate `production` branch). Copy the **pooled** connection string. Then apply the schema from your machine:
   ```bash
   DATABASE_URL="<production pooled string>" npm run migrate
   ```
   Re-run this whenever you add a migration, before deploying the code that needs it.
2. **GitHub OAuth app for production.** At <https://github.com/settings/developers>, create a second OAuth app:
   - Homepage URL: `https://<your-app>.vercel.app`
   - Callback URL: `https://<your-app>.vercel.app/api/auth/callback/github`
3. **Vercel project.** Push this repository to GitHub, then on <https://vercel.com/new> import it. The Next.js preset needs no changes.
4. **Environment variables** (Project → Settings → Environment Variables, Production):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon pooled connection string |
   | `AUTH_SECRET` | A new random secret (`npx auth secret`) |
   | `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | From the production OAuth app |
   | `GEMINI_API_KEY` | From <https://aistudio.google.com/apikey> |
   | `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL` | Optional overrides |

   You can also install Neon's Vercel integration to fill in `DATABASE_URL`. Make sure it points at the pooled host (`-pooler`).
5. **Deploy**, then open the site and sign in with GitHub.

Notes:
- **Long requests:** the chat route asks for up to 60 seconds (`maxDuration`) because tool calls can be slow. That's within Hobby's limits.
- **Rate limits:** the per-minute API limits are kept in memory, so each serverless instance counts separately. The plan limits (profiles, daily chat messages) are stored in Postgres and are exact everywhere.
- **Other hosts:** the Docker image runs on any container host (Railway, Fly.io, Render, a VPS). Set the same environment variables and run the `migrator` image (or `npm run migrate`) once per release.
