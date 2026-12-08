"""Macro Conviction Engine — deterministic signal alignment scoring.

Computes a per-theme conviction score (-100 to +100) by fusing four components:

* News sentiment  — RSS alerts matched by keyword to a theme
* Polymarket bias — yes_pct from Gamma API outcome prices
* Price momentum  — change_pct of theme-relevant tickers from market_tickers
* Liquidation skew — longs vs shorts USD from the liquidations table

Each component is normalized to [-1, 1], weighted, and summed. Missing components
have their weights redistributed to the remaining ones. The final score is
clamped to [-100, +100].

Sign conventions:
  * News:     impact_direction maps up/down/neutral to +1/0/-1 per theme asset
  * Polymarket: (yes_pct - 50) / 50, multiplied by theme polarity (-1 = bearish yes)
  * Price:      per-ticker sign map (e.g., VIX up = bearish), averaged
  * Liquidation: (shorts - longs) / (shorts + longs) — crowded longs = bearish
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from api.db import get_conn, get_db_path
from api.notifier import dispatch_signal_webhooks

# A liquidation window below this notional is noise (one tiny print could flip a theme).
MIN_LIQUIDATION_USD = 100_000.0
# A score move this large is worth a webhook; repeat events are cooldown-limited.
CONVICTION_SHIFT_POINTS = 15
_SHIFT_COOLDOWN = timedelta(minutes=30)
_SHIFT_STATE_KEY = "conviction_shift_last"
_CONVICTION_TTL = 60.0
# Keyed by (delay_minutes, db_path) so separate databases/tests never share results.
_CONVICTION_CACHE: dict[tuple[int, str], tuple[float, dict[str, Any]]] = {}


def _load_theme_definitions() -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        rows = conn.execute("SELECT * FROM theme_definitions").fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        d = dict(r)
        d["news_keywords"] = json.loads(d["news_keywords"])
        d["polymarket_keywords"] = json.loads(d["polymarket_keywords"])
        d["ticker_keywords"] = json.loads(d["ticker_keywords"])
        d["polarity_map"] = json.loads(d["polarity_map"])
        d["price_sign_map"] = json.loads(d["price_sign_map"])
        out.append(d)
    return out


def _load_market_tickers() -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT value_json FROM kv_state WHERE key = 'market_tickers'"
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return []
    try:
        return json.loads(row["value_json"])
    except Exception:
        return []


def _load_world_signals() -> dict[str, Any]:
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT value_json FROM kv_state WHERE key = 'world_signals'"
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return {}
    try:
        return json.loads(row["value_json"])
    except Exception:
        return {}


def _load_liquidations(window_hours: int = 24) -> list[dict[str, Any]]:
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=window_hours)).isoformat()
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT symbol, side, usd_value FROM liquidations WHERE occurred_at >= ?",
            (cutoff,),
        ).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def _matches_any(text: str, keywords: list[str]) -> bool:
    """Word-boundary matching that also supports multi-word phrases.

    A single-word keyword must equal a token; a phrase must appear as a
    contiguous token sequence ("natural gas" matches, "gas natural" does not).
    """
    text_tokens = re.findall(r"[a-z0-9]{2,}", text.lower())
    token_set = set(text_tokens)
    for keyword in keywords:
        kw_tokens = re.findall(r"[a-z0-9]{2,}", keyword.lower())
        if not kw_tokens:
            continue
        if len(kw_tokens) == 1:
            if kw_tokens[0] in token_set:
                return True
            continue
        n = len(kw_tokens)
        if any(text_tokens[i : i + n] == kw_tokens for i in range(len(text_tokens) - n + 1)):
            return True
    return False


def compute_news_score(
    keywords: list[str],
    lookback_hours: int = 24,
    exclude_newer_than_minutes: int = 0,
) -> float | None:
    """Aggregate alert impact_direction into a theme sentiment score.

    ``exclude_newer_than_minutes`` applies the free-tier wire delay: alerts
    younger than the cutoff are ignored, exactly like ``/api/alerts``.

    Returns None when no matching alerts exist (so weight can be redistributed).
    """
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(hours=lookback_hours)).isoformat()
    upper = now - timedelta(minutes=exclude_newer_than_minutes) if exclude_newer_than_minutes else None
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT title, summary, impact_direction, importance_overall, published_at FROM alerts WHERE published_at >= ?",
            (cutoff,),
        ).fetchall()
    finally:
        conn.close()

    matched = []
    for r in rows:
        if upper is not None:
            published = datetime.fromisoformat(str(r["published_at"]).replace("Z", "+00:00"))
            if published > upper:
                continue
        text = f"{r['title']} {r['summary']}"
        if _matches_any(text, keywords):
            matched.append(dict(r))

    if not matched:
        return None

    direction_map = {"up": 1.0, "neutral": 0.0, "down": -1.0}
    total_imp = sum(float(r["importance_overall"]) for r in matched)
    if total_imp == 0:
        return 0.0

    weighted = sum(
        direction_map.get(r["impact_direction"], 0.0) * float(r["importance_overall"])
        for r in matched
    )
    return round(weighted / total_imp, 4)


def compute_polymarket_score(
    keywords: list[str], polarity_map: dict[str, int]
) -> float | None:
    """Aggregate Polymarket yes_pct into a theme bias score.

    polarity_map maps market titles to polarity multipliers (-1 = yes is bearish).
    Markets whose title contains any keyword are included.
    """
    signals = _load_world_signals()
    markets = signals.get("polymarket", [])
    if not markets:
        return None

    matched = []
    for m in markets:
        title = str(m.get("title", ""))
        if _matches_any(title, keywords):
            yes_pct = float(m.get("yes_pct", 50.0) or 50.0)
            polarity = 1
            for tag, tag_polarity in polarity_map.items():
                # Titles drift daily; apply a tag when all of its words appear in the title.
                tag_tokens = set(re.findall(r"[a-z0-9]{2,}", tag.lower()))
                if tag_tokens and tag_tokens <= set(re.findall(r"[a-z0-9]{2,}", title.lower())):
                    polarity = int(tag_polarity)
                    break
            matched.append((yes_pct, polarity))

    if not matched:
        return None

    total = sum(((y - 50.0) / 50.0) * p for y, p in matched)
    return round(total / len(matched), 4)


def compute_price_score(
    tickers: list[str], price_sign_map: dict[str, int]
) -> float | None:
    """Average change_pct of theme-relevant tickers, normalized to [-1, 1]."""
    all_tickers = _load_market_tickers()
    if not all_tickers:
        return None

    symbol_set = {t["symbol"].upper() for t in all_tickers}
    relevant = [
        t for t in all_tickers if t["symbol"].upper() in {tk.upper() for tk in tickers}
    ]
    if not relevant:
        return None

    total_weighted = 0.0
    total_weight = 0.0
    for t in relevant:
        change = float(t.get("change_pct", 0.0) or 0.0)
        sign = price_sign_map.get(t["symbol"], 1)
        # Normalize: 10% move = full signal
        score = max(-1.0, min(1.0, change / 10.0)) * sign
        total_weighted += score
        total_weight += 1.0

    return round(total_weighted / total_weight, 4)


def compute_liquidation_score(
    tickers: list[str], lookback_hours: int = 24
) -> float | None:
    """Longs vs shorts skew, inverted (crowded longs = bearish contrarian)."""
    rows = _load_liquidations(lookback_hours)
    if not rows:
        return None

    symbol_set = {tk.upper() for tk in tickers}
    longs = 0.0
    shorts = 0.0
    for r in rows:
        if r["symbol"].upper() in symbol_set:
            val = float(r["usd_value"] or 0.0)
            if r["side"] == "Long":
                longs += val
            else:
                shorts += val

    total = longs + shorts
    if total < MIN_LIQUIDATION_USD:
        # Too small a sample to be signal; let the weight go to other components.
        return None

    # Inverted: longs > shorts means bearish pressure (liquidations on price drops)
    return round((shorts - longs) / total, 4)


def _renormalize_weights(
    weights: dict[str, float], available: dict[str, bool]
) -> dict[str, float]:
    """Redistribute missing component weights proportionally."""
    present = {k: v for k, v in weights.items() if available.get(k, False)}
    total = sum(present.values())
    if total == 0:
        return {k: 0.0 for k in weights}
    return {k: v / total for k, v in present.items()}


def classify_direction(score: int) -> str:
    if score > 20:
        return "bullish"
    if score < -20:
        return "bearish"
    return "neutral"


def classify_confidence(score: int, components: list[float | None]) -> str:
    present = [c for c in components if c is not None]
    abs_score = abs(score)
    if abs_score >= 60 and len(present) >= 3:
        return "high"
    if abs_score >= 30 and len(present) >= 2:
        return "medium"
    return "low"


def detect_divergences(components: dict[str, float]) -> list[dict[str, str]]:
    """Flag when present components have opposite signs with magnitude > 0.1."""
    pos = [c for c in components.values() if c is not None and c > 0.1]
    neg = [c for c in components.values() if c is not None and c < -0.1]
    if pos and neg:
        return [
            {
                "type": "contrarian",
                "description": f"{len(pos)} bullish vs {len(neg)} bearish signals",
            }
        ]
    return []


def _load_shift_cooldowns() -> dict[str, str]:
    conn = get_conn()
    try:
        row = conn.execute("SELECT value_json FROM kv_state WHERE key = ?", (_SHIFT_STATE_KEY,)).fetchone()
    finally:
        conn.close()
    if not row:
        return {}
    try:
        return json.loads(row["value_json"])
    except Exception:
        return {}


def _save_shift_cooldowns(cooldowns: dict[str, str]) -> None:
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES (?,?,?)",
            (_SHIFT_STATE_KEY, json.dumps(cooldowns), datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
    finally:
        conn.close()


_PENDING_SHIFTS: list[dict[str, Any]] = []


def _dispatch_conviction_shifts(results: list[dict[str, Any]], previous: dict[str, int]) -> None:
    """Queue conviction_shift webhooks for themes that moved by >= 15 points.

    This runs inside compute_conviction_scores, which may execute in a worker
    thread (no event loop), so it only queues. The async layer calls
    flush_conviction_shifts() to schedule the actual sends. The cooldown is
    persisted in kv_state so an oscillating score cannot spam subscribers.
    """
    cooldowns = _load_shift_cooldowns()
    now = datetime.now(timezone.utc)
    changed = False
    for r in results:
        old_score = previous.get(r["theme_key"])
        if old_score is None:
            continue
        delta = r["conviction_score"] - old_score
        if abs(delta) < CONVICTION_SHIFT_POINTS:
            continue
        last = cooldowns.get(r["theme_key"])
        if last:
            try:
                if now - datetime.fromisoformat(last) < _SHIFT_COOLDOWN:
                    continue
            except ValueError:
                pass
        cooldowns[r["theme_key"]] = now.isoformat()
        changed = True
        _PENDING_SHIFTS.append(
            {
                "theme_key": r["theme_key"],
                "theme_name": r["display_name"],
                "old_score": old_score,
                "new_score": r["conviction_score"],
                "direction": r["direction"],
                "divergences": r["divergences"],
                "updated_at": r["updated_at"],
            }
        )
    if changed:
        _save_shift_cooldowns(cooldowns)


async def flush_conviction_shifts() -> None:
    """Schedule queued conviction_shift webhooks on the running event loop."""
    while _PENDING_SHIFTS:
        payload = _PENDING_SHIFTS.pop(0)
        asyncio.create_task(
            dispatch_signal_webhooks(
                "conviction_shift",
                payload,
                min_score=abs(payload["new_score"] - payload["old_score"]),
            )
        )


def compute_conviction_scores(delay_minutes: int = 0) -> dict[str, Any]:
    """Main entry point. Returns conviction scores for all themes.

    Results are cached for 60 seconds per (delay, database). ``delay_minutes``
    mirrors the wire's free-tier delay so a free caller cannot infer breaking
    news from a conviction score before ``/api/alerts`` would show it.
    """
    cache_key = (delay_minutes, str(get_db_path()))
    cached = _CONVICTION_CACHE.get(cache_key)
    if cached and time.monotonic() - cached[0] < _CONVICTION_TTL:
        return cached[1]

    previous: dict[str, int] = {}
    if delay_minutes == 0:
        # Only the real-time computation owns the snapshot table and webhooks;
        # a delayed read must never look like a score move.
        conn = get_conn()
        try:
            previous = {
                r["theme_key"]: int(r["conviction_score"])
                for r in conn.execute("SELECT theme_key, conviction_score FROM theme_snapshots").fetchall()
            }
        finally:
            conn.close()

    themes = _load_theme_definitions()
    now = datetime.now(timezone.utc).isoformat()
    results: list[dict[str, Any]] = []
    divergence_alerts: list[dict[str, str]] = []

    for theme in themes:
        theme_key = theme["theme_key"]
        keywords = theme["news_keywords"]
        poly_keywords = theme["polymarket_keywords"]
        ticker_keywords = theme["ticker_keywords"]
        polarity_map = theme.get("polarity_map", {})
        price_sign_map = theme.get("price_sign_map", {})

        news_score = compute_news_score(keywords, exclude_newer_than_minutes=delay_minutes)
        poly_score = compute_polymarket_score(poly_keywords, polarity_map)
        price_score = compute_price_score(ticker_keywords, price_sign_map)
        liq_score = compute_liquidation_score(ticker_keywords)

        available = {
            "news": news_score is not None,
            "polymarket": poly_score is not None,
            "price": price_score is not None,
            "liquidation": liq_score is not None,
        }

        base_weights = {
            "news": theme["weight_news"],
            "polymarket": theme["weight_polymarket"],
            "price": theme["weight_price"],
            "liquidation": theme["weight_liquidation"],
        }
        weights = _renormalize_weights(base_weights, available)

        comp_values = {
            "news": news_score,
            "polymarket": poly_score,
            "price": price_score,
            "liquidation": liq_score,
        }

        raw = sum(
            (comp_values[k] or 0.0) * weights.get(k, 0.0) for k in comp_values
        )
        score = int(max(-100, min(100, round(raw * 100))))
        direction = classify_direction(score)
        confidence = classify_confidence(score, list(comp_values.values()))
        divergences = detect_divergences(comp_values)

        if divergences:
            divergence_alerts.append(
                {
                    "theme_key": theme_key,
                    "theme_name": theme["display_name"],
                    "type": divergences[0]["type"],
                    "description": divergences[0]["description"],
                    "conviction_score": score,
                }
            )

        results.append(
            {
                "theme_key": theme_key,
                "display_name": theme["display_name"],
                "conviction_score": score,
                "direction": direction,
                "confidence": confidence,
                "components": {
                    "news": round(news_score or 0.0, 2),
                    "polymarket": round(poly_score or 0.0, 2),
                    "price": round(price_score or 0.0, 2),
                    "liquidation": round(liq_score or 0.0, 2),
                },
                "available": available,
                "divergences": divergences,
                "updated_at": now,
            }
        )

    if delay_minutes == 0:
        # Persist snapshots
        conn = get_conn()
        try:
            for r in results:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO theme_snapshots (
                        theme_key, conviction_score, direction, confidence,
                        components_json, divergences_json, updated_at
                    ) VALUES (?,?,?,?,?,?,?)
                    """,
                    (
                        r["theme_key"],
                        r["conviction_score"],
                        r["direction"],
                        r["confidence"],
                        json.dumps(r["components"]),
                        json.dumps(r["divergences"]),
                        r["updated_at"],
                    ),
                )
            conn.commit()
        finally:
            conn.close()

    result = {
        "themes": results,
        "divergence_alerts": divergence_alerts,
        "updated_at": now,
    }
    if delay_minutes == 0:
        _dispatch_conviction_shifts(results, previous)
    _CONVICTION_CACHE[cache_key] = (time.monotonic(), result)
    return result
