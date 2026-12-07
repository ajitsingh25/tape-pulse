import asyncio
import html
import re
from collections import Counter
from urllib.parse import urljoin

import httpx

from api.db import get_conn
from api.net_safety import validate_public_url

# URLs that are publisher-wide placeholders, not article images.
_DEFAULT_IMAGE_MARKERS = (
    "static.seekingalpha.com/assets/og_image",
)
DEFAULT_IMAGE_REPEAT = 3

_META_PATTERNS = [
    re.compile(r'<meta[^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\'][^>]+content=["\'](https?://[^"\']+)["\']', re.I),
    re.compile(r'<meta[^>]+content=["\'](https?://[^"\']+)["\'][^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\']', re.I),
]


def normalize_image_url(url: str) -> str:
    """Unescape entities and force https so the HTTPS terminal never hits mixed content."""
    url = html.unescape(url or "").strip()
    if url.startswith("http://"):
        return "https://" + url[len("http://") :]
    return url


def is_default_image(conn, url: str) -> bool:
    """True when a URL is a known placeholder or already reused across alerts."""
    low = url.lower()
    if any(marker in low for marker in _DEFAULT_IMAGE_MARKERS):
        return True
    count = conn.execute("SELECT COUNT(*) FROM alerts WHERE image_url = ?", (url,)).fetchone()[0]
    return count >= DEFAULT_IMAGE_REPEAT


def extract_og_image(html_text: str) -> str:
    """Extract og:image or twitter:image URL from HTML head snippet."""
    for pat in _META_PATTERNS:
        m = pat.search(html_text)
        if m:
            url = m.group(1).strip()
            if url and "googleusercontent.com/proxy" not in url and "gstatic.com" not in url:
                return url
    return ""


async def _fetch_og_image(client: httpx.AsyncClient, url: str, max_hops: int = 3) -> str:
    """Fetch a page whose URL is feed-controlled, validating every redirect hop."""
    for _ in range(max_hops + 1):
        try:
            validate_public_url(url)
        except ValueError:
            return ""
        resp = await client.get(url)
        if resp.is_redirect:
            url = urljoin(str(resp.url), resp.headers.get("location", ""))
            continue
        if resp.status_code != 200:
            return ""
        return extract_og_image(resp.text[:32768])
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
        async with httpx.AsyncClient(timeout=5.0, follow_redirects=False, headers=headers) as client:
            async def _one(url: str) -> str:
                async with sem:
                    try:
                        return await _fetch_og_image(client, url)
                    except Exception:
                        return ""

            urls = await asyncio.gather(*[_one(u) for _, u in targets])

        updated = 0
        batch_counts = Counter(u for u in urls if u)
        for (aid, _), img_url in zip(targets, urls):
            img_url = normalize_image_url(img_url or "")
            if not img_url:
                continue
            # Reject publisher defaults: repeated within this batch or already reused in the DB.
            if batch_counts[img_url] > 1 or is_default_image(conn, img_url):
                continue
            conn.execute("UPDATE alerts SET image_url = ? WHERE id = ?", (img_url, aid))
            updated += 1
        conn.commit()
        return updated
    finally:
        conn.close()
