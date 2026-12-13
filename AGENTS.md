# TapePulse — Real-Time Market & Macro Wire

Full-stack financial news terminal, economic calendar, live macro releases, crypto liquidations heatmap, Bitcoin halving tracker, global Debt Tracker, US national debt tracker, prediction markets, and global risk monitors.

## Architecture
- **Backend (`api/`):** FastAPI + SQLite (`tape-pulse.db` wire/market cache) + Supabase Postgres (`api/user_store.py` via `DATABASE_URL`) + WebSocket `/ws/stream` + background ingestion (`ingestor.py`, `world_sources.py`) on port `8004`.
- **Frontend (`web/`):** React + Vite + TypeScript + Tailwind CSS + Lucide + Recharts on port `5177`, proxying `/api` and `/ws` to `8004`.
- **Design & System Docs:** See `DESIGN.md` (UI/visual tokens) and `docs/DESIGN.md` (system architecture).

## Commands
```sh
uv sync
npm --prefix web install
uv run pytest -v tests/
npm --prefix web run lint
npm --prefix web run build

make start     # start backend :8004 and frontend :5177
make stop      # stop frontend and backend
make restart   # stop then start both
make status    # process & health check
make logs      # tail recent backend & frontend logs
```

## Feature Development & Testing (for AI Agents)

### 1. Codebase Map for New Features
- **Backend (`api/`):**
  - `api/main.py` — FastAPI app, REST endpoints, WebSocket `/ws/stream`, Pydantic schemas.
  - `api/db.py`, `api/user_store.py` — SQLite wire/market cache (`tape-pulse.db`) and Postgres/SQLite user persistence (`DATABASE_URL`).
  - `api/ingestor.py`, `api/world_sources.py`, `api/osint_risk.py`, `api/pulse_30d.py` — public data ingestion and monitors.
  - `api/ai_service.py` — NVIDIA NIM integration (reads `NVIDIA_API_KEY` from env only).
  - `api/billing.py`, `api/rate_limit.py`, `api/notifier.py` — Stripe billing, rate limiting, and SSRF-checked webhooks.
- **Frontend (`web/src/`):**
  - `web/src/types.ts` — TypeScript interfaces mirroring backend API payloads.
  - `web/src/api.ts` — API client (uses `VITE_API_BASE` in production, `/api` Vite proxy in dev).
  - `web/src/components/`, `web/src/lib/`, `web/src/App.tsx` — UI views and components.
- **Workflow:** For non-trivial features, use the `product-engineer` skill (scope, falsifiable success/guardrail metrics, usage-first design, instrumentation, release gate). Always keep `web/src/types.ts` and `web/src/api.ts` aligned with `api/main.py`.

### 2. Testing & Verification Gate
Run all checks locally before committing or deploying:
1. **Backend tests:** `uv run pytest -v tests/` (add new unit/API tests in `tests/test_api.py` or a new `tests/test_<feature>.py`; use `TAPE_PULSE_DISABLE_BG=1` or mocked/temp SQLite DBs so tests stay fast and deterministic).
2. **Frontend lint & typecheck/build:** `npm --prefix web run lint` (`oxlint`) and `npm --prefix web run build` (`tsc -b && vite build`).
3. **Local runtime smoke test:** `make restart && make status` and verify `/api/health` on `:8004` and UI rendering on `http://127.0.0.1:5177/`.
4. **Live production deploy:** Follow Quick Production Deploy below; never commit secrets or `docs/DEPLOY_LOCAL.md`.

## Deployment (Render backend + Vercel/Cloudflare frontend)

### Quick Production Deploy (for AI Agents)
1. Verify locally first: `uv run pytest -v tests/` and `npm --prefix web run build`.
2. Check local-only deployment IDs and CLI commands in `docs/DEPLOY_LOCAL.md` (gitignored, do not push).
3. Commit and `git push origin main` — Vercel automatically builds and deploys `web/` to production (`https://tape-pulse.vercel.app`). Do not run `vercel --prod` from inside `web/` because Vercel's Root Directory is already configured as `web`.
4. Trigger backend deploy on Render via CLI (`render deploys create <service-id> --confirm --wait` using the service ID in `docs/DEPLOY_LOCAL.md`).
5. Verify live health: check `https://tape-pulse.vercel.app` and `https://tapepulse-api.onrender.com/api/health`.

### Backend — Render (free web service)
1. Create a **Web Service** on Render, connect the `ajitsingh25/tape-pulse` repo, root directory `/`.
2. Build command: `uv sync`
3. Start command: `uv run uvicorn api.main:app --host 0.0.0.0 --port $PORT`
4. Set environment variables in Render dashboard:
   - `NVIDIA_API_KEY` — required for AI brief/playbook/shorts/perspective/translate/followup
   - `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_ID_MONTHLY` — required for live Pro subscriptions (omit for dev-mode)
   - `TAPE_PULSE_DB_PATH` — optional; defaults to `tape-pulse.db` next to the app (ephemeral disk on Render free tier resets on redeploy)
   - `TAPE_PULSE_DISABLE_BG=1` — optional; disables background ingestion if you only want on-demand endpoints
5. Add the Stripe webhook endpoint `https://<your-render-url>/api/billing/webhook` in the Stripe dashboard, listening to `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`.

### Frontend — Vercel or Cloudflare Pages
1. Connect the `web/` directory to Vercel (or Cloudflare Pages).
2. Build command: `npm ci && npm run build` (Vercel) or `npm run build` (Pages)
3. Output directory: `web/dist`
4. Set `VITE_API_BASE` if you need to point `/api` at a non-default backend; otherwise the Vite proxy routes `/api` and `/ws` to the local backend in dev.

### Environment variables summary
| Var | Required | Purpose |
|-----|----------|---------|
| `NVIDIA_API_KEY` | Yes (for AI) | NVIDIA NIM API key for Nemotron model |
| `STRIPE_SECRET_KEY` | Yes (for billing) | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Yes (for billing) | Stripe webhook signing secret |
| `STRIPE_PRICE_ID_MONTHLY` | Yes (for billing) | Stripe monthly price ID |
| `TAPE_PULSE_DB_PATH` | No | SQLite file location |
| `TAPE_PULSE_DISABLE_BG` | No | Set `1` to disable background ingestion |

## Guardrails
- Zero-key public APIs only; keep secrets out of the repo. The NVIDIA key is read from `NVIDIA_API_KEY` env only — no local `.env` fallback.
- Preserve accessibility semantics: native `<dialog>` for modals and mobile drawer, WCAG AA contrast in both dark and light themes.
- Webhook URLs are SSRF-checked (`api/notifier.py`); localhost/private IPs are rejected.
