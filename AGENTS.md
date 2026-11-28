# TapePulse — Real-Time Market & Macro Wire

Full-stack financial news terminal, economic calendar, live macro releases, crypto liquidations heatmap, Bitcoin halving tracker, US national debt tracker, prediction markets, and global risk monitors.

## Architecture
- **Backend (`api/`):** FastAPI + SQLite (`tape-pulse.db`) + WebSocket `/ws/stream` + multi-source background ingestion (`ingestor.py`, `world_sources.py`) on port `8004`.
- **Frontend (`web/`):** React + Vite + TypeScript + Tailwind CSS + Lucide + Recharts (`Shell.tsx`, `NewsTerminalPage.tsx`, `WorldSignalsPane.tsx`) on port `5177`, proxying `/api` and `/ws` to `8004`.
- **System Design:** See `docs/DESIGN.md`.

## Commands
```sh
uv sync
uv run pytest tests/
npm --prefix web run build
make start   # starts backend :8004 and frontend :5177
make stop
```

## Guardrails
- Keep secrets out of the repo; external feeds are unauthenticated public APIs with deterministic offline seed fallbacks.
- Preserve accessibility semantics: native `<dialog>` for modals and mobile drawer, WCAG AA contrast in both dark and light themes.
