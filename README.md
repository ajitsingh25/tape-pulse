# TapePulse — Real-Time Market & Macro Wire

Real-time global news and market intelligence suite built with FastAPI, SQLite wire cache, Supabase Postgres user store, WebSockets, React, TypeScript, Tailwind CSS, and Recharts.

## Features
- **Top Command Shell & Market Pulse:** Editorial Charcoal dark and Swiss Paper light themes, live Binance crypto + Yahoo Finance macro tickers (`S&P500`, `NASDAQ`, `GOLD`, `WTI OIL`, `US10Y`, `VIX`), and Fear & Greed Index badge.
- **Editorial Magazine & Wire Desk (`/`):** Flipboard-inspired `Magazine` default view plus compact `Wire` mode, 84 verified zero-key RSS feeds, editorial bias/factuality tags and multi-source clustering, clickable `#Topic` strip, `Tools & Filters` drawer (`Country`, `Signal Desk`, `Blindspot`, `Watchlist`, `Movers`, `My Pulse`, `Playbook`, `30d Pulse`, `Polymarket`, `World Risk`), `Saved` reading list, Audio Squawk + browser notifications, and boolean/structured query parser.
- **Economic Calendar (`/economic-calendar`):** Searchable macro schedule with country and category filters, monthly calendar grid, and live release indicators.
- **Live Releases (`/releases`):** Real-time macro indicator prints (`Actual`, `Forecast`, `Previous`, delta).
- **Crypto Liquidations (`/liquidations`):** 24h KPI strip, interactive Treemap heatmap, per-minute & historical charts, per-exchange breakdown (live OKX + Bybit streams), and live liquidation stream.
- **Bitcoin Halving (`/bitcoin-halving`):** Live countdown to block `#1,050,000`, cycle progress, BTC price, and mined blocks table.
- **Debt Tracker (`/debt-tracker`) & US Debt (`/us-debt`):** Global Debt-to-GDP and estimated sovereign debt for the top 15 GDP economies (IMF WEO via DBnomics + World Bank API), plus live ticking US national debt and Treasury comparison reports.

## Setup

```sh
cd projects/tape-pulse
uv sync
npm --prefix web install
```

## Start & Stop

```sh
# Start both backend (:8004) and frontend (:5177)
make start

# Stop both
make stop

# Restart both
make restart

# Check status and logs
make status
make logs
```

Individual service targets: `make backend-start`, `make backend-stop`, `make backend-restart`, `make frontend-start`, `make frontend-stop`, `make frontend-restart`.

Open `http://127.0.0.1:5177/`.

## Verify

```sh
uv run pytest -v tests/
npm --prefix web run build
```

## Free Split Deployment (Cloudflare Pages / Vercel + Render / Koyeb)
1. **Backend (Render or Koyeb Free Tier):** Deploy repo root using `Dockerfile` (or `render.yaml` on Render). Set `NVIDIA_API_KEY` (optional, for AI features) and `CORS_ORIGINS` (your frontend URL).
2. **Frontend (Cloudflare Pages / Vercel / Netlify):** Build `web/` (`npm install && npm run build`, output `web/dist`), set `VITE_API_BASE` to your backend URL (e.g. `https://tapepulse-api.onrender.com`). SPA routing is preconfigured via `web/public/_redirects` and `web/vercel.json`.

