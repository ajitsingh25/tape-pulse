# TapePulse — Product Plan (product-engineer framework)

**Status:** Live in production (Render + Vercel), 0 users/events in 7 days, Stripe not configured.
**Goal:** Decide what to monetize, validate the riskiest assumption, then ship + measure.

---

## Stage 1: Frame & Discover

### Problem (How Might We)
How might we give independent crypto/macro traders real-time market intelligence + AI synthesis at a price they'll actually pay, when Bloomberg Terminal costs $25k/yr and free alternatives (Twitter, Yahoo Finance) require stitching together 10+ sources?

### Who / Job / Cost / Change
| Field | Answer |
|-------|--------|
| **Who** | Crypto-native traders, macro analysts, and AI-agent builders who need market data via API |
| **Job** | Scan breaking news, track liquidations, monitor macro calendar, get AI briefs — all in one terminal |
| **Why alternatives fail** | Bloomberg = $25k/yr overkill; Koyfin/TradingView = no AI synthesis, no MCP agent access, no crypto liquidation heatmap; Twitter + Yahoo = manual stitching, no alerts, no AI |
| **Status quo cost** | 30-60 min/day manually checking multiple sources; missing catalysts because no real-time alerts |
| **Change** | One terminal with real-time wire + liquidation heatmap + macro calendar + AI briefs + MCP agent access + push webhooks |

### Alternatives (cap 5)
1. **Bloomberg Terminal** — $25k/yr, direct competitor but completely different price class
2. **Koyfin** — ~$29/mo, closest direct competitor, but no AI synthesis, no MCP agent access, no crypto liquidation heatmap
3. **TradingView** — charting-focused, no news terminal or AI briefs
4. **Terminal.one** — newer terminal, but no AI agent access via MCP/x402
5. **Doing nothing** — Twitter/X + Yahoo Finance + manual spreadsheets (free but fragmented)

### Beachhead segment
**Crypto-native traders and AI agent builders** who need both market data *and* programmatic access (MCP). Technical, reachable on Twitter/Discord/Telegram, acute pain (already stitching free APIs), willing to pay for time saved.

---

## Stage 2: Validate & De-Risk

Riskiest assumptions (Impact if False × Evidence Today):

| # | Assumption | Axis | Impact if False | Evidence Today | Priority |
|---|-----------|------|-----------------|----------------|----------|
| 1 | Traders will pay $12-29/mo for real-time + AI when free alternatives exist | Desirability | High | Zero (0 users) | **Test first** |
| 2 | Unit economics work on Render free tier + Stripe | Viability | High | Infra is free tier; Stripe not connected | **Test second** |
| 3 | Users can reach activation (sign up → see real-time alerts) without hand-holding | Usability | Medium | Zero user sessions observed | **Test third** |
| 4 | Financial disclaimers protect us from liability | Safety | Medium | `risk_note` on playbook page only | **Test fourth** |

### Cheapest probe for Assumption 1 (Desirability)
**Fake door + manual concierge:** Add a "Pro" pricing page / upgrade modal (already built in ProModal). Drive traffic via one post on crypto Twitter / Reddit r/CryptoCurrency. Pre-commit: if <5 people click upgrade in 7 days, pivot or sunset.

### Cheapest probe for Assumption 2 (Viability)
**Infra cost audit:** Render free web service = $0/mo but sleeps after inactivity. SQLite on ephemeral disk resets on redeploy. Need to confirm: can we run on free tier, or do we need a paid Render plan ($7/mo) + external Postgres? Timebox: 1 hour.

### Decision rule (pre-committed)
- **Desirability pass:** ≥5 upgrade clicks OR ≥1 paid signup in 14 days → proceed to Stage 3
- **Desirability fail:** <5 clicks in 14 days → sunset or pivot to API-only B2B model
- **Viability pass:** <$20/mo total infra cost → proceed
- **Viability fail:** >$50/mo → reconsider pricing or architecture

---

## Stage 3: Scope, Spec & Metrics

