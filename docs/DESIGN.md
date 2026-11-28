# TapePulse — System Design

## 1. Market & Terminal Architecture

TapePulse is a real-time financial news wire and macro/crypto market intelligence platform designed around high-density scanning, live multi-source public feeds, and multi-panel command workflows.

### Core Modules & Live Sources
1. **Top Command Shell & Live Market Pulse Ribbon**
   - Top horizontal navigation (`News Terminal`, `Economic Calendar`, `Live Releases`, `Crypto Liquidations`, `Bitcoin Halving`, `US Debt`), Pro status, theme switch (`Obsidian Cobalt` dark / `Swiss Paper` light), settings, and auth controls, plus mobile `<dialog>` navigation drawer.
   - Live scrolling Market Pulse strip combining Alternative.me Fear & Greed Index, Binance 24h crypto tickers, and Yahoo Finance macro/equity/commodity quotes (`S&P500`, `NASDAQ`, `GOLD`, `WTI OIL`, `US10Y`, `VIX`).
2. **3-Pane Wire Desk (`/`) + Right Intelligence Dock**
   - Left Signal Desks rail (`All Wire`, `Fed & Rates`, `Bitcoin & Crypto`, `Macro & CPI`, `Tech & AI`, `Geopolitics`, `Cyber & Infra`, `Energy & Shipping`), custom feeds, and query tools.
   - Center wire aggregating 34 verified live RSS feeds (CNBC, SEC, FT, Seeking Alpha, Reuters Biz, MarketWatch, CoinDesk, CoinTelegraph, Federal Reserve, BBC, NPR, Al Jazeera, France24, DW, UN News, Axios, Foreign Policy, IAEA, TechCrunch, HN, Ars Technica, The Verge, MIT Tech Review, Krebs, CISA, Defense News, gCaptain, Oil & Gas).
   - Right dock tabbed across Economic Calendar, Polymarket Gamma prediction odds, and Global Risk (Cloudflare/GitHub/OpenAI/Claude health, CoinGecko stablecoin pegs, USGS M4.5+ earthquakes).
3. **Economic Calendar (`/economic-calendar`) & Docked Sidebar**
   - Day-grouped macro events (`Today`, `Tomorrow`, upcoming dates) with `FCST`, `PREV`, country/category tags, and `Live release` flags.
   - Full view adds an interactive monthly calendar grid with event dots and category/`Live releases only` filter controls.
4. **Live Releases (`/releases`)**
   - Real-time macro print comparison (`Actual`, `Forecast`, `Previous`, delta) across scheduled releases (Jobless Claims, Nonfarm Payrolls, CPI, Fed Policy Decision, PMI, Trade Balance) plus FAQ.
5. **Crypto Liquidations (`/liquidations`)**
   - 24h KPI strip (`Total liquidated`, `Liquidations count`, `Longs` vs `Shorts` split bar).
   - Interactive Treemap heatmap (`Assets`, `Exchanges`, `Exchange > Asset`) with 7-bucket Shorts-to-Longs color ramp.
   - Per-minute stacked bar chart (`5m`, `15m`, `1h`), Liquidation History area chart (`Auto`, `5m`, `15m`, `1h`, `4h`), 12-exchange breakdown table, and right-hand **Live Liquidations** stream with minimum USD size slider.
6. **Bitcoin Halving (`/bitcoin-halving`)**
   - Live countdown to block `#1,050,000`, cycle progress bar, live BTC price, interactive chart (`Blocks`, `Block Time`, `Predicted Date`, `Reward`), and `Latest Blocks Mined` table.
7. **US Debt (`/us-debt`)**
   - Live per-second ticking `US National Debt` and `Gov Spending (Fiscal Year)` counters, multi-mode historical chart (`Debt`, `Daily Change`, `Monthly Deficit` with debt ceiling line), `Latest Treasury Reports` table (`Reported`, `Our Estimate`, `Change`), and FAQ.

---

## 2. System Architecture

```mermaid
flowchart LR
  subgraph Sources["External Public Feeds (Best-Effort + Seed Fallback)"]
    RSS["Finance & Crypto RSS"]
    TREASURY["US Treasury Fiscal Data API"]
    MEMPOOL["Mempool.space / BTC Price"]
    LIQ["Exchange Liquidation Stream"]
  end

  subgraph Backend["FastAPI Backend (:8004)"]
    ING["Async Ingestor & Scheduler"]
    QP["Boolean & Filter Query Engine"]
    AUTH["Session Auth & User Settings"]
    DB[("SQLite (tape-pulse.db)")]
    WS["WebSocket Hub (/ws/stream)"]
  end

  subgraph Frontend["React + Vite + TS (:5177)"]
    SHELL["3-Col Shell + Theme + Drawer"]
    TERM["News Terminal + Alert Dialog"]
    CAL["Calendar + Live Releases"]
    DATA["Liquidations Treemap + Charts"]
    TRACK["BTC Halving + US Debt Clocks"]
  end

  Sources --> ING --> DB
  ING --> WS
  DB --> QP --> Frontend
  AUTH --> DB
  WS --> Frontend
```

### Data & Real-Time Strategy
- **Resilient Ingestion:** On startup and every 60 seconds, background tasks fetch live public feeds (US Treasury `debt_to_penny`, `mempool.space` latest blocks + price, RSS headlines) with short timeouts. All tables are pre-seeded with realistic domain data so the entire application works deterministically even offline or behind firewalls.
- **Delay vs Pro Tier Enforcement:** Server-side tier logic gates real-time vs 5-minute delayed alerts (`is_pro` toggleable locally in Settings/Upgrade modal for instant verification of both modes).
- **WebSocket Streaming:** `/ws/stream` broadcasts new breaking alerts, live liquidation rows, and live BTC block updates to connected clients.
- **Ports (per `CONTRACT.md`):** Backend `127.0.0.1:8004`, Frontend `127.0.0.1:5177` (Vite proxies `/api` and `/ws` to `8004`).
