"""Pexels-backed stock-image fallbacks for news cards.

The API key is read from the environment only (same rule as ``NVIDIA_API_KEY``);
nothing secret is ever sent to the browser. One search per news category is
cached in SQLite for a week, so the whole feature costs a handful of requests
per month against Pexels' 200/hour limit.
"""

from __future__ import annotations

import hashlib
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from api.db import get_conn, get_db_path

PEXELS_SEARCH_URL = "https://api.pexels.com/v1/search"
STOCK_TTL = timedelta(days=7)
PER_CATEGORY = 20
DEFAULT_CATEGORY = "Finance"
_POOL_CACHE_TTL = 60.0

# Editorial queries per wire category. Tune freely; each is one cached request.
CATEGORY_QUERIES: dict[str, str] = {
    "Finance": "wall street stock market",
    "Crypto": "bitcoin cryptocurrency",
    "Stocks": "stock exchange trading",
    "Tech": "data center server room",
    "Energy": "oil refinery energy",
    "Politics": "government capitol building",
}

_pool_cache: dict[str, tuple[float, dict[str, list[dict[str, Any]]]]] = {}


def _api_key() -> str:
    return os.environ.get("PEXELS_API_KEY", "").strip()


async def search_photos(query: str, per_page: int = PER_CATEGORY) -> list[dict[str, Any]]:
    """Search Pexels and normalize photos to the fields we cache."""
    key = _api_key()
    if not key:
        return []
    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get(
            PEXELS_SEARCH_URL,
            params={"query": query, "orientation": "landscape", "per_page": per_page},
            headers={"Authorization": key},
        )
        if resp.status_code != 200:
            return []
        photos = resp.json().get("photos", [])
    return _normalize_photos(photos)


def _normalize_photos(photos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep only photos with a usable landscape URL and flatten to cached fields."""
    out: list[dict[str, Any]] = []
    for photo in photos:
        src = photo.get("src") or {}
        url = src.get("landscape") or src.get("large") or ""
        if not url:
            continue
        out.append(
            {
                "id": f"pexels:{photo.get('id')}",
                "url": url,
                "thumb_url": src.get("tiny") or "",
                "alt": photo.get("alt") or "",
                "photographer": photo.get("photographer") or "",
                "photographer_url": photo.get("photographer_url") or "",
                "avg_color": photo.get("avg_color") or "",
            }
        )
    return out


async def refresh_stock_images(force: bool = False) -> int:
    """Refresh stale category pools. Returns the number of photos written."""
    if not _api_key():
        return 0
    now = datetime.now(timezone.utc)
    conn = get_conn()
    try:
        stale = []
        for category in CATEGORY_QUERIES:
            latest = conn.execute(
                "SELECT MAX(fetched_at) AS ts FROM stock_images WHERE category = ?",
                (category,),
            ).fetchone()["ts"]
            if force or not latest or datetime.fromisoformat(latest) <= now - STOCK_TTL:
                stale.append(category)
    finally:
        conn.close()
    if not stale:
        return 0

    # Network work happens before the write transaction: SQLite must never be
    # locked across awaits (it would block every other writer until timeout).
    fetched: dict[str, list[dict[str, Any]]] = {}
    for category in stale:
        photos = await search_photos(CATEGORY_QUERIES[category])
        if photos:
            fetched[category] = photos
    if not fetched:
        return 0

    written = 0
    conn = get_conn()
    try:
        for category, photos in fetched.items():
            for photo in photos:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO stock_images
                        (id, category, url, thumb_url, alt, photographer,
                         photographer_url, avg_color, fetched_at)
                    VALUES (?,?,?,?,?,?,?,?,?)
                    """,
                    (
                        photo["id"],
                        category,
                        photo["url"],
                        photo["thumb_url"],
                        photo["alt"],
                        photo["photographer"],
                        photo["photographer_url"],
                        photo["avg_color"],
                        now.isoformat(),
                    ),
                )
                written += 1
        conn.commit()
    finally:
        conn.close()
    _invalidate_pool_cache()
    return written


def _invalidate_pool_cache() -> None:
    _pool_cache.clear()


def get_stock_pool() -> dict[str, list[dict[str, Any]]]:
    """Return the cached category -> photos map, re-read from SQLite every minute."""
    key = str(get_db_path())
    now = time.monotonic()
    cached = _pool_cache.get(key)
    if cached and now - cached[0] < _POOL_CACHE_TTL:
        return cached[1]

    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT category, url, thumb_url, alt, photographer, photographer_url, avg_color "
            "FROM stock_images ORDER BY fetched_at DESC"
        ).fetchall()
    finally:
        conn.close()

    pool: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        pool.setdefault(row["category"], []).append(dict(row))
    _pool_cache[key] = (now, pool)
    return pool


def pick_fallback(
    category: str,
    alert_id: str,
    pool: dict[str, list[dict[str, Any]]] | None = None,
    used: set[str] | None = None,
) -> dict[str, Any] | None:
    """Deterministically pick a stock photo so a card keeps its image across reloads.

    When ``used`` is given, the pick probes forward to the next unused photo URL,
    so a single page never shows the same fallback twice.
    """
    pool = pool if pool is not None else get_stock_pool()
    items = pool.get(category) or pool.get(DEFAULT_CATEGORY) or []
    if not items:
        return None
    index = int(hashlib.sha1(alert_id.encode()).hexdigest(), 16) % len(items)
    if used is not None:
        for step in range(len(items)):
            candidate = (index + step) % len(items)
            if items[candidate]["url"] not in used:
                index = candidate
                break
        used.add(items[index]["url"])
    return items[index]
