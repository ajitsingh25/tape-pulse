import asyncio
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo
import httpx
from api.db import get_conn

_BRIEF_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_REFRESHING: set[str] = set()
CACHE_TTL = 300.0
NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
MODEL_NAME = "nvidia/nemotron-3.5-bolt-e4b"
# Try each model in order: NIM marks models DEGRADED without warning, and an
# end-of-life model returns 410, which used to silently degrade every AI feature.
MODEL_CHAIN = [
    m.strip()
    for m in os.environ.get(
        "NVIDIA_MODELS", "nvidia/nemotron-3-ultra-550b-a55b,nvidia/nemotron-3.5-bolt-e4b"
    ).split(",")
    if m.strip()
]
TIMEOUT = 30.0


def _load_nvidia_key() -> str:
    """Load NVIDIA API key from environment only.

    The key must be set in the deployment environment (e.g. Render env vars).
    No local .env file is read, so nothing secret can leak into the repo.
    """
    return os.environ.get("NVIDIA_API_KEY", "").strip()


async def _nim_chat(prompt: str, system: str, max_tokens: int = 500) -> str:
    """Call the first healthy model in MODEL_CHAIN and return the raw content."""
    api_key = _load_nvidia_key()
    if not api_key:
        raise RuntimeError("NVIDIA_API_KEY not configured")
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    errors: list[str] = []
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        for model in MODEL_CHAIN:
            payload = {
                "model": model,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": prompt},
                ],
                "max_tokens": max_tokens,
                "temperature": 0.2,
            }
            try:
                resp = await client.post(NVIDIA_API_URL, headers=headers, json=payload)
                if resp.status_code != 200:
                    detail = ""
                    try:
                        detail = str(resp.json().get("detail") or "")[:120]
                    except Exception:
                        detail = resp.text[:120]
                    errors.append(f"{model}: HTTP {resp.status_code} {detail}".strip())
                    continue
                choices = resp.json().get("choices") or []
                if not choices:
                    errors.append(f"{model}: no choices")
                    continue
                message = choices[0].get("message") or {}
                content = (message.get("content") or "").strip()
                if not content:
                    # Reasoning models can spend the budget on reasoning only.
                    errors.append(f"{model}: empty content")
                    continue
                return content
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{model}: {type(exc).__name__}: {str(exc)[:120]}")
    raise RuntimeError("All NIM models failed: " + "; ".join(errors))


async def _call_nim_json(prompt: str, system: str, max_tokens: int = 500) -> dict[str, Any]:
    """Call NVIDIA NIM chat completions and parse JSON response."""
    content = await _nim_chat(prompt, system, max_tokens=max_tokens)
    if content.startswith("```"):
        content = content.split("\n", 1)[1].rsplit("```", 1)[0].strip()
    return json.loads(content)


def _wire_upper_bound(delay_minutes: int) -> str | None:
    """ISO cutoff hiding alerts newer than the free-tier delay (None = no limit)."""
    if delay_minutes <= 0:
        return None
    return (datetime.now(timezone.utc) - timedelta(minutes=delay_minutes)).isoformat()


