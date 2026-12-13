# TapePulse — System Design

## 1. Market & Terminal Architecture

TapePulse is a real-time financial news terminal and macro/crypto market intelligence platform combining Flipboard-inspired editorial magazine cards, high-density wire scanning, live multi-source public feeds, and multi-panel command workflows.

### Core Modules & Live Sources
1. **Top Command Shell & Live Market Pulse Ribbon**
   - Top horizontal navigation (`News Terminal`, `Economic Calendar`, `Live Releases`, `Crypto Liquidations`, `Bitcoin Halving`, `Debt Tracker`, `US Debt`), Pro status, theme switch (`Editorial Charcoal` dark / `Swiss Paper` light), settings, and auth controls, plus mobile `<dialog>` navigation drawer.
   - Live scrolling Market Pulse strip combining Alternative.me Fear & Greed Index, Binance 24h crypto tickers, and Yahoo Finance macro/equity/commodity quotes (`S&P500`, `NASDAQ`, `GOLD`, `WTI OIL`, `US10Y`, `VIX`).
2. **Editorial Magazine & Wire Desk (`/`) + Right Intelligence Dock**
   - Left Signal Desks rail (`All Wire`, `Fed & Rates`, `Bitcoin & Crypto`, `Macro & CPI`, `Tech & AI`, `Geopolitics`, `Cyber & Infra`, `Energy & Shipping`), custom feeds, and query tools.
   - Center feed aggregating 67 verified zero-key RSS feeds (Reuters, Bloomberg, WSJ, FT, Economist, CNBC, SEC, AP, CoinDesk, The Block, Decrypt, Blockworks, Federal Reserve, ECB, BOE, BBC, Al Jazeera, France24, DW, SCMP, Japan Times, Bangkok Post, Dawn Pakistan, The Hindu Business, AllAfrica, Daily Nation, TechCrunch, Wired, IEEE Spectrum, The Verge, Krebs, CISA) with OpenGraph `og:image` thumbnail enrichment (`api/image_enrichment.py`).
   - Dual view modes (`Magazine` default with 50/50 Lead Story split + 2-column visual cards, and `Wire` compact list), clickable `#Topic` strip, country/region filter, Saved reading list, and browser-native Audio Squawk.
   - Right dock tabbed across Economic Calendar, Polymarket Gamma prediction odds, and Global Risk (Cloudflare/GitHub/OpenAI/Claude health, CoinGecko stablecoin pegs, USGS M4.5+ earthquakes).
3. **Economic Calendar (`/economic-calendar`) & Docked Sidebar**
   - Day-grouped macro events (`Today`, `Tomorrow`, upcoming dates) with `FCST`, `PREV`, country/category tags, and `Live release` flags.
   - Full view adds an interactive monthly calendar grid with country, category, and `Live releases only` filters.
4. **Live Releases (`/releases`)**
   - Real-time macro print comparison (`Actual`, `Forecast`, `Previous`, delta) sorted with released BLS/macro prints first, live upcoming countdown, and `All` / `Released` / `Upcoming` tabs.
5. **Crypto Liquidations (`/liquidations`)**
   - 24h KPI strip, interactive Treemap heatmap (`Assets`, `Exchanges`, `Exchange > Asset`), per-minute & historical charts, per-exchange breakdown, and live OKX + Bybit WebSocket liquidation stream.
6. **Bitcoin Halving (`/bitcoin-halving`)**
   - Live countdown to block `#1,050,000`, cycle progress bar, live BTC price, interactive chart (`Blocks`, `Block Time`, `Predicted Date`, `Reward`), and `Latest Blocks Mined` table.
7. **Global Debt Tracker (`/debt-tracker`) & US Debt (`/us-debt`)**
   - Top 15 GDP economies sovereign debt-to-GDP, estimated debt ($T), GDP ($T), YoY change, and risk tier via IMF WEO (DBnomics) + World Bank API.
   - Live per-second ticking `US National Debt` and `Gov Spending (Fiscal Year)` counters, multi-mode historical chart, and Treasury comparison reports.

---

## 2. System Architecture

```mermaid
flowchart LR
  subgraph Sources["External Public Feeds (Zero-Key + Seed Fallback)"]
    RSS["67 Global RSS Feeds + OG Images"]
    MACRO["IMF WEO (DBnomics) + World Bank + BLS"]
    TREASURY["US Treasury Fiscal Data API"]
    MEMPOOL["Mempool.space / BTC Price"]
    LIQ["OKX + Bybit WebSocket Liquidations"]
  end

  subgraph Backend["FastAPI Backend (:8004)"]
    ING["Async Ingestor & Image Enricher"]
    QP["Boolean & Country Query Engine"]
    AUTH["Session Auth & User Settings"]
    DB[("SQLite (tape-pulse.db)")]
    WS["WebSocket Hub (/ws/stream)"]
  end

  subgraph Frontend["React + Vite + TS (:5177)"]
    SHELL["Command Shell + Theme + Drawer"]
    TERM["Magazine / Wire + TopicStrip + Alert Dialog"]
    CAL["Calendar + Live Releases"]
    DATA["Liquidations Treemap + Charts"]
    TRACK["Debt Tracker + BTC Halving + US Debt"]
  end

  Sources --> ING --> DB
  ING --> WS
  DB --> QP --> Frontend
  AUTH --> DB
  WS --> Frontend
```

- **Ports (per `CONTRACT.md`):** Backend `127.0.0.1:8004`, Frontend `127.0.0.1:5177` (Vite proxies `/api` and `/ws` to `8004`).
- **Lifecycle:** Managed via `make start`, `make stop`, `make restart`, `make status`, and `make logs`.
