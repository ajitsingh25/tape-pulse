# TapePulse — System Design

TapePulse is a real-time market & macro wire: a financial news terminal with an editorial magazine view, a high-density wire view, live multi-source public feeds, macro/OSINT intelligence panels, an AI cross-signal Playbook, and an MCP surface for agents.

## 1. Product surfaces

1. **Command shell (header)**
   - Navigation: `News`, `Playbook`, `Calendar`, `Releases`, `Liquidations`, and a `Macro Data` menu (`Global Debt`, `US Debt`, `BTC Halving`), plus Ko-fi support, Pro, theme (`Editorial Charcoal` / `Swiss Paper`), settings, and auth. A native `<dialog>` drawer replaces the nav on mobile.
   - Market pulse ribbon: Fear & Greed pinned on the left, then a slow marquee of Binance crypto tickers and Yahoo macro quotes (`S&P500`, `NASDAQ`, `GOLD`, `WTI OIL`, `US10Y`, `VIX`, `DXY`, `EUR/USD`). Marquee pauses on hover/focus, respects reduced motion, and is static at ≥1280px.

2. **Wire desk (`/`) + intelligence & discovery tools**
   - Category tabs (All, Finance, Crypto, Stocks, Politics, Tech, Saved, custom feeds), boolean query search (`filter.source:`, `filter.ticker:`, `filter.category:`, `filter.country:`, `query.text:`, `OR`/`AND`, negation, quotes), and a single-row mobile-friendly toolbar (`Latest` / `Top` / `For You`, `Wire` / `Magazine`, `Breaking`, `Squawk`, `AI Brief`, `Tools & Filters`).
   - Expandable `Tools & Filters` drawer: country filter, signal-desk presets, `Blindspot` (single-source under-reported stories), `Watchlist` keyword alerts (Web Audio chime + browser notifications), `Movers` (`/api/movers` live crypto/macro movers linked to news catalysts), `My Pulse` (local reading stats), `Playbook`, `30d Pulse`, and `Polymarket` / `World Risk`.
   - Cards expose source, editorial bias/factuality tag (`api/source_bias.py`), expandable related coverage (`api/dedupe.py`), country, age, tickers, save, multi-platform Share (site URL `/alert/{id}`; `/share/alert/{id}` still serves per-story OpenGraph HTML for crawlers), `Copy X Thread` inside the detail modal, and an "Ask in ChatGPT/Claude" menu. Missing or hotlink-blocked images fall back to a labeled stock photo (Pexels pool) or a text-first card.
   - Intelligence modal: Polymarket odds (across economy, finance, politics, and crypto tags), World Risk (OSINT stress index, cloud/AI infra health, stablecoins, USGS earthquakes), Economic Calendar.

3. **Economic calendar (`/economic-calendar`)**: month grid plus a day-grouped list with Upcoming / All / Past, country, category, importance and live-release filters. Times are UTC.

4. **Live releases (`/releases`)**: 10 BLS US macro series, ECB Eurozone HICP & Main Refinancing Rate, US Treasury auctions & Monthly Statement, and ForexFactory scheduled prints with actual / forecast / previous, delta, All / Released / Upcoming tabs, and a `Print Chime` audio/browser notification toggle.

5. **Crypto liquidations (`/liquidations`)**: KPI strip, treemap (`Assets`, `Exchanges`, `Exchange > Asset`), per-minute and historical buckets, per-exchange breakdown and a live stream from the **OKX and Bybit** public WebSockets.

6. **Bitcoin halving (`/bitcoin-halving`)**: countdown and progress to the next halving derived from the live height, block reward by era, BTC price, chart tabs and recent blocks from Mempool.space.

7. **Global debt tracker (`/debt-tracker`)**: debt-to-GDP, estimated debt, GDP and risk tier for the top 15 economies using the latest IMF WEO vintage on DBnomics plus World Bank data.

8. **US debt (`/us-debt`)**: live national-debt estimate anchored to the Treasury "Debt to the Penny" print, fiscal-year outlays and monthly deficits from the Monthly Treasury Statement, and recent daily statements.

