# GitHub User Activity Tracker

A full-stack AI SaaS. Sign in with GitHub, enter any GitHub username, and see that developer's recent activity (pushes, pull requests, issues, comments) on a dashboard. You get a short AI-written summary, and you can chat with the data in plain English ("What did she work on last week?", "Compare these two developers"). Every answer cites the real commits and PRs it came from.

> **Status:** Phase 1 of 11 (foundation) is done. Later sections of this README fill in as each phase lands.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), TypeScript (strict), Tailwind CSS v4 |
| Backend | Next.js Route Handlers (`src/app/api/...`) |
| Database | PostgreSQL + pgvector |
| Auth | Auth.js with GitHub OAuth |
| LLM | Anthropic Claude via `@anthropic-ai/sdk` (model from `ANTHROPIC_MODEL`) |
| Embeddings | Voyage AI `voyage-3.5` (1024 dimensions) |
| GitHub data | GitHub REST API `/users/{username}/events` |
| MCP | Standalone server in `/mcp` using `@modelcontextprotocol/sdk` |
| Ops | Docker, docker-compose, GitHub Actions |

## Local setup

Prerequisites: Node.js 20.9 or newer, npm, and Docker Desktop (for the local database).

```bash
# 1. Install dependencies
npm install

# 2. Create your env file and fill in the values (see "Environment variables")
cp .env.example .env

# 3. Start Postgres + pgvector
npm run db:up

# 4. Run the app
npm run dev        # http://localhost:3000
```

Smoke test: `curl http://localhost:3000/api/health` returns `{"status":"ok",...}`.

### Useful scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript type check (`tsc --noEmit`) |
| `npm run db:up` / `npm run db:down` | Start or stop the local Postgres container |

## Environment variables

All variables are listed with comments in [`.env.example`](.env.example). None of them use the `NEXT_PUBLIC_` prefix, so none are sent to the browser.

| Variable | Used for | Where to get it |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection | Default matches `docker-compose.yml` |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Local DB container credentials | Choose your own |
| `AUTH_SECRET` | Signs and encrypts session cookies | `npx auth secret` |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | GitHub OAuth sign-in | <https://github.com/settings/developers> |
| `ANTHROPIC_API_KEY` | Claude summaries and chat | <https://console.anthropic.com/settings/keys> |
| `ANTHROPIC_MODEL` | Claude model id (default `claude-sonnet-5-5`) | — |
| `VOYAGE_API_KEY` | Embeddings | <https://dashboard.voyageai.com/> |
| `VOYAGE_MODEL` | Embedding model (default `voyage-3.5`) | — |
| `GITHUB_TOKEN` | MCP server's own GitHub access | <https://github.com/settings/tokens> |

## Project structure

```text
src/
  app/            Pages, layouts and Route Handlers (app/api/...)
  components/     React UI components
  lib/            Shared code that is safe on both server and client
  server/         Server-only modules (database, GitHub client, Claude, embeddings)
mcp/              Standalone MCP server (Phase 9)
docker/           Container support files (Postgres init script)
docker-compose.yml
```

## Roadmap: where each phase lives

| # | Phase | Status | Main code |
| --- | --- | --- | --- |
| 1 | Foundation | ✅ Done | `src/app`, `docker-compose.yml`, `.env.example`, `src/app/api/health/route.ts` |
| 2 | Database schema and migrations | ⏳ | — |
| 3 | Auth and security | ⏳ | — |
| 4 | GitHub integration | ⏳ | — |
| 5 | Dashboard UI | ⏳ | — |
| 6 | AI summary (streaming) | ⏳ | — |
| 7 | Embeddings and RAG | ⏳ | — |
| 8 | Chat agent with citations | ⏳ | — |
| 9 | MCP server | ⏳ | — |
| 10 | SaaS plans and usage limits | ⏳ | — |
| 11 | Docker, CI and deploy | ⏳ | — |

## Deployment

Covered in Phase 11.
