import asyncio
import re
import httpx
from api.db import get_conn

_META_PATTERNS = [
    re.compile(r'<meta[^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\'][^>]+content=["\'](https?://[^"\']+)["\']', re.I),
    re.compile(r'<meta[^>]+content=["\'](https?://[^"\']+)["\'][^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\']', re.I),
]


def extract_og_image(html_text: str) -> str:
    """Extract og:image or twitter:image URL from HTML head snippet."""
    for pat in _META_PATTERNS:
        m = pat.search(html_text)
        if m:
            url = m.group(1).strip()
            if url and "googleusercontent.com/proxy" not in url and "gstatic.com" not in url:
                return url
    return ""


async def enrich_missing_images(limit: int = 50) -> int:
    """Fetch og:image thumbnails for recent alerts that have no image_url."""
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT id, source_url FROM alerts "
            "WHERE image_url = '' AND source_url LIKE 'http%' AND source_url NOT LIKE '%news.google.com%' "
            "ORDER BY published_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        if not rows:
            return 0
        targets = [(r[0], r[1]) for r in rows]

        sem = asyncio.Semaphore(10)
        headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) TapePulse/2.0"}
        async with httpx.AsyncClient(timeout=5.0, follow_redirects=True, headers=headers) as client:
            async def _one(url: str) -> str:
                async with sem:
                    try:
                        resp = await client.get(url)
                        if resp.status_code != 200:
                            return ""
                        return extract_og_image(resp.text[:32768])
                    except Exception:
                        return ""

            urls = await asyncio.gather(*[_one(u) for _, u in targets])

        updated = 0
        for (aid, _), img_url in zip(targets, urls):
            if img_url:
                conn.execute("UPDATE alerts SET image_url = ? WHERE id = ?", (img_url, aid))
                updated += 1
        conn.commit()
        return updated
    finally:
        conn.close()