### Product North Star
**Weekly activated Pro users** — users who signed up, upgraded to Pro, and received ≥1 real-time alert via webhook or MCP call in the last 7 days.

*Honesty test:* If this goes up, users are getting value they're willing to pay for.

### Driver metrics (weekly)
1. **Sign-ups** → **Activation** (sign up → see real-time alerts): target ≥20% conversion
2. **Activation → Upgrade** (see value → pay): target ≥5% conversion
3. **Upgrade → Retained** (still active week 2): target ≥40%

### Feature outcome metrics
| Metric | Formula | Baseline | Target | Timebox |
|--------|---------|----------|--------|---------|
| Upgrade clicks | clicks on "Upgrade to Pro" / total sessions | 0 | ≥5 | 14 days |
| Paid subscriptions | successful Stripe checkout.completed events | 0 | ≥1 | 14 days |
| API key creation | Pro users creating ≥1 `tp_live_` key | 0 | ≥1 | 14 days |

### Leading signal (fast, moves in days)
**Upgrade click-through rate** on the Pro modal — if <1% after 100 sessions, the value prop isn't landing; iterate messaging before building more features.

### Guardrail metrics
- p95 API latency < 500ms
- Checkout error rate < 1%
- Zero unhandled exceptions in billing webhook

### Activation Moment
First time a user sees a real-time breaking alert (not 5-min delayed) — either via the wire, a webhook push, or an MCP tool call.

### Time-to-Value
Sign-up → upgrade → first real-time alert. Target < 10 minutes.

### Leave-Out list (explicitly NOT building now)
- Mobile app (iOS/Android)
- Custom charting engine (use TradingView lightweight charts if needed)
- Newsletter/email digest
- Social trading / copy trading
- Options flow data
- Backtesting engine

*Trigger to bring back: North Star ≥10 activated Pro users*

---

## Stage 4: Architect & Build (next, after validation passes)

Usage-first interfaces already exist:
- ProModal with Stripe Checkout + Portal
- `/api/billing/checkout`, `/api/billing/portal`, `/api/billing/webhook`
- MCP `/mcp` with x402 gating + `tp_live_` API keys
- Webhook alerts (Discord/Slack/Telegram/JSON)
- Product analytics `/api/events/summary`

Remaining build for monetization:
1. Configure Stripe env vars in Render (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID_MONTHLY/YEARLY)
2. Add Stripe webhook endpoint in Stripe dashboard
3. Add `NVIDIA_API_KEY` to Render env (AI features need it in prod)
4. Fix Render free tier: SQLite on ephemeral disk resets on redeploy → either add Render Postgres or accept data loss on redeploy
5. Instrument `requestId`/`entryPoint` on all log lines (currently missing)

---

## Stage 5: Verify & Release Gate (before charging real money)

- [ ] Full test suite passes (`uv run pytest tests/`)
- [ ] Frontend typecheck clean (`npx tsc -b`)
- [ ] Stripe webhook signature verification + idempotency tested
- [ ] Render health check passes (`/api/health`)
- [ ] Owner preview: sign up → upgrade → receive webhook → call MCP tool with `tp_live_` key
- [ ] Rollback plan: `render service rollback srv-dcbf7j2fngtc73buj5q0`

---

## Stage 6: Measure & Iterate (post-launch)

Score at pre-committed date (14 days after first paid signup):
- **Hit:** ≥1 paid subscription → scale marketing, build more Pro features
- **Miss:** 0 paid subscriptions after 14 days → pivot to API-only B2B or sunset
- **Not clear:** 1-4 signups → extend test by 14 days, tweak messaging

---

## Next Immediate Action

Run the **viability probe** (1 hour): confirm Render free tier constraints and Stripe cost structure. Then decide whether to (a) configure Stripe + NVIDIA key in Render and go live with paid Pro, or (b) pivot.

**Question for you:** Do you want to proceed with configuring Stripe + NVIDIA API keys in Render and attempt the first paid signup, or do you want to pivot the product direction first?
