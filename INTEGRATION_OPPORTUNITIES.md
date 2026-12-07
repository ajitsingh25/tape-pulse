# TapePulse — Cross-Project Data Integration Opportunities (GLOBAL)

**Source:** All projects under `/Users/ajitsingh/stories/projects/`
**Scope:** Global market data only — no India/NSE-specific integrations.
**Purpose:** Identify data/API integrations from sibling projects that make TapePulse more desirable to global traders.

---

## Integration Matrix (Global Only)

| Project | Relevance | Data/Endpoints Available | Integration Effort | Value to TapePulse |
|---------|-----------|-------------------------|-------------------|-------------------|
| **apex-bot** | ⭐⭐⭐⭐⭐ | `/api/signals`, `/api/scan`, `/api/status` — CME micro futures (ES, NQ, GC, CL, EURUSD), session levels (Asia/London/NY), killzone gates, SFP/FVG reversal signals, futures margins per contract | Low-Medium | CME futures session timing, killzone analysis, futures margins, SFP reversal signals for macro context |
| **llm-trading-arena** | ⭐⭐⭐⭐ | CCXT market data adapters (100+ crypto exchanges globally), LLM strategy comparison, paper trading, paper/binance brokers, market snapshots, decisions, portfolio analytics | Low-Medium | CCXT crypto market data (funding rates, order books across global exchanges), LLM-generated trading signals |
| **openalgo** | ⭐ | Option chains, GEX, IV smile — but 36 brokers are mostly Indian (NSE, BSE, NFO); option symbology is Indian format `[UNDERLYING][DDMMMYY][STRIKE][CE/PE]` | High (low value) | Greek density/GEX patterns are useful conceptually, but data is India-centric |
| **nifty_swing_dashboard** | ⭐ | Nifty 200 swing signals, Indian equity, Yahoo OHLC | Low (low value) | India-focused equity signals — not relevant to global product |
| **nifty_scanner** | ⭐ | Nifty MCP scanning, range reports | Low (low value) | India-focused |
| **nifty_lorentzian** | ⭐ | Lorentzian KNN backtesting for Nifty | Low (low value) | India-focused |
| **algo_trade** | ⭐ | Historical CSVs (Indian stocks 2015-2024, Nifty, BankNifty) | Low (low value) | India-focused historical data |

---

## Projects Explicitly Excluded (Not Global / Not Relevant)

| Project | Reason |
|---------|--------|
| **openalgo** | 36 brokers are Indian (NSE, BSE, NFO, BFO, CDS, BCD, MCX). Option symbology is Indian format. Not relevant to a global terminal. |
| **nifty_swing_dashboard** | NSE/Nifty 200, Indian equity only. |
| **nifty_scanner** | Nifty MCP scanning, India-only. |
| **nifty_lorentzian** | Lorentzian KNN for Nifty, India-only. |
| **algo_trade** | Historical CSVs of Indian stocks (Nifty, BankNifty, Finnifty, HDFC, ICICI, etc.) — India-only. |
| **beacon** | Crisis helplines directory — not market data. |
| **motion-studio** | Video/motion project — not market data. |
| **google-sre-swe-system-design** | System design docs — not market data. |
| **india-ai-investigative-journalism** | Journalism project — not market data. |

---

## Top Integration Recommendations (Global)

### 1. CME Futures Session & Killzone Signals (apex-bot) — HIGHEST PRIORITY

**Endpoint:** `GET /api/signals`, `/api/scan`, `/api/status`

**Why:** TapePulse covers macro (Fed, CPI, debt) but has **no futures session context**. Killzone timing (Asia/London/NY) and SFP reversal signals add actionable macro context for global traders.

**Coverage:** ES (S&P 500), NQ (Nasdaq), GC (Gold), CL (Crude), EURUSD, MGC, MCL, MNQ, MES — all CME micro futures.

**What to add to TapePulse:**
- New panel in WorldSignalsPane right dock: **Session & Killzone** (Asia range 20:00–00:00 ET, London range 02:00–05:00 ET, NY AM killzone 09:30–11:30 ET, Silver Bullet 10:00–11:00 ET / 14:00–15:00 ET)
- New MCP tool: `get_session_levels`, `get_killzone_status`
- Surface PDH/PDL (Prior Day High/Low) in market pulse ribbon
- Apex flatten time 16:45 ET awareness

**Data source:** apex-bot `server/main.py`, `src/apex_bot/sessions.py`, `src/apex_bot/constants.py`

---

### 2. CCXT Global Crypto Market Data (llm-trading-arena) — HIGH PRIORITY

**Endpoint:** CCXT adapters in `adapters/market_data/`

**Why:** TapePulse already has Binance/OKX/Bybit liquidation WebSockets and Binance tickers. CCXT adds **unified crypto market data across 100+ exchanges globally** including order books, funding rates, OHLCV, tickers.

**What to add to TapePulse:**
- Enhance LiquidationsPage with funding rates, order book depth from more global exchanges
- New MCP tool: `get_crypto_ohlcv`, `get_order_book`, `get_funding_rate`
- Global crypto sentiment beyond just Binance tickers

**Data source:** llm-trading-arena `adapters/market_data/`, `adapters/brokers/`

---

## Implementation Plan (Global Focus)

### Phase 1: apex-bot Session/Killzone (Week 1)
- Add `/api/session-levels` endpoint proxying to apex-bot `GET /api/signals`
- Add `get_session_levels` MCP tool
- Add Session/Killzone panel to WorldSignalsPane right dock (replacing or alongside Calendar/Polymarket/World Risk)
- Surface PDH/PDL in market pulse ribbon

### Phase 2: llm-trading-arena CCXT (Week 2)
- Add `/api/crypto/ohlcv` endpoint via CCXT
- Add `get_crypto_ohlcv`, `get_order_book`, `get_funding_rate` MCP tools
- Enhance LiquidationsPage with funding rates + order book depth from global exchanges

---

## Architecture Notes

- **Authentication:** apex-bot uses JWT-free design with file-lock persistence (`data/latest_signals.json`). TapePulse can poll apex-bot's `/api/signals` directly or proxy through its backend.
- **CCXT:** Python package `ccxt` — TapePulse backend already uses `httpx`. Adding `ccxt` gives unified access to 100+ crypto exchanges with normalized OHLCV, order books, funding rates.
- **Rate limits:** apex-bot scans every 5 minutes during CME session. CCXT exchanges have varying rate limits — cache aggressively (1-5 min TTL).
- **MCP:** TapePulse already has an MCP server (`api/mcp_server.py`). New tools follow existing pattern (`get_realtime_wire`, `get_liquidation_heatmap`, `get_macro_calendar`, `get_ai_market_brief`, `get_market_playbook`).

---

## Next Step

**Recommended first build:** apex-bot Session/Killzone integration because:
1. TapePulse has zero futures session context today — clear gap for a global macro terminal
2. apex-bot `/api/signals` is already a running FastAPI server with JSON output — easy to proxy
3. Killzone timing (Asia/London/NY) is high-value for macro traders globally
4. Wires into existing WorldSignalsPane right dock without new page

Want me to start building the apex-bot session/killzone integration?