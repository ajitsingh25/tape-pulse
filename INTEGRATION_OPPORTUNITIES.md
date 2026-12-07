# TapePulse — Cross-Project Data Integration Opportunities

**Source:** All projects under `/Users/ajitsingh/stories/projects/`
**Purpose:** Identify data/API integrations from sibling projects that would make TapePulse more desirable to users.

---

## Integration Matrix

| Project | Relevance | Data/Endpoints Available | Integration Effort | Value to TapePulse |
|---------|-----------|-------------------------|-------------------|-------------------|
| **openalgo** | ⭐⭐⭐⭐⭐ | 57 RESTX `/api/v1` endpoints: quotes, history, option chains, Greek density, GEX, IV smile, option Greeks, expiry, instruments, margin, funds, positions, orderbook, tradebook, chart, multiquotes, depth, splitorder, syntheticfuture, arbitrage, analyzer, flow webhooks, price alerts | Medium | Option chains, Greek density, GEX (gamma exposure), IV smile, Indian NFO/NSE data, broker connections (36 brokers), historical data, price alerts |
| **apex-bot** | ⭐⭐⭐⭐ | `/api/signals`, `/api/scan`, `/api/status` — CME micro futures SFP/FVG signals, session levels (Asia/London/NY), killzone gates, Jade Turtle Soup, Silver Bullet, margins per contract | Low-Medium | CME futures session timing, killzone analysis, futures margins, SFP reversal signals for macro context |
| **nifty_swing_dashboard** | ⭐⭐⭐⭐ | `/api/signals` — Nifty 200 swing signals (6 strategies: Lorentzian, RSI, Connors RSI, EMA pullback, Bollinger, ATH leader), Yahoo OHLC, Upstox broker integration, NSE calendar | Low-Medium | Nifty 200 signals, Indian equity swing signals, strategy performance data |
| **nifty_scanner** | ⭐⭐⭐ | MCP-based scanning, range reports, signals report, trades per month analysis | Low | Nifty MCP signals, range-based scanning |
| **nifty_lorentzian** | ⭐⭐⭐ | Lorentzian KNN backtesting, ML signals for Nifty, tuned configs, backtest reports | Low | ML-based Nifty directional signals |
| **llm-trading-arena** | ⭐⭐⭐ | CCXT market data adapters (crypto), LLM strategy comparison, paper trading, paper/binance brokers, market snapshots, decisions, portfolio analytics | Low-Medium | CCXT crypto market data, LLM-generated trading signals, paper trading framework |
| **algo_trade** | ⭐⭐ | Historical CSV data (Nifty, BankNifty, Finnifty, Indian stocks — 1m/1h/daily), React dashboard, Cloudflare Worker proxy, get_nifty50_isins | Low | Historical Indian market data, Nifty50 ISIN list, technical framework |

---

## Top Integration Recommendations

### 1. Option Chains & Greek Density (openalgo) — HIGH PRIORITY

**Endpoint:** `POST /api/v1/optionchain` + `POST /api/v1/optiongreeks` + `POST /api/v1/multioptiongreeks`

**Why:** TapePulse currently has crypto liquidations, macro calendar, debt tracker, and AI briefs — but **no options/GEX data**. Gamma Exposure (GEX) and IV smile are critical for macro traders.

**What to add to TapePulse:**
- New page: **Options Dashboard** (GEX, IV smile, option chains for NIFTY/BANKNIFTY/SPX)
- New MCP tool: `get_option_chain`, `get_greek_density`, `get_iv_smile`
- Wire into WorldSignalsPane right dock as "Options" tab alongside Calendar/Polymarket/World Risk

**Data source:** openalgo `restx_api/option_chain.py`, `option_greeks.py`, `multi_option_greeks.py`, `gamma_density.py`, `ivchart.py`, `ivsmile.py`

---

### 2. CME Futures Session & Killzone Signals (apex-bot) — HIGH PRIORITY

**Endpoint:** `GET /api/signals`, `GET /api/status`

**Why:** TapePulse covers macro (Fed, CPI, debt) but has **no futures session context**. Killzone timing (Asia/London/NY) and SFP reversal signals add actionable macro context.

**What to add to TapePulse:**
- New panel in WorldSignalsPane: **Session & Killzone** (Asia range, London range, NY AM killzone, Silver Bullet windows)
- New MCP tool: `get_session_levels`, `get_killzone_status`
- Surface PDH/PDL (Prior Day High/Low) in market pulse ribbon

**Data source:** apex-bot `server/main.py`, `src/apex_bot/sessions.py`, `src/apex_bot/constants.py`

