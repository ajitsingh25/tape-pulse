"""Unit tests for the Conviction Engine scoring primitives."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from api import conviction
from api.db import get_conn, init_db


@pytest.fixture()
def temp_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-conviction.db"))
    conn = get_conn()
    init_db(conn)
    conn.close()


def _insert_alert(alert_id: str, title: str, direction: str, minutes_ago: int, importance: int = 80) -> None:
    published = (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat()
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO alerts (id, title, category, source_name, source_domain, source_url,
                                summary, impact_direction, importance_overall, published_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            """,
            (alert_id, title, "Finance", "TEST", "test.com", "https://test.com",
             "", direction, importance, published),
        )
        conn.commit()
    finally:
        conn.close()


def _insert_liquidation(liq_id: str, symbol: str, side: str, usd: float) -> None:
    occurred = datetime.now(timezone.utc).isoformat()
    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO liquidations (id, symbol, exchange, side, quantity, price, usd_value, occurred_at) VALUES (?,?,?,?,?,?,?,?)",
            (liq_id, symbol, "OKX", side, 1.0, usd, usd, occurred),
        )
        conn.commit()
    finally:
        conn.close()


def test_matches_any_handles_phrases_and_word_boundaries() -> None:
    assert conviction._matches_any("Spot ETF inflows hit a record", ["spot etf"])
    assert not conviction._matches_any("Natural gas prices fall", ["gas natural"])
    assert conviction._matches_any("Natural gas prices fall", ["natural gas"])
    assert not conviction._matches_any("Software warning issued", ["war"])
    assert conviction._matches_any("Nvidia unveils a chip", ["nvidia"])


def test_news_score_applies_free_tier_delay(temp_db: None) -> None:
    _insert_alert("a1", "Fed signals pause", "up", minutes_ago=10)
    _insert_alert("a2", "Fed shocks with hike", "down", minutes_ago=1)

    # Both alerts counted -> they cancel out.
    assert conviction.compute_news_score(["fed"]) == 0.0
    # With the 5-minute delay the fresh bearish alert is hidden.
    assert conviction.compute_news_score(["fed"], exclude_newer_than_minutes=5) == 1.0


def test_liquidation_score_ignores_tiny_notional(temp_db: None) -> None:
    _insert_liquidation("l1", "BTC", "Long", 1_000.0)
    assert conviction.compute_liquidation_score(["BTC"]) is None

    _insert_liquidation("l2", "BTC", "Short", 200_000.0)
    score = conviction.compute_liquidation_score(["BTC"])
    assert score is not None and score > 0  # shorts liquidated = contrarian bullish


def test_conviction_results_are_cached_per_delay(temp_db: None) -> None:
    real_time = conviction.compute_conviction_scores()
    assert conviction.compute_conviction_scores() is real_time
    delayed = conviction.compute_conviction_scores(delay_minutes=5)
    assert delayed is not real_time
    assert all(-100 <= t["conviction_score"] <= 100 for t in delayed["themes"])


@pytest.mark.asyncio
async def test_conviction_shift_dispatches_once_then_cools_down(temp_db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio

    calls: list[tuple[str, dict, int]] = []

    async def fake_dispatch(event_type: str, signal: dict, min_score: int = 0) -> int:
        calls.append((event_type, signal, min_score))
        return 0

    monkeypatch.setattr(conviction, "dispatch_signal_webhooks", fake_dispatch)
    conviction._CONVICTION_CACHE.clear()

    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO theme_snapshots (theme_key, conviction_score, direction, confidence, components_json, divergences_json, updated_at)"
            " VALUES ('fed_rates', -100, 'bearish', 'high', '{}', '[]', '2026-01-01T00:00:00+00:00')"
        )
        conn.commit()
    finally:
        conn.close()

    conviction.compute_conviction_scores()
    await conviction.flush_conviction_shifts()
    await asyncio.sleep(0)
    assert len(calls) == 1
    assert calls[0][0] == "conviction_shift"
    assert calls[0][1]["theme_key"] == "fed_rates"

    # Force the same big move again: the persisted cooldown suppresses a second dispatch.
    conn = get_conn()
    try:
        conn.execute("UPDATE theme_snapshots SET conviction_score = -100 WHERE theme_key = 'fed_rates'")
        conn.commit()
    finally:
        conn.close()
    conviction._CONVICTION_CACHE.clear()
    conviction.compute_conviction_scores()
    await conviction.flush_conviction_shifts()
    await asyncio.sleep(0)
    assert len(calls) == 1


def test_detect_divergences_flags_opposing_components() -> None:
    out = conviction.detect_divergences({"news": 0.6, "polymarket": -0.5, "price": 0.0, "liquidation": None})
    assert out and out[0]["type"] == "contrarian"
    assert conviction.detect_divergences({"news": 0.4, "polymarket": 0.2, "price": 0.1, "liquidation": 0.0}) == []