async def generate_market_brief(
    category: str = "All", refresh: bool = False, hours: int = 24, delay_minutes: int = 0
) -> dict[str, Any]:
    """Generate a cached executive market brief for a category and lookback window (4h/24h/168h)."""
    now = time.time()
    hours = max(1, min(168, int(hours)))
    # Tier is part of the key: a Pro brief must never be served to a delayed caller.
    cache_key = f"{delay_minutes}:{category}:{hours}"
    cached = _BRIEF_CACHE.get(cache_key)
    if not refresh and cached and (now - cached[0] < CACHE_TTL):
        return cached[1]

    cutoff_iso = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()
    upper = _wire_upper_bound(delay_minutes)
    upper_sql = " AND published_at <= ?" if upper else ""
    upper_params: list[Any] = [upper] if upper else []
    conn = get_conn()
    try:
        if category == "All":
            rows = conn.execute(
                f"SELECT source_name, title, category FROM alerts WHERE published_at >= ?{upper_sql} ORDER BY published_at DESC LIMIT 15",
                [cutoff_iso, *upper_params],
            ).fetchall()
        else:
            rows = conn.execute(
                f"SELECT source_name, title, category FROM alerts WHERE category = ? AND published_at >= ?{upper_sql} ORDER BY published_at DESC LIMIT 15",
                [category, cutoff_iso, *upper_params],
            ).fetchall()
        if not rows:
            conditions: list[str] = []
            fallback_params: list[Any] = []
            if category != "All":
                conditions.append("category = ?")
                fallback_params.append(category)
            if upper:
                conditions.append("published_at <= ?")
                fallback_params.append(upper)
            rows = conn.execute(
                "SELECT source_name, title, category FROM alerts "
                + (("WHERE " + " AND ".join(conditions) + " ") if conditions else "")
                + "ORDER BY published_at DESC LIMIT 12",
                fallback_params,
            ).fetchall()
    finally:
        conn.close()

    generated_at = datetime.now(timezone.utc).isoformat()
    sources = list(dict.fromkeys(str(r["source_name"]) for r in rows))[:6]

    if not rows:
        return {
            "summary": "No recent stories available.",
            "bullets": [],
            "tone": "Mixed",
            "mode": "fallback",
            "alert_count": 0,
            "generated_at": generated_at,
            "sources": [],
        }

    headlines = [f"- [{r['source_name']}] {r['title']}" for r in rows]
    try:
        parsed = await _call_nim_json(
            prompt=f"Category: {category}\nHeadlines:\n" + "\n".join(headlines),
            system=(
                "You are a senior macro & markets editor. Return ONLY valid JSON with keys: "
                '"summary" (2 concise sentences), "bullets" (array of 3 short driver strings), '
                '"tone" (one of Bullish, Bearish, Mixed, Cautious).'
            ),
        )
        result = {
            "summary": str(parsed.get("summary", "")),
            "bullets": [str(b) for b in (parsed.get("bullets") or [])[:4]],
            "tone": str(parsed.get("tone", "Mixed")),
            "mode": "nvidia-nim",
            "alert_count": len(rows),
            "hours": hours,
            "generated_at": generated_at,
            "sources": sources,
        }
        _BRIEF_CACHE[cache_key] = (now, result)
        return result
    except Exception:
        return {
            "summary": f"Top {len(rows)} stories across {category} markets and geopolitics.",
            "bullets": [f"{r['source_name']}: {r['title']}" for r in rows[:3]],
            "tone": "Mixed",
            "mode": "fallback",
            "alert_count": len(rows),
            "generated_at": generated_at,
            "sources": sources,
        }


async def analyze_alert(alert_id: str) -> dict[str, Any]:
    """Generate 3 concise takeaways and asset impact note for a single alert."""
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT id, title, summary, source_name, category, country, impact_asset FROM alerts WHERE id = ?",
            (alert_id,),
        ).fetchone()
    finally:
        conn.close()

    if not row:
        return {"alert_id": alert_id, "takeaways": [], "impact_note": "Alert not found.", "mode": "fallback"}

    try:
        parsed = await _call_nim_json(
            prompt=(
                f"Source: {row['source_name']} ({row['category']}, {row['country']})\n"
                f"Title: {row['title']}\nSummary: {row['summary']}"
            ),
            system=(
                "You are a financial news analyst. Return ONLY valid JSON with keys: "
                '"takeaways" (array of 3 concise bullet strings), '
                '"impact_note" (1 short sentence on affected tickers, sectors, or macro assets).'
            ),
        )
        return {
            "alert_id": alert_id,
            "takeaways": [str(t) for t in (parsed.get("takeaways") or [])[:3]],
            "impact_note": str(parsed.get("impact_note", "")),
            "mode": "nvidia-nim",
        }
    except Exception:
        return {
            "alert_id": alert_id,
            "takeaways": [row["summary"] or row["title"]],
            "impact_note": f"Primary asset focus: {row['impact_asset']}",
            "mode": "fallback",
        }


