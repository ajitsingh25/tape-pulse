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
