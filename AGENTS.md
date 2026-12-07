# TapePulse — Real-Time Market & Macro Wire

Full-stack financial news terminal, economic calendar, live macro releases, crypto liquidations heatmap, Bitcoin halving tracker, global Debt Tracker, US national debt tracker, prediction markets, and global risk monitors.

## Architecture
- **Backend (`api/`):** FastAPI + SQLite (`tape-pulse.db`) + WebSocket `/ws/stream` + background ingestion (`ingestor.py`, `world_sources.py`) on port `8004`.
- **Frontend (`web/`):** React + Vite + TypeScript + Tailwind CSS + Lucide + Recharts on port `5177`, proxying `/api` and `/ws` to `8004`.
- **System Design:** See `docs/DESIGN.md`.

## Commands
```sh
uv sync
npm --prefix web install
uv run pytest -v tests/
npm --prefix web run build

make start     # start backend :8004 and frontend :5177
make stop      # stop frontend and backend
make restart   # stop then start both
make status    # process & health check
make logs      # tail recent backend & frontend logs
```

## Guardrails
- Zero-key public APIs only; keep secrets out of the repo.
- Preserve accessibility semantics: native `<dialog>` for modals and mobile drawer, WCAG AA contrast in both dark and light themes.
- Local deployment details (Vercel/Render IDs, URLs, and CLI commands) live in `docs/DEPLOY_LOCAL.md` (gitignored, local-only).
