from datetime import datetime, timedelta, timezone
import asyncio
import json
import time
from typing import Any
import httpx
from api.ai_service import _call_nim_json
from api.db import get_conn
from api.world_sources import yes_probability

_MAX_Q = 80
_TIMEOUT = 8.0
_HEADERS = {"User-Agent": "TapePulse/2.0"}


def _fetch_sqlite_alerts(query: str, cutoff_iso: str, upper_iso: str | None = None) -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        like = f"%{query}%"
        sql = (
            "SELECT id, source_name, title, source_url, published_at "
            "FROM alerts WHERE (title LIKE ? OR summary LIKE ?) AND published_at >= ?"
        )
        params: list[Any] = [like, like, cutoff_iso]
        if upper_iso:
            # Free tier sees only alerts past the 5-minute wire delay.
            sql += " AND published_at <= ?"
            params.append(upper_iso)
        rows = conn.execute(sql + " ORDER BY published_at DESC LIMIT 8", params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


async def _fetch_hn(client: httpx.AsyncClient, query: str, cutoff: int) -> list[dict[str, Any]]:
    try:
        r = await client.get(
            "https://hn.algolia.com/api/v1/search",
            params={"query": query, "tags": "story", "numericFilters": f"created_at_i>{cutoff}", "hitsPerPage": 8},
        )
        if r.status_code != 200:
            return []
        out = []
        for h in r.json().get("hits", []):
            oid = h.get("objectID", "")
            out.append({
                "title": h.get("title") or "",
                "url": h.get("url") or f"https://news.ycombinator.com/item?id={oid}",
                "points": int(h.get("points") or 0),
                "num_comments": int(h.get("num_comments") or 0),
                "created_at": h.get("created_at") or "",
            })
        return out
    except Exception:
        return []


async def _fetch_polymarket(client: httpx.AsyncClient, query: str) -> list[dict[str, Any]]:
    try:
        r = await client.get("https://gamma-api.polymarket.com/public-search", params={"q": query})
        if r.status_code != 200:
            return []
        events = r.json().get("events") or []
        out = []
        for ev in events[:6]:
            markets = ev.get("markets") or []
            if not markets:
                continue
            yes_pct = yes_probability(markets[0])
            if yes_pct is None:
                continue
            slug = ev.get("slug") or ""
            out.append({
                "title": ev.get("title") or "",
                "url": f"https://polymarket.com/event/{slug}" if slug else "https://polymarket.com",
                "yes_pct": round(yes_pct, 1),
                "volume_24h": float(ev.get("volume24hr") or 0.0),
            })
        return out
    except Exception:
        return []


async def _fetch_devto(client: httpx.AsyncClient, query: str) -> list[dict[str, Any]]:
    words = [w.lower() for w in query.split() if w.isalnum()]
    if not words:
        return []
    try:
        r = await client.get("https://dev.to/api/articles", params={"tag": words[0], "per_page": 5})
        if r.status_code != 200 or not isinstance(r.json(), list):
            return []
        return [
            {
                "title": a.get("title") or "",
                "url": a.get("url") or "",
                "reactions": int(a.get("public_reactions_count") or 0),
                "published_at": a.get("published_at") or "",
            }
            for a in r.json()[:5]
        ]
    except Exception:
        return []


async def _fetch_lemmy(client: httpx.AsyncClient, query: str, days: int) -> list[dict[str, Any]]:
    try:
        sort_mode = "TopWeek" if days <= 7 else "TopMonth"
        r = await client.get(
            "https://lemmy.world/api/v3/search",
            params={"q": query, "type_": "Posts", "sort": sort_mode, "limit": 6},
        )
        if r.status_code != 200:
            return []
        out = []
        for item in r.json().get("posts", [])[:6]:
            p = item.get("post") or {}
            c = item.get("counts") or {}
            comm = item.get("community") or {}
            out.append({
                "title": p.get("name") or "",
                "url": p.get("url") or p.get("ap_id") or "https://lemmy.world",
                "community": comm.get("name") or "lemmy",
                "score": int(c.get("score") or 0),
                "comments": int(c.get("comments") or 0),
            })
        return out
    except Exception:
        return []


async def fetch_pulse_30d(query: str, days: int = 7, delay_minutes: int = 0) -> dict[str, Any]:
    """Fetch multi-source topic pulse (News archive, HN, Polymarket, Dev.to) for N days."""
    q = query.strip()[:_MAX_Q]
    days = max(1, min(90, int(days)))
    if not q:
        return {"query": "", "days": days, "news": [], "hackernews": [], "polymarket": [], "devto": [], "lemmy": [], "synthesis": "", "trends": []}

    cutoff = int(time.time()) - (days * 86400)
    cutoff_iso = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    upper_iso = (datetime.now(timezone.utc) - timedelta(minutes=delay_minutes)).isoformat() if delay_minutes else None
    news_task = asyncio.to_thread(_fetch_sqlite_alerts, q, cutoff_iso, upper_iso)
    async with httpx.AsyncClient(timeout=_TIMEOUT, follow_redirects=True, headers=_HEADERS) as client:
        news, hn, poly, devto, lemmy = await asyncio.gather(
            news_task,
            _fetch_hn(client, q, cutoff),
            _fetch_polymarket(client, q),
            _fetch_devto(client, q),
            _fetch_lemmy(client, q, days),
        )

    synthesis = ""
    trends: list[str] = []
    evidence = (
        [f"[News] {x['title']}" for x in news[:5]]
        + [f"[HN {x['points']}pts] {x['title']}" for x in hn[:5]]
        + [f"[Lemmy {x['score']}pts] {x['title']}" for x in lemmy[:4]]
        + [f"[Polymarket {x['yes_pct']}%] {x['title']}" for x in poly[:4]]
    )
    if evidence:
        try:
            ai = await _call_nim_json(
                prompt=f"Topic: {q}\nLast {days} days signals:\n" + "\n".join(evidence),
                system=(
                    f"You are a research analyst. Return ONLY valid JSON with keys: "
                    f'"synthesis" (2 concise sentences on the last {days}-day narrative), '
                    '"trends" (array of 3 short takeaway bullets).'
                ),
            )
            synthesis = str(ai.get("synthesis") or "")
            trends = [str(t) for t in (ai.get("trends") or [])[:3]]
        except Exception:
            pass

    return {
        "query": q,
        "days": days,
        "news": news,
        "hackernews": hn,
        "polymarket": poly,
        "devto": devto,
        "lemmy": lemmy,
        "synthesis": synthesis,
        "trends": trends,
    }
