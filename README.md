# TapePulse — Real-Time Market & Macro Wire

Real-time financial news terminal and macro/crypto market intelligence suite built with FastAPI, SQLite, WebSockets, React, TypeScript, Tailwind CSS, and Recharts.

## Features
- **Top Command Shell & Market Pulse:** Horizontal navigation bar, Obsidian Cobalt & Amber dark theme + Swiss Editorial Paper light theme, scrolling Binance crypto + Yahoo Finance macro tickers (`S&P500`, `NASDAQ`, `GOLD`, `WTI OIL`, `US10Y`, `VIX`), and Alternative.me Fear & Greed Index badge.
- **3-Pane News Wire (`/`):** Signal Desks presets (`Fed & Rates`, `Bitcoin & Crypto`, `Macro & CPI`, `Tech & AI`, `Geopolitics`, `Cyber & Infra`, `Energy & Shipping`), 34 verified live RSS feeds, boolean & structured query parser (`AND`, `OR`, `-term`, `"phrase"`, `filter.source:`, `filter.ticker:`, `query.text:`), alert detail modal (`/alert/:id`), and right-docked `Calendar` | `Polymarket` | `World Risk` tabs.
- **Economic Calendar (`/economic-calendar`):** Searchable macro schedule with interactive monthly calendar grid, category filters, and live release indicators.
- **Live Releases (`/releases`):** Real-time macro indicator prints (`Actual`, `Forecast`, `Previous`, delta) and FAQ.
- **Crypto Liquidations (`/liquidations`):** 24h KPI strip, interactive Treemap heatmap (`Assets`, `Exchanges`, `Exchange > Asset`), per-minute & historical charts, 12-exchange breakdown, and filtered live liquidation stream.
- **Bitcoin Halving (`/bitcoin-halving`):** Live countdown to block `#1,050,000`, cycle progress, live BTC price, multi-tab block/time/reward charts, and mined blocks table.
- **US Debt (`/us-debt`):** Live ticking US national debt and fiscal year spending counters, debt ceiling chart (`Debt`, `Daily Change`, `Monthly Deficit`), and Treasury comparison reports.

## Quick Start

```sh
cd projects/watcher-guru
uv sync
npm --prefix web install
make start
```

Open `http://127.0.0.1:5177/`.
