# Phronesis

A JARVIS for your car. What he is, who he's for and every decision behind this repo: [docs/PLAN.md](docs/PLAN.md).

```
frontend/web       Next.js — driver web app and garage app (shadcn preset b5ptCtGbNj)
frontend/mobile    Expo — native Android and iPhone app
frontend/shared    Design tokens, API client, copy — used by both apps
backend            TypeScript (Hono) — auth, marketplace, payments, messaging, realtime, alerts
backend/database   PostgreSQL + pgvector migrations (dbmate); the backend owns the schema
ai-engine          Python (FastAPI) — Phronesis himself
ai-engine/data     R — scraping, cleaning, price models, training sets
```

## Run it

Needs Node 24, pnpm 10, Python with [uv](https://docs.astral.sh/uv/), Docker, and R for the data work.

```bash
cp .env.example .env
pnpm install
cd ai-engine && uv sync && cd ..
```

**Everything in Docker** (Postgres, migrations, backend, engine):

```bash
docker compose up --build
```

**One command for the full stack** — Docker services in the background (rebuilt when code changed), web dev server in the foreground on http://localhost:3001:

```bash
pnpm dev          # Postgres + migrations + backend (:4000) + engine (:8000), then web
pnpm dev:stop     # stop the app services; Postgres keeps running
```

The `data-pipeline` service (live data refresh) is not part of `pnpm dev`; start it with `docker compose up -d data-pipeline` when you want the scrapers looping.

**Or run services one by one** (Postgres still from Docker: `docker compose up postgres migrate`):

```bash
uv --directory ai-engine run uvicorn phronesis.main:app --reload --port 8000
pnpm dev:backend    # http://localhost:4000/health
pnpm dev:web        # http://localhost:3001
pnpm dev:mobile     # Expo; open in Expo Go or an emulator
```

The web app is the working product (intro, onboarding, Home, Account). The mobile app is still a placeholder that shows whether the backend, database and AI engine are reachable.

**Local sign-in codes** — phone codes aren't sent anywhere in dev; read them straight from the database (email codes go through Brevo, or the backend log without a key):

```bash
pnpm auth:code                    # last 5 codes, newest first
pnpm auth:code +256745767270     # just one number
```

## Deployed

Web on Vercel (https://phronesis-web.vercel.app), backend and engine on Render, database on Neon. Pushes to `main` deploy automatically; every new migration must also be applied to Neon by hand (`npx dbmate --env-file ../.env.neon ...` from `backend/`).

## Checks

```bash
pnpm typecheck
pnpm --filter @phronesis/web lint
uv --directory ai-engine run pytest
uv --directory ai-engine run ruff check .
```

## Conventions

- **Every client talks to the backend.** Only the AI engine talks to the model.
- **Schema changes are SQL migrations** in `backend/database/migrations` (`pnpm --filter @phronesis/backend db:new <name>`).
- **Colours come from the preset.** Web: `frontend/web/app/globals.css`. Mobile: `frontend/shared/src/tokens.ts` (the same values in hex). Change both together.
- **All user-facing words** live in `frontend/shared/src/copy/`, so adding Luganda means adding a file.