async def answer_followup(
    question: str,
    category: str = "All",
    alert_id: str = "",
    history: list[dict[str, str]] | None = None,
    delay_minutes: int = 0,
) -> dict[str, Any]:
    """Fast, zero-filler answer grounded in live SQLite alerts, calendar, and world signals."""
    q = question.strip()[:200]
    if not q:
        return {"answer": "Enter a question.", "sources": [], "suggestions": [], "mode": "fallback"}
    upper = _wire_upper_bound(delay_minutes)

    conn = get_conn()
    try:
        focus_row = None
        if alert_id:
            focus_row = conn.execute(
                "SELECT source_name, title, summary, category, country FROM alerts WHERE id = ?",
                (alert_id,),
            ).fetchone()

        # Gather relevant alerts by keyword tokens + latest category alerts
        tokens = [w for w in q.replace("?", "").split() if len(w) >= 3][:4]
        matched_rows = []
        if tokens:
            like_clauses = " OR ".join("title LIKE ?" for _ in tokens)
            params: list[Any] = [f"%{t}%" for t in tokens]
            upper_sql = " AND published_at <= ?" if upper else ""
            if upper:
                params.append(upper)
            matched_rows = conn.execute(
                f"SELECT source_name, title, category, country FROM alerts WHERE ({like_clauses}){upper_sql} ORDER BY published_at DESC LIMIT 8",
                params,
            ).fetchall()

        if len(matched_rows) < 6:
            conditions = ["category = ?"] if category != "All" else []
            if upper:
                conditions.append("published_at <= ?")
            extra_where = f"WHERE {' AND '.join(conditions)} " if conditions else ""
            extra_params = ([(category,)] if category != "All" else []) + ([(upper,)] if upper else [])
            extra = conn.execute(
                "SELECT source_name, title, category, country FROM alerts "
                + extra_where
                + "ORDER BY published_at DESC LIMIT 8",
                extra_params,
            ).fetchall()
            seen_t = {r["title"] for r in matched_rows}
            for r in extra:
                if r["title"] not in seen_t:
                    matched_rows.append(r)

        cal_rows = conn.execute(
            "SELECT title, country, event_date, forecast, previous, actual FROM economic_events WHERE event_date >= ? ORDER BY event_date ASC LIMIT 5",
            (datetime.now(timezone.utc).date().isoformat(),),
        ).fetchall()
        kv_ws = conn.execute("SELECT value_json FROM kv_state WHERE key = 'world_signals'").fetchone()
    finally:
        conn.close()

    ctx_lines: list[str] = []
    sources_used: list[str] = []
    if focus_row:
        ctx_lines.append(f"FOCUS [{focus_row['source_name']}] {focus_row['title']} — {focus_row['summary']}")
        sources_used.append(focus_row["source_name"])
    for r in matched_rows[:8]:
        ctx_lines.append(f"[{r['source_name']} | {r['country']}] {r['title']}")
        if r["source_name"] not in sources_used:
            sources_used.append(r["source_name"])
    for c in cal_rows[:4]:
        ctx_lines.append(f"[CAL {c['country']} {c['event_date']}] {c['title']} (actual={c['actual'] or 'pending'}, fcst={c['forecast']})")
    if kv_ws:
        try:
            ws = json.loads(kv_ws["value_json"])
            for m in (ws.get("polymarket") or [])[:3]:
                ctx_lines.append(f"[POLYMARKET {m.get('yes_pct')}%] {m.get('title')}")
            if ws.get("osint_risk"):
                orisk = ws["osint_risk"]
                ctx_lines.append(f"[OSINT STRESS {orisk.get('score')}/100 {orisk.get('tier')}]")
        except Exception:
            pass

    hist_txt = ""
    if history:
        hist_txt = "\nPrior turns:\n" + "\n".join(
            f"Q: {h.get('q','')}\nA: {h.get('a','')}" for h in history[-2:]
        )

    try:
        parsed = await _call_nim_json(
            prompt=f"Context:\n" + "\n".join(ctx_lines) + hist_txt + f"\n\nQuestion: {q}",
            system=(
                "You are a direct market desk analyst. Rules: "
                "1) Zero AI filler, zero greetings, zero disclaimers, zero hedging. "
                "2) Answer in 2-4 crisp bullet points or <=50 words total, citing exact source names/numbers from Context. "
                '3) Return ONLY valid JSON with keys: "answer" (concise string), '
                '"suggestions" (array of 2 short follow-up questions <=6 words each).'
            ),
        )
        return {
            "answer": str(parsed.get("answer") or "").strip(),
            "sources": sources_used[:5],
            "suggestions": [str(s) for s in (parsed.get("suggestions") or [])[:2]],
            "mode": "nvidia-nim",
        }
    except Exception:
        top = "; ".join(f"{r['source_name']}: {r['title']}" for r in matched_rows[:3])
        return {
            "answer": top or "No matching live items found.",
            "sources": sources_used[:4],
            "suggestions": [],
            "mode": "fallback",
        }


