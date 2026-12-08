"""Unit tests for the Pexels stock-image fallback cache and selection."""

from __future__ import annotations

from pathlib import Path

import pytest

from api import stock_images
from api.db import get_conn, init_db


@pytest.fixture()
def temp_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-stock.db"))
    conn = get_conn()
    init_db(conn)
    conn.close()
    stock_images._invalidate_pool_cache()


def _fake_photo(pid: int) -> dict[str, str]:
    return {
        "id": f"pexels:{pid}",
        "url": f"https://images.pexels.com/photos/{pid}/photo.jpeg?w=1200",
        "thumb_url": f"https://images.pexels.com/photos/{pid}/tiny.jpeg",
        "alt": "Market trading floor",
        "photographer": "Jane Trader",
        "photographer_url": "https://www.pexels.com/@jane",
        "avg_color": "#1A2B3C",
    }


def test_normalize_photos_keeps_only_url_bearing_entries() -> None:
    photos = [
        {"id": 1, "alt": "ok", "photographer": "A", "src": {"landscape": "https://img/1.jpg", "tiny": "https://img/1t.jpg"}, "avg_color": "#000"},
        {"id": 2, "src": {"large": "https://img/2.jpg"}},
        {"id": 3, "src": {}},
    ]
    out = stock_images._normalize_photos(photos)
    assert [p["id"] for p in out] == ["pexels:1", "pexels:2"]
    assert out[0]["url"] == "https://img/1.jpg"
    assert out[0]["thumb_url"] == "https://img/1t.jpg"


@pytest.mark.asyncio
async def test_refresh_is_noop_without_api_key(temp_db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PEXELS_API_KEY", raising=False)
    assert await stock_images.refresh_stock_images(force=True) == 0
    conn = get_conn()
    try:
        assert conn.execute("SELECT COUNT(*) FROM stock_images").fetchone()[0] == 0
    finally:
        conn.close()


@pytest.mark.asyncio
async def test_refresh_writes_once_then_respects_ttl(temp_db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PEXELS_API_KEY", "test-key")
    calls: list[str] = []

    async def fake_search(query: str, per_page: int = 20) -> list[dict[str, str]]:
        calls.append(query)
        return [_fake_photo(len(calls))]

    monkeypatch.setattr(stock_images, "search_photos", fake_search)

    first = await stock_images.refresh_stock_images()
    assert first == len(stock_images.CATEGORY_QUERIES)
    assert len(calls) == len(stock_images.CATEGORY_QUERIES)

    # Within the 7-day TTL nothing is refetched.
    assert await stock_images.refresh_stock_images() == 0
    assert len(calls) == len(stock_images.CATEGORY_QUERIES)

    # Force bypasses the TTL.
    assert await stock_images.refresh_stock_images(force=True) == len(stock_images.CATEGORY_QUERIES)
    assert len(calls) == 2 * len(stock_images.CATEGORY_QUERIES)


@pytest.mark.asyncio
async def test_pool_and_pick_are_deterministic(temp_db: None) -> None:
    conn = get_conn()
    try:
        for idx in range(4):
            conn.execute(
                "INSERT INTO stock_images (id, category, url, fetched_at) VALUES (?,?,?,?)",
                (f"pexels:{idx}", "Finance", f"https://img/{idx}.jpg", "2026-01-01T00:00:00+00:00"),
            )
        conn.commit()
    finally:
        conn.close()
    stock_images._invalidate_pool_cache()

    pool = stock_images.get_stock_pool()
    assert len(pool["Finance"]) == 4
    first = stock_images.pick_fallback("Finance", "alert-123", pool)
    second = stock_images.pick_fallback("Finance", "alert-123", pool)
    assert first == second  # same id -> same image
    picks = {stock_images.pick_fallback("Finance", f"alert-{i}", pool)["url"] for i in range(30)}
    assert len(picks) > 1  # different ids spread across the pool

    # Unknown category falls back to the default pool; empty pool returns None.
    assert stock_images.pick_fallback("Unknown", "x", pool) is not None
    assert stock_images.pick_fallback("Finance", "x", {}) is None


@pytest.mark.asyncio
async def test_pick_fallback_avoids_duplicates_within_a_page(temp_db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    conn = get_conn()
    try:
        for idx in range(4):
            conn.execute(
                "INSERT INTO stock_images (id, category, url, fetched_at) VALUES (?,?,?,?)",
                (f"pexels:{idx}", "Finance", f"https://img.test/{idx}.jpg", "2026-01-01T00:00:00+00:00"),
            )
        conn.commit()
    finally:
        conn.close()
    stock_images._invalidate_pool_cache()
    pool = stock_images.get_stock_pool()

    used: set[str] = set()
    urls = [stock_images.pick_fallback("Finance", f"alert-{i}", pool, used)["url"] for i in range(4)]
    assert len(set(urls)) == 4  # one page never repeats a fallback

    # Still deterministic when the duplicate guard is not used.
    assert stock_images.pick_fallback("Finance", "alert-1", pool) == stock_images.pick_fallback("Finance", "alert-1", pool)