---

### 3. Nifty 200 Swing Signals (nifty_swing_dashboard) — MEDIUM PRIORITY

**Endpoint:** `GET /api/signals`

**Why:** TapePulse has global macro + crypto but **no Indian equity signals**. Nifty 200 covers 6 ML/technical strategies with Yahoo OHLC.

**What to add to TapePulse:**
- New tab in NewsTerminalPage: **India Signals** (Nifty 200 swing signals)
- New MCP tool: `get_nifty_signals`
- Wire into Signal Desks rail as a preset

**Data source:** nifty_swing_dashboard `backend/scanner.py`, `backend/server.py`

---

### 4. CCXT Crypto Market Data (llm-trading-arena) — MEDIUM PRIORITY

**Endpoint:** CCXT adapters in `adapters/market_data/`

**Why:** TapePulse already has Binance/OKX/Bybit liquidation WebSockets and Binance tickers. CCXT adds **unified crypto market data across 100+ exchanges** including order books, funding rates, OHLCV.

**What to add to TapePulse:**
- Enhance LiquidationsPage with funding rates, order book depth from more exchanges
- New MCP tool: `get_crypto_ohlcv`, `get_order_book`, `get_funding_rate`

**Data source:** llm-trading-arena `adapters/market_data/`

---

### 5. Historical Market Data (algo_trade) — LOW-MEDIUM PRIORITY

**Source:** CSV files in `data/` (Nifty, BankNifty, Finnifty, Indian stocks — 1m/1h/daily, 2015-2024)

**Why:** TapePulse has live data but **limited historical depth**. CSV data provides backtesting context.

**What to add to TapePulse:**
- Historical comparison in DebtTrackerPage or PlaybookPage (compare current debt levels to historical)
- Historical volatility context in PlaybookPage

**Data source:** algo_trade `data/` CSV files

---

### 6. Nifty MCP Signals (nifty_scanner) — LOW PRIORITY

**Endpoint:** MCP-based scanning, range reports

**Why:** Quick addition of Nifty-specific MCP signals that can wire into TapePulse's existing MCP server.

**Data source:** nifty_scanner `scan_via_mcp.py`, `mcp_range_report.md`

---

## Implementation Plan

### Phase 1: openalgo Option Chains + GEX (Week 1)
- Add `/api/option-chain` endpoint proxying to openalgo
- Add `get_option_chain` MCP tool
- Add Options tab to WorldSignalsPane right dock
- Surface GEX level in PlaybookPage snapshot

### Phase 2: apex-bot Session/Killzone (Week 2)
- Add `/api/session-levels` endpoint
- Add Session/Killzone panel to WorldSignalsPane
- Surface PDH/PDL in market pulse ribbon

### Phase 3: nifty_swing_dashboard Signals (Week 3)
- Add India Signals tab to NewsTerminalPage
- Wire into Signal Desks rail preset

### Phase 4: llm-trading-arena CCXT (Week 4)
- Add funding rates + order book to LiquidationsPage
- Add `get_crypto_ohlcv` MCP tool

---

## Architecture Notes

- **Authentication:** openalgo requires API key per request (`apikey` field). TapePulse would need to store/openalgo API key server-side or proxy through its own auth.
- **CORS:** openalgo has environment-controlled CORS (`cors.py`). TapePulse frontend proxies `/api` to backend, so backend proxies to openalgo.
- **Rate limits:** openalgo defaults to 10 req/second. TapePulse should cache option chain/GEX data (5-min TTL) to avoid hitting limits.
- **MCP:** TapePulse already has an MCP server (`api/mcp_server.py`). New tools should follow the existing pattern (`get_realtime_wire`, `get_liquidation_heatmap`, etc.).

---

## Not Recommended (Low Value / High Effort)

| Project | Reason |
|---------|--------|
| **algo_trade** | Historical CSVs are static (2015-2024), not live. Low value for a real-time terminal. |
| **google-sre-swe-system-design** | Not trading/finance related. |
| **motion-studio** | Video/motion project, not market data. |
| **india-ai-investigative-journalism** | Journalism project, not market data. |

---

## Next Step

Pick **one** integration to build first. I recommend **openalgo Option Chains + GEX** because:
1. TapePulse has zero options data today — clear gap
2. openalgo has mature, tested endpoints (`/api/v1/optionchain`, `/api/v1/gamma_density`)
3. GEX/IV smile is high-value for macro traders (TapePulse's target audience)
4. Can be wired into existing WorldSignalsPane right dock without new page

Want me to start building the openalgo option chain integration?