async def get_perspective(alert_id: str) -> dict[str, Any]:
    """Generate a concise Bull vs Bear / opposing perspective to break filter bubbles."""
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT title, summary, source_name, category, country FROM alerts WHERE id = ?",
            (alert_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return {"bull_case": "", "bear_case": "", "blindspot": "", "mode": "fallback"}
    try:
        parsed = await _call_nim_json(
            prompt=f"[{row['source_name']} | {row['country']}] {row['title']}\n{row['summary']}",
            system=(
                "Provide balanced counter-perspectives with zero AI filler. Return ONLY valid JSON with keys: "
                '"bull_case" (1 short sentence), "bear_case" (1 short sentence), '
                '"blindspot" (1 short sentence on what this headline overlooks).'
            ),
        )
        return {
            "bull_case": str(parsed.get("bull_case") or ""),
            "bear_case": str(parsed.get("bear_case") or ""),
            "blindspot": str(parsed.get("blindspot") or ""),
            "mode": "nvidia-nim",
        }
    except Exception:
        return {
            "bull_case": "Market participants may price this as a near-term catalyst.",
            "bear_case": "Execution, policy, or macro headwinds could offset the headline impact.",
            "blindspot": f"Single-source view from {row['source_name']}.",
            "mode": "fallback",
        }


async def translate_alert(alert_id: str, lang: str = "Spanish") -> dict[str, Any]:
    """Translate an alert's title and summary into the requested language."""
    conn = get_conn()
    try:
        row = conn.execute("SELECT title, summary FROM alerts WHERE id = ?", (alert_id,)).fetchone()
    finally:
        conn.close()
    if not row:
        return {"title": "", "summary": "", "lang": lang, "mode": "fallback"}
    try:
        # Plain-text translation with markers (like nemotron-nexus): asking a
        # translating model for JSON is fragile and used to fail silently.
        content = await _nim_chat(
            prompt=f"===TITLE===\n{row['title']}\n===SUMMARY===\n{row['summary']}",
            system=(
                f"You are a professional translator. Translate the text into {lang}. "
                "Never explain, never summarize, never add labels. Output only:\n"
                "===TITLE===\n<translation>\n===SUMMARY===\n<translation>"
            ),
            max_tokens=600,
        )
        title_match = re.search(r"===TITLE===\s*(.*?)\s*(?:===SUMMARY===|$)", content, re.S)
        summary_match = re.search(r"===SUMMARY===\s*(.*)$", content, re.S)
        title = (title_match.group(1).strip().strip('"').strip("'") if title_match else "")
        summary = (summary_match.group(1).strip().strip('"').strip("'") if summary_match else "")
        if not title and not summary:
            raise ValueError("no translation in model output")
        return {
            "title": title or row["title"],
            "summary": summary or row["summary"],
            "lang": lang,
            "mode": "nvidia-nim",
        }
    except Exception:
        return {"title": row["title"], "summary": row["summary"], "lang": lang, "mode": "fallback"}


async def generate_shorts_script(category: str = "All", delay_minutes: int = 0) -> dict[str, Any]:
    """Generate a 45-second vertical video script for YouTube Shorts, TikTok, or X."""
    upper = _wire_upper_bound(delay_minutes)
    conn = get_conn()
    try:
        where: list[str] = []
        params: list[Any] = []
        if category != "All":
            where.append("category = ?")
            params.append(category)
        if upper:
            where.append("published_at <= ?")
            params.append(upper)
        sql = "SELECT source_name, title, impact_asset FROM alerts"
        if where:
            sql += " WHERE " + " AND ".join(where)
        alerts = conn.execute(sql + " ORDER BY importance_overall DESC, published_at DESC LIMIT 5", params).fetchall()
        top_liq = conn.execute("SELECT symbol, exchange, side, usd_value FROM liquidations ORDER BY usd_value DESC LIMIT 1").fetchone()
    finally:
        conn.close()

    headlines = [f"- [{a['source_name']}] {a['title']}" for a in alerts]
    liq_note = (
        f"Top liquidation: {top_liq['symbol']} {top_liq['side']} ${top_liq['usd_value']:,.0f} on {top_liq['exchange']}."
        if top_liq
        else "Liquidations stream active."
    )
    context = "\n".join(headlines) + "\n" + liq_note

    try:
        parsed = await _call_nim_json(
            prompt=f"Category: {category}\nLive TapePulse Data:\n{context}",
            system=(
                "Write a punchy 45-second vertical video script for traders (YouTube Shorts / TikTok / X). "
                'Return ONLY valid JSON with keys: "hook" (1 sentence under 15 words), '
                '"body_points" (array of 3 short spoken lines), "cta" (1 sentence directing viewers to TapePulse).'
            ),
        )
        return {
            "hook": str(parsed.get("hook") or "Markets just shifted—here are the 3 catalysts moving money right now."),
            "body_points": list(parsed.get("body_points") or [])[:3],
            "cta": str(parsed.get("cta") or "Track live liquidations and real-time catalyst alerts free on TapePulse."),
            "mode": "nvidia-nim",
        }
    except Exception:
        top_title = alerts[0]["title"] if alerts else "Macro and crypto volatility is picking up across major venues."
        return {
            "hook": "Three market catalysts traders are watching right now.",
            "body_points": [
                f"First: {top_title}",
                f"Second: {liq_note}",
                "Third: Watch macro releases and order-book shifts in real time before the next candle closes.",
            ],
            "cta": "Get the live wire, liquidation heatmap, and webhook alerts on TapePulse.",
            "mode": "fallback",
        }


_REGIME_CONTEXT = {
    "Risk-Off / Elevated Volatility": "Volatility is elevated or sentiment is fearful. Correlations tend to rise, hedges get expensive, and headlines move price faster.",
    "Risk-On / Momentum": "Equities are firm and sentiment is confident. Momentum tends to persist, but crowded positioning makes it fragile.",
    "Range-Bound / Catalyst Wait": "Signals are mixed with no dominant trend. Range trading and event-driven moves dominate.",
}


def _market_session() -> dict[str, str]:
    """US cash-session status in Eastern time (informational only)."""
    et = datetime.now(ZoneInfo("America/New_York"))
    if et.weekday() >= 5:
        return {"status": "closed", "label": "Weekend · US markets closed"}
    minutes = et.hour * 60 + et.minute
    if 9 * 60 + 30 <= minutes < 16 * 60:
        return {"status": "open", "label": "US cash session open"}
    if 4 * 60 <= minutes < 9 * 60 + 30:
        return {"status": "pre", "label": "US pre-market"}
    if 16 * 60 <= minutes < 20 * 60:
        return {"status": "after", "label": "US after-hours"}
    return {"status": "closed", "label": "US markets closed"}


async def generate_market_playbook(refresh: bool = False, delay_minutes: int = 0) -> dict[str, Any]:
    """Synthesize prices, Polymarket odds, economic calendar, liquidations, and news into an actionable market playbook."""

    now = time.time()
    cache_key = f"playbook:global:{delay_minutes}"
    cached = _BRIEF_CACHE.get(cache_key)
    if not refresh and cached:
        if (now - cached[0]) < CACHE_TTL:
            return cached[1]
        # Stale-while-revalidate: answer instantly and refresh in the background.
        if cache_key not in _REFRESHING:
            _REFRESHING.add(cache_key)
            task = asyncio.create_task(generate_market_playbook(refresh=True, delay_minutes=delay_minutes))
            task.add_done_callback(lambda t: (_REFRESHING.discard(cache_key), t.cancelled() or t.exception()))
        return cached[1]
    upper = _wire_upper_bound(delay_minutes)

    conn = get_conn()
    try:
        kv_rows = conn.execute(
            "SELECT key, value_json FROM kv_state WHERE key IN ('market_tickers', 'fear_greed', 'world_signals')"
        ).fetchall()
        kv = {r["key"]: json.loads(r["value_json"]) for r in kv_rows}

        cal_rows = conn.execute(
            "SELECT title, country, event_date, event_time, importance, forecast, previous, status FROM economic_events WHERE importance >= 70 AND event_date >= ? ORDER BY event_date ASC, event_time ASC LIMIT 5",
            (datetime.now(timezone.utc).date().isoformat(),),
        ).fetchall()

        cutoff_24h = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        liq_rows = conn.execute(
            "SELECT symbol, side, usd_value FROM liquidations WHERE occurred_at >= ?",
            (cutoff_24h,),
        ).fetchall()

        alert_rows = conn.execute(
            "SELECT id, source_name, source_url, category, title, impact_asset, impact_direction, importance_overall FROM alerts"
            + (" WHERE published_at <= ?" if upper else "")
            + " ORDER BY importance_overall DESC, published_at DESC LIMIT 6",
            ((upper,) if upper else ()),
        ).fetchall()

        prev_row = conn.execute("SELECT value_json FROM kv_state WHERE key = 'playbook_prev'").fetchone()
    finally:
        conn.close()

    tickers = kv.get("market_tickers", [])
    ticker_map = {t.get("symbol"): t for t in tickers if isinstance(t, dict)}
    fg = kv.get("fear_greed", {"value": 50, "classification": "Neutral"})
    world = kv.get("world_signals", {})
    poly = (world.get("polymarket") or [])[:3]

    total_liq = sum(float(r["usd_value"]) for r in liq_rows)
    long_liq = sum(float(r["usd_value"]) for r in liq_rows if r["side"] == "Long")
    short_liq = sum(float(r["usd_value"]) for r in liq_rows if r["side"] == "Short")
    longs_pct = round((long_liq / total_liq) * 100, 1) if total_liq > 0 else 50.0
    shorts_pct = round(100.0 - longs_pct, 1) if total_liq > 0 else 50.0

    vix = float((ticker_map.get("VIX") or {}).get("price", 16.0))
    us10y = float((ticker_map.get("US10Y") or {}).get("price", 4.2))
    spx_chg = float((ticker_map.get("S&P500") or {}).get("change_pct", 0.0))
    btc_px = float((ticker_map.get("BTC") or {}).get("price", 0.0))
    fg_val = int(fg.get("value", 50))

    if vix >= 20 or fg_val <= 35:
        regime = "Risk-Off / Elevated Volatility"
    elif spx_chg > 0 and fg_val >= 58:
        regime = "Risk-On / Momentum"
    else:
        regime = "Range-Bound / Catalyst Wait"

    if longs_pct >= 58:
        positioning = f"Longs Crowded ({longs_pct}% of 24h liquidations)"
    elif shorts_pct >= 58:
        positioning = f"Shorts Crowded ({shorts_pct}% of 24h liquidations)"
    else:
        positioning = f"Balanced ({longs_pct}% Long / {shorts_pct}% Short)"

    next_cal = dict(cal_rows[0]) if cal_rows else None
    top_poly = poly[0] if poly else None

    # Deterministic context that makes the page interpretable without the model.
    previous = json.loads(prev_row["value_json"]) if prev_row else {}
    changes: dict[str, Any] = {}
    if previous:
        for key, current in (("vix", vix), ("us10y", us10y), ("fear_greed", fg_val), ("btc_price", btc_px)):
            old = previous.get(key)
            if isinstance(old, (int, float)) and abs(float(current) - float(old)) >= 0.01:
                changes[key] = round(float(current) - float(old), 2)
        if previous.get("regime") and previous["regime"] != regime:
            changes["regime_from"] = previous["regime"]
        changes["since"] = previous.get("saved_at")

    saved_at = datetime.now(timezone.utc).isoformat()
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('playbook_prev', ?, ?)",
            (
                json.dumps(
                    {
                        "regime": regime,
                        "vix": vix,
                        "us10y": us10y,
                        "fear_greed": fg_val,
                        "btc_price": btc_px,
                        "saved_at": saved_at,
                    }
                ),
                saved_at,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    missing_inputs = [name for name in ("VIX", "US10Y", "S&P500", "BTC") if name not in ticker_map]
    if not kv.get("fear_greed"):
        missing_inputs.append("Fear & Greed")
    if not poly:
        missing_inputs.append("Polymarket")

    extras: dict[str, Any] = {
        "regime_context": _REGIME_CONTEXT.get(regime, ""),
        "session": _market_session(),
        "changes": changes,
        "upcoming_events": [dict(c) for c in cal_rows[:3]],
        "drivers": [
            {
                "id": a["id"],
                "title": a["title"],
                "source_name": a["source_name"],
                "source_url": a["source_url"],
                "category": a["category"],
                "impact_asset": a["impact_asset"],
                "impact_direction": a["impact_direction"],
            }
            for a in alert_rows[:3]
        ],
        "data_quality": missing_inputs,
    }

    prompt_ctx = {
        "regime": regime,
        "vix": vix,
        "us10y": us10y,
        "spx_change_pct": spx_chg,
        "btc_price": btc_px,
        "fear_greed": fg,
        "liquidations_24h": {"total_usd": round(total_liq, 2), "longs_pct": longs_pct, "shorts_pct": shorts_pct},
        "polymarket_top": [{"title": p.get("title"), "yes_pct": p.get("yes_pct")} for p in poly],
        "upcoming_calendar": [dict(c) for c in cal_rows[:3]],
        "top_news": [dict(a) for a in alert_rows],
    }

    try:
        parsed = await _call_nim_json(
            prompt=json.dumps(prompt_ctx),
            system=(
                "You are a senior macro and crypto market strategist. Synthesize the live cross-market data into an educational, non-advisory Market Playbook. "
                'Return ONLY valid JSON with keys: '
                '"headline_thesis" (string, max 220 chars connecting prices, Polymarket odds, calendar, and liquidations), '
                '"divergences" (array of 2 concise strings highlighting cross-market divergences or crowding), '
                '"playbook_rows" (array of 5 objects for SPY, QQQ, BTC, GLD, US10Y, each with keys: "asset", "bias" ("Bullish"|"Bearish"|"Neutral"|"Hedge"), "confidence" ("High"|"Medium"|"Low"), "trigger", "invalidation").'
            ),
        )
        result = {
            "regime": regime,
            "positioning_skew": positioning,
            "headline_thesis": str(parsed.get("headline_thesis") or ""),
            "divergences": list(parsed.get("divergences") or [])[:3],
            "playbook_rows": list(parsed.get("playbook_rows") or [])[:6],
            "next_catalyst": next_cal,
            "top_polymarket": top_poly,
            "snapshot": {
                "vix": vix,
                "us10y": us10y,
                "spx_change_pct": spx_chg,
                "btc_price": btc_px,
                "fear_greed": fg_val,
                "liq_24h_usd": round(total_liq, 2),
                "longs_pct": longs_pct,
            },
            **extras,
            "risk_note": "Educational cross-signal synthesis for scenario planning only. Not personalized investment advice.",
            "mode": "nvidia-nim",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        _BRIEF_CACHE[cache_key] = (now, result)
        return result
    except Exception:
        cal_text = (
            f"{next_cal['country']} {next_cal['title']} ({next_cal['event_date']} {next_cal['event_time']})"
            if next_cal
            else "upcoming macro prints"
        )
        poly_text = (
            f"Polymarket '{top_poly.get('title', 'Macro odds')}' at {top_poly.get('yes_pct', 50)}% Yes"
            if top_poly
            else "Polymarket event pricing"
        )
        result = {
            "regime": regime,
            "positioning_skew": positioning,
            "headline_thesis": (
                f"Market is in {regime} with VIX at {vix:.2f} and US10Y at {us10y:.2f}%. "
                f"Watch {cal_text} alongside {poly_text}."
            ),
            "divergences": [
                f"Derivatives skew: {positioning} across ${total_liq:,.0f} in 24h liquidations.",
                f"Sentiment vs Rates: Fear & Greed is {fg_val}/100 ({fg.get('label') or fg.get('classification') or 'Neutral'}) while US10Y sits at {us10y:.2f}%.",
            ],
            "playbook_rows": [
                {"asset": "SPY", "bias": "Bullish" if spx_chg >= 0 and vix < 20 else "Neutral", "confidence": "Medium", "trigger": f"Hold above prior session low into {cal_text}", "invalidation": "VIX spike above 22"},
                {"asset": "QQQ", "bias": "Neutral" if us10y >= 4.25 else "Bullish", "confidence": "Medium", "trigger": "US10Y pullback below 4.15%", "invalidation": "US10Y breakout above 4.40%"},
                {"asset": "BTC", "bias": "Bearish" if longs_pct >= 62 else "Bullish" if shorts_pct >= 62 else "Neutral", "confidence": "Medium", "trigger": "Funding reset + spot bid above liquidation cluster", "invalidation": "Cascade below 24h support"},
                {"asset": "GLD", "bias": "Hedge", "confidence": "High" if vix >= 20 else "Medium", "trigger": "Geopolitical / OSINT stress or real-yield drop", "invalidation": "Sharp DXY & real-rate rally"},
                {"asset": "US10Y", "bias": "Neutral", "confidence": "Medium", "trigger": f"Reaction to {cal_text}", "invalidation": "Break outside 4.00%–4.50% range"},
            ],
            "next_catalyst": next_cal,
            "top_polymarket": top_poly,
            "snapshot": {
                "vix": vix,
                "us10y": us10y,
                "spx_change_pct": spx_chg,
                "btc_price": btc_px,
                "fear_greed": fg_val,
                "liq_24h_usd": round(total_liq, 2),
                "longs_pct": longs_pct,
            },
            **extras,
            "risk_note": "Educational cross-signal synthesis for scenario planning only. Not personalized investment advice.",
            "mode": "fallback",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        _BRIEF_CACHE[cache_key] = (now, result)
        return result


# --- In Short -----------------------------------------------------------------

IN_SHORT_MAX_WORDS = 60
IN_SHORT_MAX_CHARS = 240


def _fallback_in_short(title: str, summary: str) -> str:
    """Trim an RSS summary to a clean 1-3 sentence blurb when NIM is unavailable."""
    text = " ".join((summary or "").split()).strip()
    if not text or text == title:
        return title
    if len(text) <= IN_SHORT_MAX_CHARS:
        return text
    cut = text[:IN_SHORT_MAX_CHARS]
    boundary = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    if boundary > 80:
        return cut[: boundary + 1]
    return cut.rstrip() + "…"


async def generate_in_short(alerts: list[dict[str, Any]]) -> dict[str, dict[str, str]]:
    """Summarize alerts into 2-3 neutral sentences for In Short cards.

    Returns ``{alert_id: {"summary": str, "mode": "nvidia-nim"|"fallback"}}``.
    The caller caches results, so a NIM failure only costs the fallback text.
    """
    fallback = {
        str(a["id"]): {
            "summary": _fallback_in_short(str(a["title"]), str(a["summary"] or "")),
            "mode": "fallback",
        }
        for a in alerts
    }
    if not alerts:
        return fallback

    lines = [
        f'- id: {a["id"]} | {a["title"]} | {" ".join(str(a["summary"] or "").split())[:300]}'
        for a in alerts
    ]
    try:
        parsed = await _call_nim_json(
            prompt="Summarize each wire item:\n" + "\n".join(lines),
            system=(
                "You are a wire editor. For each item write a neutral 2-3 sentence summary "
                f"(max {IN_SHORT_MAX_WORDS} words) that keeps names, numbers and market impact. "
                'Return ONLY valid JSON: {"items":[{"id":"...","short":"..."}]}'
            ),
            max_tokens=1600,
        )
    except Exception:
        return fallback

    out = dict(fallback)
    for row in parsed.get("items") or []:
        aid = str(row.get("id", ""))
        short = " ".join(str(row.get("short", "")).split())
        if aid in out and short:
            out[aid] = {"summary": short[:400], "mode": "nvidia-nim"}
    return out
