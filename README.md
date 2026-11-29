# TapePulse — Real-Time Market & Macro Wire

Real-time financial news terminal and macro/crypto market intelligence suite built with FastAPI, SQLite, WebSockets, React, TypeScript, Tailwind CSS, and Recharts.

## Features
- **Top Command Shell & Market Pulse:** Dark (`Obsidian Cobalt & Amber`) and light (`Swiss Editorial Paper`) themes, live Binance crypto + Yahoo Finance macro tickers (`S&P500`, `NASDAQ`, `GOLD`, `WTI OIL`, `US10Y`, `VIX`), and Fear & Greed Index badge.
- **3-Pane News Wire (`/`):** Signal Desks presets, 39 verified zero-key RSS feeds (including regional Asia, Africa, Middle East, Europe, and US wires), country filter (`All`, `United States`, `Europe`, `United Kingdom`, `Middle East`, `China`, `Japan`, `India`, `Australia`, `Canada`, `Asia-Pacific`, `Africa`, `Global`), boolean/structured query parser (`filter.source:`, `filter.ticker:`, `filter.country:`, `filter.category:`, `query.text:`), alert detail modal (`/alert/:id`), and right-docked `Calendar` | `Polymarket` | `World Risk` tabs.
- **Economic Calendar (`/economic-calendar`):** Searchable macro schedule with country and category filters, monthly calendar grid, and live release indicators.
- **Live Releases (`/releases`):** Real-time macro indicator prints (`Actual`, `Forecast`, `Previous`, delta).
- **Crypto Liquidations (`/liquidations`):** 24h KPI strip, interactive Treemap heatmap, per-minute & historical charts, 12-exchange breakdown, and live liquidation stream.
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