9. **Market Playbook (`/playbook`)**: cross-signal synthesis of prices, Polymarket odds, liquidation skew, calendar catalysts and the wire (NVIDIA NIM when configured, deterministic fallback otherwise), with regime context, what changed, regime/theme conviction scores and a scenario watchlist.

## 2. Architecture

```mermaid
flowchart LR
  subgraph Sources["Public zero-key sources"]
    RSS["84 RSS feeds + og:image"]
    MACRO["Yahoo quotes, Binance, Fear & Greed, Mempool"]
    CAL["ForexFactory calendar, BLS, ECB, US Treasury auctions"]
    GOV["US Treasury Fiscal Data (debt, MTS)"]
    WORLD["Polymarket, USGS, CoinGecko, status pages, IMF WEO, World Bank"]
    LIQ["OKX + Bybit liquidation WebSockets"]
    IMG["Pexels stock images"]
  end

  subgraph Backend["FastAPI backend (:8004)"]
    ING["Async ingestor, image enrichment"]
    DB[("SQLite tape-pulse.db: alerts, liquidations, kv_state")]
    UDB[("Postgres (Supabase): users, sessions, settings, feeds, keys")]
    AI["NVIDIA NIM with fallbacks"]
    WS["WebSocket hub /ws/stream"]
    MCP["MCP /mcp + API keys"]
  end

  subgraph Frontend["React + Vite + TS (:5177)"]
    SHELL["Shell, theme, drawer"]
    TERM["Wire / Magazine, alert modal"]
    PAGES["Playbook, Calendar, Releases, Liquidations, Halving, Debt"]
  end

  Sources --> ING --> DB
  ING --> WS --> Frontend
  DB --> Frontend
  UDB --> Frontend
  AI --> Frontend
  MCP --> DB
```

- **Backend**: FastAPI (`api/`). Market data in SQLite; user state (users, sessions, settings, custom feeds, webhooks, API keys) in Postgres when `DATABASE_URL` is set (`api/user_store.py`), otherwise the same SQLite file. Sessions are HMAC-signed tokens (`tp1.…`) backed by the sessions table.
- **Ingestion**: background loop on a 30s tick (batched 28-feed RSS rotation, calendar, BLS/ECB/Treasury, market pulse, world signals) plus liquidation WebSocket listeners. `TAPE_PULSE_DISABLE_BG=1` disables it (used by tests).
- **Story ranking** (`api/story_rank.py`): deterministic per-story importance from source authority, event vocabulary, detected tickers, quantified moves and routine-content penalties; breaking requires a hard event plus a high score and is capped per hour; ticker aliases power `$LEN` / `filter.ticker:LEN` search. Recent rows are recalibrated once per `STORY_RANK_VERSION` at startup.
- **Quotes**: `/api/quotes?symbols=LEN,NVDA` returns cached (60s) Yahoo Finance price and % change for ticker chips; the market strip in the header reads `/api/market-pulse` (Binance + Yahoo) with an as-of timestamp.
- **Syndication & Sharing**: `/share/alert/{id}` (per-story OpenGraph HTML + SPA redirect), `/api/digest.txt`, `/api/digest.rss`, `/api/feeds/opml`, `/llms.txt`, and `/sitemap.xml`.
- **Access tiers**: free tier has a 5-minute wire delay, a 20-story anonymous cap and 12 AI calls/min; Pro removes the delay and unlocks webhooks, API keys, MCP tool calls and 60 AI calls/min.
- **Frontend**: React 19 + Vite + TypeScript + Tailwind 4 + Recharts (`web/src`), with per-route prerendered shells for crawlers (`web/scripts/prerender.mjs`).
- **Deployment**: backend on Render (Docker), frontend on Vercel. Ports locally: backend `127.0.0.1:8004`, frontend `127.0.0.1:5177` (`CONTRACT.md`); lifecycle via `make start|stop|restart|status|logs`.

## 3. Known constraints

- SQLite is single-writer and, on Render's free tier, lives on an ephemeral disk: market history and API-key/session rows in SQLite reset on deploy unless a disk is attached (`TAPE_PULSE_DB_PATH`) or everything moves to Postgres.
- The process is single-instance by design: rate limits, caches, the WebSocket hub and ingestion all live in memory.
- Prediction-market and news sentiment are keyword/heuristic driven; they are directional hints, not calibrated probabilities.
