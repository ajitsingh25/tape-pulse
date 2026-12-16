"""Live ingestion engine for TapePulse using verified zero-key public APIs, RSS feeds, and exchange WebSockets."""

from __future__ import annotations

import asyncio
import hashlib
import html
import json
import logging
import re
import xml.etree.ElementTree as ET
from urllib.parse import urlparse
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Awaitable, Callable

import httpx
import websockets

from api.db import get_conn
from api.dedupe import is_similar_headline, title_tokens
from api.image_enrichment import enrich_missing_images, normalize_image_url
from api.notifier import dispatch_alert_webhooks, dispatch_signal_webhooks
from api.story_rank import (
    MAX_BREAKING_PER_HOUR,
    breaking_reason,
    detect_tickers,
    routine_kind,
    score_story,
    source_tier,
)
from api.world_sources import (
    WORLDMONITOR_RSS_FEEDS,
    fetch_world_signals_payload,
    fetch_yahoo_macro_tickers,
)

logger = logging.getLogger("tapepulse.ingestor")

# Link shorteners/aggregators that must never be presented as the publisher.
_AGGREGATOR_HOSTS = ("flipboard.com", "flip.it", "feedproxy.google.com", "lnkd.in")


def _to_float(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() == "null":
        return None
    try:
        return float(s)
    except ValueError:
        return None

BASE_RSS_FEEDS: list[tuple[str, str, str, str]] = [
    ("CNBC", "cnbc.com", "Finance", "https://www.cnbc.com/id/10000664/device/rss/rss.html"),
    ("CNBC TECH", "cnbc.com", "Tech", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069"),
    ("COINDESK", "coindesk.com", "Crypto", "https://www.coindesk.com/arc/outboundfeeds/rss/"),
    ("COINTELEGRAPH", "cointelegraph.com", "Crypto", "https://cointelegraph.com/rss"),
    ("FED", "federalreserve.gov", "Finance", "https://www.federalreserve.gov/feeds/press_all.xml"),
    ("BBC BIZ", "bbc.com", "Finance", "https://feeds.bbci.co.uk/news/business/rss.xml"),
    ("TECHCRUNCH", "techcrunch.com", "Tech", "https://techcrunch.com/feed/"),
    ("HN", "news.ycombinator.com", "Tech", "https://hnrss.org/frontpage"),
    ("GNEWS", "news.google.com", "Stocks", "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en"),
]

RSS_FEEDS: list[tuple[str, str, str, str]] = BASE_RSS_FEEDS + WORLDMONITOR_RSS_FEEDS

def _classify_alert(
    title: str, default_cat: str, summary: str = "", source_name: str = "", published_at: str | None = None
) -> tuple[str, list[str], str, str, int]:
    """Category, tickers, primary asset, direction and a feature-based score."""
    low = f"{title} {summary}".lower()
    tickers = detect_tickers(f"{title} {summary}")

    cat = default_cat
    if any(k in low for k in ["bitcoin", "crypto", "ethereum", "solana", "defi", "token", "stablecoin", "blockchain", "binance", "coinbase"]):
        cat = "Crypto"
    elif any(k in low for k in ["oil", "opec", "lng", "natural gas", "crude", "brent", "wti", "pipeline", "tanker", "uranium", "refinery", "energy"]):
        cat = "Energy"
    elif any(k in low for k in ["fed", "federal reserve", "treasury", "inflation", "yield", "cpi", "gdp", "rate", "central bank", "deficit", "ecb", "boe"]):
        cat = "Finance"
    elif any(k in low for k in ["nvidia", "apple", "tesla", "microsoft", "shares", "earnings", "nasdaq", "stock", "s&p"]):
        cat = "Stocks"
    elif any(k in low for k in ["trump", "congress", "senate", "white house", "tariff", "election", "parliament", "sanction", "minister", "ukraine", "gaza", "nato", "iran", "taiwan", "un ", "treaty", "defense"]):
        cat = "Politics"
    elif any(k in low for k in ["ai ", "openai", "anthropic", "gemini", "chip", "semiconductor", "cyber", "software", "startup", "cisa", "vulnerability", "outage", "breach"]):
        cat = "Tech"

    direction = "neutral"
    if any(w in low for w in ["surge", "soar", "rally", "record high", "inflow", "beat", "approv", "rise", "jump", "gain", "climb"]):
        direction = "up"
    elif any(w in low for w in ["drop", "fall", "plunge", "crash", "hack", "warn", "slump", "cut", "low", "loss", "selloff", "tumble"]):
        direction = "down"

    asset = tickers[0] if tickers else cat
    score = score_story(title, summary, source_name or "", cat, tickers, published_at)
    return cat, tickers, asset, direction, score


_COUNTRY_KEYWORDS: list[tuple[str, list[str]]] = [
    ("China", ["china", "chinese", "beijing", "xi jinping", "pboc", "taiwan", "hong kong", "shanghai"]),
    ("Japan", ["japan", "japanese", "tokyo", "bank of japan", "boj ", "nikkei"]),
    ("India", ["india", "indian", "new delhi", "mumbai", "rbi ", "modi", "hindu"]),
    ("United Kingdom", ["united kingdom", "britain", "british", "bank of england", "boe ", "london", "england", "starmer", " uk "]),
    ("Netherlands", ["netherlands", "dutch", "amsterdam", "the hague", "rotterdam"]),
    ("Europe", ["europe", "european", "eurozone", "euro area", "ecb ", "lagarde", "brussels", "germany", "german", "france", "french", "ukraine", "russia", "zelensky", "macron", "berlin", "paris", "italy", "spain"]),
    ("Middle East", ["israel", "gaza", "iran", "tehran", "saudi", "opec", "qatar", "uae", "dubai", "syria", "middle east", "yemen", "red sea"]),
    ("Thailand", ["thailand", "thai", "bangkok", "baht", "bank of thailand"]),
    ("Pakistan", ["pakistan", "karachi", "lahore", "islamabad", "rupee", "state bank of pakistan"]),
    ("Kenya", ["kenya", "nairobi", "mombasa", "shilling", "central bank of kenya"]),
    ("Africa", ["africa", "african", "nigeria", "lagos", "ghana", "accra", "senegal", "dakar", "niger", "bamako", "au ", "african union"]),
    ("Canada", ["canada", "canadian", "ottawa", "toronto", "bank of canada"]),
    ("Australia", ["australia", "australian", "sydney", "melbourne", "rba "]),
    ("United States", ["u.s.", "united states", "federal reserve", "fomc", "powell", "wall street", "white house", "trump", "biden", "treasury", "congress", "senate", "pentagon", "nasdaq", "sec ", "cftc", "california", "new york", "washington"]),
]

# Institution words that exist in many countries: only used when no explicit
# country term matched ("Dutch Senate" must be the Netherlands, not the US).
_COUNTRY_WEAK_TERMS = {"senate", "congress", "treasury", "sec ", "parliament", "minister"}

_SOURCE_DEFAULT_COUNTRY: dict[str, str] = {
    "FED": "United States",
    "SEC": "United States",
    "CNBC": "United States",
    "CNBC TECH": "United States",
    "CNBC TOP": "United States",
    "MARKETWATCH": "United States",
    "SEEKING ALPHA": "United States",
    "NPR": "United States",
    "AXIOS": "United States",
    "DEFENSE NEWS": "United States",
    "TECHCRUNCH": "United States",
    "DW": "Europe",
    "FRANCE24": "Europe",
    "ECB PRESS": "Europe",
    "BBC BIZ": "United Kingdom",
    "FOX NEWS": "United States",
    "TELEGRAPH": "United Kingdom",
    "FT": "United Kingdom",
    "BOE NEWS": "United Kingdom",
    "SKY WORLD": "United Kingdom",
    "SCMP BIZ": "China",
    "JAPAN TIMES": "Japan",
    "BBC ASIA": "Asia-Pacific",
    "BANGKOK POST": "Asia-Pacific",
    "DAWN PAKISTAN": "Asia-Pacific",
    "THE HINDU BIZ": "India",
    "ALLAFRICA": "Africa",
    "DAILY NATION": "Africa",
    "BBC ME": "Middle East",
    "ALJAZEERA": "Middle East",
    "BLOOMBERG": "United States",
    "WSJ": "United States",
    "POLITICO": "United States",
    "WIRED": "United States",
    "AP NEWS": "United States",
    "BIZ INSIDER": "United States",
    "THESTREET": "United States",
    "BENZINGA": "United States",
    "THE HILL": "United States",
    "BLOOMBERG UK": "United Kingdom",
    "CITY AM": "United Kingdom",
    "ECONOMIST": "United Kingdom",
    "STRAITS TIMES": "Asia-Pacific",
    "ABC AU": "Australia",
    "BLOOMBERG MKTS": "United States",
    "FORBES": "United States",
    "ANTHROPIC NEWS": "United States",
    "BTC MAG": "United States",
}


def detect_alert_country(title: str, source_name: str, summary: str = "") -> str:
    """Infer primary country or region from headline/summary keywords, then feed origin."""
    cleaned = re.sub(r"[^a-z0-9.]+", " ", f"{title.lower()} {summary.lower()}")
    padded = f" {cleaned} "
    # Pass 1: explicit country/region terms only.
    for region, kws in _COUNTRY_KEYWORDS:
        if any(k in padded for k in kws if k not in _COUNTRY_WEAK_TERMS):
            return region
    # Pass 2: generic institution words (senate, treasury...) when nothing explicit matched.
    for region, kws in _COUNTRY_KEYWORDS:
        if any(k in padded for k in kws if k in _COUNTRY_WEAK_TERMS):
            return region
    return _SOURCE_DEFAULT_COUNTRY.get(source_name, "Global")


def backfill_alert_countries() -> int:
    """Update existing live-ingested alerts in SQLite with detected country/region labels."""
    conn = get_conn()
    updated = 0
    try:
        rows = conn.execute("SELECT id, title, source_name, summary, country FROM alerts WHERE id LIKE 'L%'").fetchall()
        for r in rows:
            new_c = detect_alert_country(r["title"], r["source_name"], r["summary"] or "")
            if new_c != r["country"]:
                conn.execute("UPDATE alerts SET country = ? WHERE id = ?", (new_c, r["id"]))
                updated += 1
        conn.commit()
    finally:
        conn.close()
    return updated


# Bump when scoring/ticker/breaking rules change so old rows are recomputed once.
STORY_RANK_VERSION = 3


def recalibrate_recent_alerts(hours: int = 72) -> int:
    """Recompute score, tickers, country and breaking for recent rows, once per version.

    Rows keep their identity and text; only derived metadata is refreshed.
    Breaking is capped to the last hour so history cannot stay inflated.
    """
    conn = get_conn()
    updated = 0
    try:
        marker = conn.execute("SELECT value_json FROM kv_state WHERE key = 'story_rank_version'").fetchone()
        if marker:
            try:
                if int(json.loads(marker["value_json"]) or 0) >= STORY_RANK_VERSION:
                    return 0
            except (ValueError, TypeError):
                pass
        now = datetime.now(timezone.utc)
        cutoff = (now - timedelta(hours=hours)).isoformat()
        one_hour_ago = (now - timedelta(hours=1)).isoformat()
        rows = conn.execute(
            "SELECT id, title, summary, source_name, category, published_at, country, source_url, source_domain "
            "FROM alerts WHERE published_at >= ? ORDER BY published_at DESC",
            (cutoff,),
        ).fetchall()
        breaking_count = 0
        for r in rows:
            summary = r["summary"] or ""
            tickers = detect_tickers(f"{r['title']} {summary}")
            score = score_story(r["title"], summary, r["source_name"], r["category"], tickers, r["published_at"])
            feed = max(5, min(98, score + source_tier(r["source_name"]) // 4 - 2))
            country = detect_alert_country(r["title"], r["source_name"], summary)
            is_breaking = 0
            if (
                r["published_at"] >= one_hour_ago
                and breaking_count < MAX_BREAKING_PER_HOUR
                and not routine_kind(r["title"], summary)
                and breaking_reason(r["title"], summary, score)
            ):
                is_breaking = 1
                breaking_count += 1
            source_url = r["source_url"]
            host = urlparse(source_url or "").netloc.lower()
            if any(agg in host for agg in _AGGREGATOR_HOSTS) and r["source_domain"] not in host:
                source_url = f"https://{r['source_domain']}"
            conn.execute(
                "UPDATE alerts SET tickers_json = ?, importance_overall = ?, importance_feed = ?, "
                "country = ?, is_breaking = ?, source_url = ? WHERE id = ?",
                (json.dumps(tickers), score, feed, country, is_breaking, source_url, r["id"]),
            )
            updated += 1
        conn.execute(
            "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('story_rank_version', ?, ?)",
            (json.dumps(STORY_RANK_VERSION), now.isoformat()),
        )
        conn.commit()
    finally:
        conn.close()
    return updated


def _first_el(parent: ET.Element, *tags: str) -> ET.Element | None:
    """Return first matching XML child element using explicit None checks."""
    for tag in tags:
        el = parent.find(tag)
        if el is not None:
            return el
    return None


_CRYPTO_CHART_TOKENS = {
    "btcusdt": "BTC",
    "btc-usdt": "BTC",
    "btcusd": "BTC",
    "ethusdt": "ETH",
    "eth-usdt": "ETH",
    "ethusd": "ETH",
    "solusdt": "SOL",
    "xrpusdt": "XRP",
    "dogeusdt": "DOGE",
}


def _image_conflicts_with_story(url: str, tickers: list[str], category: str) -> bool:
    """Reject an image URL that clearly shows a different asset's price chart.

    Conservative: only flags known crypto pair slugs when the story is not about
    that asset. Ordinary publisher photos are never touched.
    """
    low = (url or "").lower()
    for token, asset in _CRYPTO_CHART_TOKENS.items():
        if token in low and asset not in tickers and category != "Crypto":
            return True
    return False


def _extract_rss_image(item: ET.Element, desc_el: ET.Element | None) -> str:
    """Extract thumbnail URL from RSS media/enclosure tags or embedded img tag."""
    media_ns = "{http://search.yahoo.com/mrss/}"
    for tag in (f"{media_ns}content", f"{media_ns}thumbnail", "enclosure"):
        el = item.find(tag)
        if el is not None:
            url = (el.attrib.get("url") or "").strip()
            mtype = (el.attrib.get("type") or "").lower()
            if url.startswith("http") and (not mtype or mtype.startswith("image/") or tag != "enclosure"):
                return normalize_image_url(url)
    if desc_el is not None and desc_el.text:
        m = re.search(r'<img[^>]+src=["\'](https?://[^"\']+)["\']', desc_el.text, re.IGNORECASE)
        if m:
            return normalize_image_url(m.group(1))
    return ""


def _parse_feed_datetime(text: str) -> datetime | None:
    """Parse RFC-2822 (RSS) or ISO-8601 (Atom) dates. Naive values are UTC.

    Detects ISO by its leading date, not by a "T" substring (weekdays like
    "Tue, 08 Dec ..." contain a T and used to be misrouted).
    """
    raw = (text or "").strip()
    if not raw:
        return None
    try:
        if re.match(r"^\d{4}-\d{2}-\d{2}", raw):
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        else:
            dt = parsedate_to_datetime(raw)
    except Exception:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


_FEED_HTTP_CACHE: dict[str, tuple[str | None, str | None]] = {}


def _parse_xml_text(text: str) -> ET.Element:
    return ET.fromstring(text.lstrip("\ufeff"))


async def fetch_live_rss(
    broadcast: Callable[[dict[str, Any]], Awaitable[None]],
    limit_feeds: int | None = None,
    offset_feeds: int = 0,
) -> int:
    inserted = 0
    feeds_slice = RSS_FEEDS[offset_feeds : (offset_feeds + limit_feeds if limit_feeds else None)]
    for start in range(0, len(feeds_slice), 12):
        batch = feeds_slice[start : start + 12]
        pending_broadcasts: list[dict[str, Any]] = []
        async with httpx.AsyncClient(
            timeout=4.0,
            follow_redirects=True,
            limits=httpx.Limits(max_connections=8, max_keepalive_connections=2),
            headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 TapePulseWire/2.0"},
        ) as client:
            async def _fetch_one(url: str) -> Any:
                req_headers: dict[str, str] = {}
                cached = _FEED_HTTP_CACHE.get(url)
                if cached:
                    if cached[0]:
                        req_headers["If-None-Match"] = cached[0]
                    if cached[1]:
                        req_headers["If-Modified-Since"] = cached[1]
                return await client.get(url, headers=req_headers)

            responses = await asyncio.gather(
                *[_fetch_one(url) for _, _, _, url in batch],
                return_exceptions=True,
            )
            parsed_roots: list[ET.Element | None] = []
            for (_, _, _, url), resp in zip(batch, responses):
                if isinstance(resp, Exception) or resp.status_code == 304 or resp.status_code != 200:
                    parsed_roots.append(None)
                    continue
                etag = resp.headers.get("etag")
                last_mod = resp.headers.get("last-modified")
                if etag or last_mod:
                    _FEED_HTTP_CACHE[url] = (etag, last_mod)
                try:
                    parsed_roots.append(await asyncio.to_thread(_parse_xml_text, resp.text))
                except Exception:
                    parsed_roots.append(None)
            del responses

            conn = get_conn()
            try:
                recent_rows = conn.execute(
                    "SELECT id, title FROM alerts WHERE published_at >= ? ORDER BY published_at DESC LIMIT 800",
                    ((datetime.now(timezone.utc) - timedelta(hours=12)).isoformat(),),
                ).fetchall()
                recent_clusters = [(r["id"], title_tokens(r["title"])) for r in recent_rows]
                # Breaking is capped per hour so a busy news cycle cannot label
                # half the wire as breaking.
                breaking_count = conn.execute(
                    "SELECT COUNT(*) FROM alerts WHERE is_breaking = 1 AND published_at >= ?",
                    ((datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),),
                ).fetchone()[0]

                for (src_name, domain, default_cat, _url), root in zip(batch, parsed_roots):
                    if root is None:
                        continue
                    rss_items = root.findall(".//item")
                    items = (rss_items if rss_items else root.findall(".//{http://www.w3.org/2005/Atom}entry"))[:5]
                    for item in items:
                        title_el = _first_el(item, "title", "{http://www.w3.org/2005/Atom}title")
                        link_el = _first_el(item, "link", "{http://www.w3.org/2005/Atom}link")
                        pub_el = _first_el(
                            item,
                            "pubDate",
                            "{http://www.w3.org/2005/Atom}published",
                            "{http://www.w3.org/2005/Atom}updated",
                        )
                        desc_el = _first_el(
                            item,
                            "description",
                            "{http://www.w3.org/2005/Atom}summary",
                            "{http://www.w3.org/2005/Atom}content",
                        )
                        if title_el is None or not title_el.text:
                            continue
                        raw_title = " ".join(title_el.text.strip().split())
                        if " - " in raw_title and src_name in ("GNEWS", "REUTERS BIZ", "MARKETWATCH", "OIL & GAS"):
                            raw_title = raw_title.rsplit(" - ", 1)[0].strip()
                        link = f"https://{domain}"
                        if link_el is not None:
                            link = (link_el.attrib.get("href") or link_el.text or link).strip()
                        # Aggregator links (Flipboard, feed proxies) are not the
                        # original article: point at the publisher instead of
                        # labelling a Flipboard page as "AP News".
                        host = urlparse(link).netloc.lower()
                        if domain and any(agg in host for agg in _AGGREGATOR_HOSTS) and domain not in host:
                            link = f"https://{domain}"

                        aid = "L" + hashlib.sha1(raw_title.encode()).hexdigest()[:7]
                        if conn.execute("SELECT 1 FROM alerts WHERE id = ?", (aid,)).fetchone():
                            continue
                        cand_tokens = title_tokens(raw_title)
                        dup_id = next((cid for cid, ctoks in recent_clusters if is_similar_headline(cand_tokens, ctoks)), None)
                        if dup_id:
                            conn.execute(
                                "UPDATE alerts SET extra_sources_count = extra_sources_count + 1 WHERE id = ?",
                                (dup_id,),
                            )
                            continue
                        recent_clusters.append((aid, cand_tokens))
                        pub_dt = None
                        if pub_el is not None and pub_el.text:
                            pub_dt = _parse_feed_datetime(pub_el.text)
                        if pub_dt is None:
                            pub_dt = datetime.now(timezone.utc)
                        # Never trust a feed clock far in the future: future-dated items
                        # jump the queue and stay hidden behind the free-tier delay.
                        now_utc = datetime.now(timezone.utc)
                        if pub_dt > now_utc + timedelta(minutes=10):
                            pub_dt = now_utc

                        summary = raw_title
                        if desc_el is not None and desc_el.text:
                            no_tags = re.sub(r"<[^>]+>", " ", html.unescape(desc_el.text))
                            clean_desc = " ".join(no_tags.split()).strip()
                            if clean_desc and len(clean_desc) > 20:
                                summary = clean_desc[:240]

                        cat, tickers, asset, direction, imp = _classify_alert(
                            raw_title, default_cat, summary, src_name, pub_dt.isoformat()
                        )
                        country = detect_alert_country(raw_title, src_name, summary)
                        image_url = _extract_rss_image(item, desc_el)
                        # A crypto price chart on an equity story is worse than no image.
                        if image_url and _image_conflicts_with_story(image_url, tickers, cat):
                            image_url = ""
                        tier = source_tier(src_name)
                        feed_imp = max(5, min(98, imp + tier // 4 - 2))
                        routine = routine_kind(raw_title, summary)
                        is_breaking = 0
                        if not routine and breaking_count < MAX_BREAKING_PER_HOUR and breaking_reason(raw_title, summary, imp):
                            is_breaking = 1
                            breaking_count += 1
                        has_number = bool(re.search(r"\d", raw_title))
                        crypto_tickers = {"BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "AVAX", "LINK", "SUI"}
                        row_dict = {
                            "id": aid,
                            "title": raw_title,
                            "category": cat,
                            "source_name": src_name,
                            "source_domain": domain,
                            "source_url": link,
                            "extra_sources_count": 0,
                            "summary": summary,
                            "impact_asset": asset,
                            "impact_direction": direction,
                            "importance_overall": imp,
                            "importance_feed": feed_imp,
                            "engagement_score": max(5, min(99, 30 + len(tickers) * 8 + (10 if has_number else 0) + tier)),
                            "crypto_score": 90 if (cat == "Crypto" or any(t in crypto_tickers for t in tickers)) else 18,
                            "business_score": 86 if cat in ("Finance", "Stocks", "Energy") else (58 if cat == "Politics" else 44),
                            "moves_crypto": {"BTC": 45, "ETH": 35, "SOL": 30, "XRP": 22, "DOGE": 25}.get(
                                asset, 22 if cat == "Crypto" else (9 if "DXY" in tickers else 1)
                            ),
                            "tickers": tickers,
                            "topics": list(dict.fromkeys([cat, *(["Macro"] if "DXY" in tickers else [])])),
                            "country": country,
                            "image_url": image_url,
                            "published_at": pub_dt.isoformat(),
                            "is_breaking": is_breaking,
                        }
                        conn.execute(
                            """
                            INSERT OR IGNORE INTO alerts (
                                id, title, category, source_name, source_domain, source_url,
                                extra_sources_count, summary, impact_asset, impact_direction,
                                importance_overall, importance_feed, engagement_score,
                                crypto_score, business_score, moves_crypto, tickers_json,
                                topics_json, country, image_url, published_at, is_breaking
                            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                            """,
                            (
                                aid, row_dict["title"], cat, src_name, domain, link,
                                0, summary, asset, direction, imp, row_dict["importance_feed"],
                                row_dict["engagement_score"], row_dict["crypto_score"],
                                row_dict["business_score"], row_dict["moves_crypto"],
                                json.dumps(tickers), json.dumps(row_dict["topics"]),
                                row_dict["country"], image_url, row_dict["published_at"], row_dict["is_breaking"],
                            ),
                        )
                        inserted += 1
                        pending_broadcasts.append(row_dict)
                conn.commit()
            finally:
                conn.close()
        del parsed_roots
        for row_dict in pending_broadcasts:
            await broadcast({"type": "alert", "data": row_dict})
            asyncio.create_task(dispatch_alert_webhooks(row_dict))
    if inserted > 0:
        await enrich_missing_images(limit=10)
    return inserted


async def fetch_live_calendar() -> int:
    """Ingest live economic calendar from ForexFactory + US Treasury auctions, and sync high-signal prints into live_releases."""
    inserted = 0
    now_utc = datetime.now(timezone.utc)
    async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": "TapePulseWire/1.0"}) as client:
        ff_res, auc_res = await asyncio.gather(
            client.get("https://nfs.faireconomy.media/ff_calendar_thisweek.json"),
            client.get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query?sort=-record_date&page[size]=10"),
            return_exceptions=True,
        )

    conn = get_conn()
    try:
        if not isinstance(ff_res, Exception) and ff_res.status_code == 200:
            try:
                events = ff_res.json()
                if isinstance(events, list):
                    for ev in events:
                        title = str(ev.get("title", "")).strip()
                        date_raw = str(ev.get("date", "")).strip()
                        if not title or not date_raw:
                            continue
                        try:
                            dt = datetime.fromisoformat(date_raw).astimezone(timezone.utc)
                            ev_date = dt.date().isoformat()
                            ev_time = dt.strftime("%H:%M")
                        except Exception:
                            continue
                        country = str(ev.get("country", "GLOBAL")).upper()
                        impact = str(ev.get("impact", "Low"))
                        imp_score = {"High": 90, "Medium": 72, "Low": 52, "Holiday": 40}.get(impact, 55)
                        cat = "Central banks" if any(k in title.lower() for k in ["rate", "fed", "fomc", "ecb", "boe", "boj", "rba", "boc", "snb", "central bank", "powell", "lagarde"]) else "Economy"
                        fcst = str(ev.get("forecast", "") or "")
                        prev = str(ev.get("previous", "") or "")
                        actual = str(ev.get("actual", "") or "")
                        is_released = bool(actual) or dt <= now_utc
                        status = "released" if is_released else "upcoming"
                        eid = "ff_" + hashlib.sha1(f"{ev_date}:{ev_time}:{country}:{title}".encode()).hexdigest()[:8]
                        conn.execute(
                            """
                            INSERT OR REPLACE INTO economic_events (
                                id, title, category, country, event_date, event_time,
                                importance, forecast, previous, actual, is_live_release, status
                            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                            """,
                            (eid, title, cat, country, ev_date, ev_time, imp_score, fcst, prev, actual, 1 if imp_score >= 70 else 0, status),
                        )
                        inserted += 1

                        if imp_score >= 70:
                            delta_text = f"vs {fcst} est" if (actual and fcst) else ("Released" if is_released else "Scheduled")
                            conn.execute(
                                """
                                INSERT OR REPLACE INTO live_releases (
                                    id, indicator, country, category, release_at, actual,
                                    forecast, previous, delta_text, impact, status
                                ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                                """,
                                (
                                    f"rel_{eid}",
                                    title,
                                    country,
                                    cat,
                                    dt.isoformat(),
                                    actual or ("Print pending" if is_released else ""),
                                    fcst or "—",
                                    prev or "—",
                                    delta_text,
                                    "neutral",
                                    status,
                                ),
                            )
            except Exception as exc:
                logger.warning("ForexFactory calendar parse failed: %r", exc)
        elif isinstance(ff_res, Exception):
            logger.warning("ForexFactory calendar fetch failed: %r", ff_res)

        if not isinstance(auc_res, Exception) and auc_res.status_code == 200:
            try:
                rows = auc_res.json().get("data", [])
                for row in rows:
                    term = str(row.get("security_term") or "").strip()
                    stype = str(row.get("security_type") or "").strip()
                    rec_date = str(row.get("record_date") or row.get("issue_date") or "").strip()
                    cusip = str(row.get("cusip") or "").strip()
                    if not term or not rec_date or not cusip:
                        continue
                    title = f"US {term} {stype} Auction".strip()
                    high_y = _to_float(row.get("high_yield") or row.get("high_discount_rate"))
                    btc = _to_float(row.get("bid_to_cover_ratio"))
                    actual_str = f"{high_y:.3f}%" if high_y is not None else "Completed"
                    prev_str = f"{btc:.2f}x BTC" if btc is not None else "—"
                    eid = f"ust_{cusip}_{rec_date}"
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO economic_events (
                            id, title, category, country, event_date, event_time,
                            importance, forecast, previous, actual, is_live_release, status
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        (eid, title, "Bonds / Treasury", "US", rec_date, "18:00", 76, "—", prev_str, actual_str, 1, "released"),
                    )
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO live_releases (
                            id, indicator, country, category, release_at, actual,
                            forecast, previous, delta_text, impact, status
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        (
                            f"rel_{eid}",
                            title,
                            "US",
                            "Bonds / Treasury",
                            f"{rec_date}T18:00:00+00:00",
                            actual_str,
                            "—",
                            prev_str,
                            f"Bid/Cover {prev_str}" if btc else "Treasury Auction",
                            "neutral",
                            "released",
                        ),
                    )
                    inserted += 1
            except Exception as exc:
                logger.warning("Treasury auctions parse failed: %r", exc)
        elif isinstance(auc_res, Exception):
            logger.warning("Treasury auctions fetch failed: %r", auc_res)

        stale_cutoff = (now_utc.date() - timedelta(days=7)).isoformat()
        conn.execute(
            "DELETE FROM economic_events WHERE id LIKE 'ff_%' AND event_date < ?",
            (stale_cutoff,),
        )
        conn.commit()
    except Exception as exc:
        logger.warning("fetch_live_calendar DB error: %r", exc)
    finally:
        conn.close()
    return inserted


async def fetch_live_macro_bls() -> int:
    """Fetch official BLS v1 US macro series, ECB Eurozone data, and US Treasury monthly statement without API keys."""
    series_meta = {
        "LNS14000000": ("US Unemployment Rate (BLS)", "%", "Economy"),
        "CUSR0000SA0": ("US CPI-U All Items Index (BLS)", "", "Economy"),
        "CUSR0000SA0L1E": ("US Core CPI ex Food & Energy (BLS)", "", "Economy"),
        "CES0000000001": ("US Total Nonfarm Payrolls (K, BLS)", "K", "Economy"),
        "CES0500000003": ("US Avg Hourly Earnings ($/hr, BLS)", "", "Economy"),
        "LNS11300000": ("US Labor Force Participation (BLS)", "%", "Economy"),
        "WPUFD49207": ("US PPI Final Demand Index (BLS)", "", "Economy"),
        "LNS12300060": ("US Prime-Age Emp-Pop Ratio (BLS)", "%", "Economy"),
        "EIUIR": ("US Import Price Index (BLS)", "", "Economy"),
        "EIUIQ": ("US Export Price Index (BLS)", "", "Economy"),
    }
    updated = 0
    async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": "TapePulseWire/1.0"}) as client:
        bls_res, ecb_hicp_res, ecb_rate_res, mts_res = await asyncio.gather(
            client.post("https://api.bls.gov/publicAPI/v1/timeseries/data/", json={"seriesid": list(series_meta.keys())}),
            client.get("https://data-api.ecb.europa.eu/service/data/ICP/M.U2.N.000000.4.ANR?lastNObservations=2&format=jsondata"),
            client.get("https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.MRR_FR.LEV?lastNObservations=2&format=jsondata"),
            client.get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1?sort=-record_date&page[size]=2"),
            return_exceptions=True,
        )

    conn = get_conn()
    try:
        if not isinstance(bls_res, Exception) and bls_res.status_code == 200:
            try:
                payload = bls_res.json()
                if payload.get("status") == "REQUEST_SUCCEEDED":
                    for s in payload.get("Results", {}).get("series", []):
                        sid = s.get("seriesID")
                        rows = s.get("data", [])
                        if sid not in series_meta or len(rows) < 2:
                            continue
                        label, unit, cat = series_meta[sid]
                        cur, prev = rows[0], rows[1]
                        cur_v, prev_v = float(cur["value"]), float(prev["value"])
                        diff = cur_v - prev_v
                        delta = f"{diff:+.2f}{unit} vs prior" if abs(diff) > 1e-6 else "Unchanged"
                        period_label = f"{cur.get('periodName', '')} {cur.get('year', '')}".strip()
                        release_id = f"bls_{sid}"
                        existing = conn.execute(
                            "SELECT release_at FROM live_releases WHERE id = ?", (release_id,)
                        ).fetchone()
                        rel_iso = existing["release_at"] if existing else datetime.now(timezone.utc).isoformat()
                        conn.execute(
                            """
                            INSERT OR REPLACE INTO live_releases (
                                id, indicator, country, category, release_at, actual,
                                forecast, previous, delta_text, impact, status
                            ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                            """,
                            (
                                release_id,
                                f"{label} ({period_label})",
                                "US",
                                cat,
                                rel_iso,
                                f"{cur['value']}{unit}",
                                "—",
                                f"{prev['value']}{unit}",
                                delta,
                                "neutral",
                                "released",
                            ),
                        )
                        updated += 1
            except Exception as exc:
                logger.warning("BLS macro parse failed: %r", exc)
        elif isinstance(bls_res, Exception):
            logger.warning("BLS macro fetch failed: %r", bls_res)

        for eid, label, cat, resp in (
            ("ecb_hicp", "Eurozone HICP Inflation YoY (ECB)", "Economy", ecb_hicp_res),
            ("ecb_mrr", "ECB Main Refinancing Rate", "Central banks", ecb_rate_res),
        ):
            if isinstance(resp, Exception) or resp.status_code != 200:
                continue
            try:
                j = resp.json()
                series_map = j.get("dataSets", [{}])[0].get("series", {})
                first_series = next(iter(series_map.values()), {})
                obs = first_series.get("observations", {})
                ordered = sorted((int(k), float(v[0])) for k, v in obs.items() if v and v[0] is not None)
                if not ordered:
                    continue
                cur_val = ordered[-1][1]
                prev_val = ordered[-2][1] if len(ordered) >= 2 else cur_val
                diff = cur_val - prev_val
                delta = f"{diff:+.2f}% vs prior" if abs(diff) > 1e-6 else "Unchanged"
                existing = conn.execute("SELECT release_at FROM live_releases WHERE id = ?", (eid,)).fetchone()
                rel_iso = existing["release_at"] if existing else datetime.now(timezone.utc).isoformat()
                conn.execute(
                    """
                    INSERT OR REPLACE INTO live_releases (
                        id, indicator, country, category, release_at, actual,
                        forecast, previous, delta_text, impact, status
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                    """,
                    (eid, label, "EU", cat, rel_iso, f"{cur_val:.2f}%", "—", f"{prev_val:.2f}%", delta, "neutral", "released"),
                )
                updated += 1
            except Exception as exc:
                logger.warning("ECB %s parse failed: %r", eid, exc)

        if not isinstance(mts_res, Exception) and mts_res.status_code == 200:
            try:
                mts_rows = mts_res.json().get("data", [])
                for row in mts_rows:
                    amt_raw = _to_float(row.get("current_month_gross_rcpt_amt") or row.get("current_month_deficit_surplus_amt"))
                    rec_date = row.get("record_date")
                    if amt_raw is None or not rec_date:
                        continue
                    amt_b = amt_raw / 1e9
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO live_releases (
                            id, indicator, country, category, release_at, actual,
                            forecast, previous, delta_text, impact, status
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        (
                            "ust_mts_latest",
                            f"US Monthly Treasury Statement ({rec_date})",
                            "US",
                            "Economy",
                            f"{rec_date}T19:00:00+00:00",
                            f"${amt_b:,.1f}B",
                            "—",
                            "—",
                            "Official US Treasury",
                            "neutral",
                            "released",
                        ),
                    )
                    updated += 1
                    break
            except Exception as exc:
                logger.warning("US Treasury MTS parse failed: %r", exc)

        conn.commit()
    except Exception as exc:
        logger.warning("fetch_live_macro_bls DB error: %r", exc)
    finally:
        conn.close()
    return updated


async def fetch_live_market_pulse() -> None:
    """Fetch live crypto, Yahoo equities/commodities/rates, Fear & Greed Index, Mempool blocks/difficulty, and US Treasury Debt."""
    async with httpx.AsyncClient(
        timeout=6.0,
        headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 TapePulse/2.0"},
    ) as client:
        symbols_param = '["BTCUSDT","ETHUSDT","SOLUSDT","XRPUSDT","DOGEUSDT","SUIUSDT","AVAXUSDT","LINKUSDT"]'
        results = await asyncio.gather(
            client.get("https://api.binance.com/api/v3/ticker/24hr", params={"symbols": symbols_param}),
            client.get("https://api.alternative.me/fng/?limit=2"),
            client.get("https://mempool.space/api/v1/prices"),
            client.get("https://mempool.space/api/v1/blocks"),
            client.get("https://mempool.space/api/v1/difficulty-adjustment"),
            client.get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny", params={"sort": "-record_date", "page[size]": 14}),
            client.get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1", params={"sort": "-record_date", "page[size]": 10}),
            fetch_yahoo_macro_tickers(client),
            return_exceptions=True,
        )
        bin_r, fng_r, mp_px_r, mp_blk_r, mp_diff_r, tr_debt_r, tr_mts_r, macro_tickers = results
        now_iso = datetime.now(timezone.utc).isoformat()
        conn = get_conn()
        try:
            t_list: list[dict[str, Any]] = []
            if isinstance(bin_r, httpx.Response) and bin_r.status_code == 200:
                t_list.extend(
                    {
                        "symbol": t["symbol"].replace("USDT", ""),
                        "price": float(t["lastPrice"]),
                        "change_pct": round(float(t["priceChangePercent"]), 2),
                        "quote_vol": float(t["quoteVolume"]),
                    }
                    for t in bin_r.json()
                )
            if isinstance(macro_tickers, list) and macro_tickers:
                t_list.extend(macro_tickers)
            if t_list:
                conn.execute(
                    "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('market_tickers', ?, ?)",
                    (json.dumps(t_list), now_iso),
                )
            if isinstance(fng_r, httpx.Response) and fng_r.status_code == 200:
                f_data = fng_r.json().get("data", [])
                if f_data:
                    conn.execute(
                        "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('fear_greed', ?, ?)",
                        (json.dumps({"value": int(f_data[0]["value"]), "label": f_data[0]["value_classification"]}), now_iso),
                    )
            if isinstance(mp_px_r, httpx.Response) and mp_px_r.status_code == 200:
                pdata = mp_px_r.json()
                if "USD" in pdata:
                    conn.execute(
                        "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('btc_price_usd', ?, ?)",
                        (json.dumps({"usd": float(pdata["USD"])}), now_iso),
                    )
            if isinstance(mp_blk_r, httpx.Response) and mp_blk_r.status_code == 200:
                blocks = mp_blk_r.json()
                if isinstance(blocks, list):
                    prev_ts = None
                    for blk in blocks[:12]:
                        ts = int(blk.get("timestamp", 0))
                        btime = max(60, abs(prev_ts - ts)) if prev_ts else 600
                        prev_ts = ts
                        conn.execute(
                            "INSERT OR REPLACE INTO btc_blocks (height, hash, tx_count, size_bytes, reward_btc, block_time_s, mined_at) VALUES (?,?,?,?,?,?,?)",
                            (
                                int(blk["height"]),
                                str(blk["id"]),
                                int(blk.get("tx_count", 2500)),
                                int(blk.get("size", 1500000)),
                                3.125,
                                btime,
                                datetime.fromtimestamp(ts, tz=timezone.utc).isoformat() if ts else now_iso,
                            ),
                        )
            if isinstance(mp_diff_r, httpx.Response) and mp_diff_r.status_code == 200:
                conn.execute(
                    "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('btc_diff', ?, ?)",
                    (json.dumps(mp_diff_r.json()), now_iso),
                )
            if isinstance(tr_debt_r, httpx.Response) and tr_debt_r.status_code == 200:
                records = tr_debt_r.json().get("data", [])
                if records:
                    latest = records[0]
                    debt_val = float(latest["tot_pub_debt_out_amt"])
                    conn.execute(
                        "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('us_debt_live', ?, ?)",
                        (json.dumps({"debt_usd": debt_val, "record_date": latest["record_date"]}), now_iso),
                    )
                    # Populate real recent daily Treasury debt reports
                    for idx, rec in enumerate(records[:12]):
                        cur_t = round(float(rec["tot_pub_debt_out_amt"]) / 1e12, 3)
                        next_rec = records[idx + 1] if idx + 1 < len(records) else None
                        chg_b = round((float(rec["tot_pub_debt_out_amt"]) - float(next_rec["tot_pub_debt_out_amt"])) / 1e9, 2) if next_rec else 0.0
                        conn.execute(
                            "INSERT OR REPLACE INTO treasury_reports (report_date, reported_debt_t, estimate_debt_t, daily_change_b, status) VALUES (?,?,?,?,?)",
                            (rec["record_date"], cur_t, cur_t, chg_b, "Published"),
                        )
            if isinstance(tr_mts_r, httpx.Response) and tr_mts_r.status_code == 200:
                mts_rows = tr_mts_r.json().get("data", [])
                conn.execute(
                    "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('us_mts_latest', ?, ?)",
                    (json.dumps(mts_rows[:6]), now_iso),
                )
            conn.commit()
        finally:
            conn.close()


async def fetch_live_world_signals() -> dict[str, Any]:
    """Ingest and cache Polymarket, USGS earthquakes, CoinGecko stablecoins, and infra status signals."""
    payload = await fetch_world_signals_payload()
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('world_signals', ?, ?)",
            (json.dumps(payload), now_iso),
        )
        conn.commit()
    finally:
        conn.close()
    return payload


async def listen_okx_liquidations(
    stop_event: asyncio.Event,
    broadcast: Callable[[dict[str, Any]], Awaitable[None]],
) -> None:
    """Subscribe to OKX public anonymous SWAP liquidation-orders WebSocket."""
    while not stop_event.is_set():
        try:
            async with websockets.connect("wss://ws.okx.com/ws/v5/public", open_timeout=8) as ws:
                await ws.send(json.dumps({"op": "subscribe", "args": [{"channel": "liquidation-orders", "instType": "SWAP"}]}))
                while not stop_event.is_set():
                    raw = await asyncio.wait_for(ws.recv(), timeout=25.0)
                    msg = json.loads(raw)
                    for item in msg.get("data", []):
                        inst = str(item.get("instId", "BTC-USDT-SWAP")).split("-")[0]
                        for det in item.get("details", []):
                            px = float(det.get("bkPx", 0) or 0)
                            sz = float(det.get("sz", 0) or 0)
                            if px <= 0 or sz <= 0:
                                continue
                            usd = round(px * sz, 2)
                            side = "Long" if str(det.get("posSide", "long")).lower() == "long" else "Short"
                            ts_ms = int(det.get("ts", 0) or 0)
                            occ = datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc).isoformat() if ts_ms else datetime.now(timezone.utc).isoformat()
                            lid = "okx_" + hashlib.sha1(f"{inst}:{px}:{sz}:{ts_ms}".encode()).hexdigest()[:10]
                            row = {"id": lid, "symbol": inst, "exchange": "OKX", "side": side, "quantity": round(sz, 4), "price": px, "usd_value": usd, "occurred_at": occ}
                            conn = get_conn()
                            try:
                                conn.execute("INSERT OR IGNORE INTO liquidations (id, symbol, exchange, side, quantity, price, usd_value, occurred_at) VALUES (?,?,?,?,?,?,?,?)", (lid, inst, "OKX", side, row["quantity"], px, usd, occ))
                                conn.commit()
                            finally:
                                conn.close()
                            await broadcast({"type": "liquidation", "data": row})
                            if usd >= 250_000:
                                asyncio.create_task(dispatch_signal_webhooks("liquidation_spike", row, min_score=80))
        except Exception:
            if not stop_event.is_set():
                await asyncio.sleep(5)


async def listen_bybit_liquidations(
    stop_event: asyncio.Event,
    broadcast: Callable[[dict[str, Any]], Awaitable[None]],
) -> None:
    """Subscribe to Bybit V5 public linear allLiquidation WebSocket."""
    topics = [f"allLiquidation.{s}USDT" for s in ["BTC", "ETH", "SOL", "XRP", "DOGE", "SUI", "AVAX", "LINK"]]
    while not stop_event.is_set():
        try:
            async with websockets.connect("wss://stream.bybit.com/v5/public/linear", open_timeout=8) as ws:
                await ws.send(json.dumps({"op": "subscribe", "args": topics}))
                while not stop_event.is_set():
                    raw = await asyncio.wait_for(ws.recv(), timeout=25.0)
                    msg = json.loads(raw)
                    data_items = msg.get("data")
                    if not data_items:
                        continue
                    items = data_items if isinstance(data_items, list) else [data_items]
                    for det in items:
                        sym = str(det.get("s", "BTCUSDT")).replace("USDT", "")
                        px = float(det.get("p", 0) or 0)
                        qty = float(det.get("v", 0) or 0)
                        if px <= 0 or qty <= 0:
                            continue
                        usd = round(px * qty, 2)
                        side = "Long" if str(det.get("S", "Sell")).lower() == "buy" else "Short"
                        ts_ms = int(det.get("T", 0) or 0)
                        occ = datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc).isoformat() if ts_ms else datetime.now(timezone.utc).isoformat()
                        lid = "byb_" + hashlib.sha1(f"{sym}:{px}:{qty}:{ts_ms}".encode()).hexdigest()[:10]
                        row = {"id": lid, "symbol": sym, "exchange": "Bybit", "side": side, "quantity": round(qty, 4), "price": px, "usd_value": usd, "occurred_at": occ}
                        conn = get_conn()
                        try:
                            conn.execute("INSERT OR IGNORE INTO liquidations (id, symbol, exchange, side, quantity, price, usd_value, occurred_at) VALUES (?,?,?,?,?,?,?,?)", (lid, sym, "Bybit", side, row["quantity"], px, usd, occ))
                            conn.commit()
                        finally:
                            conn.close()
                        await broadcast({"type": "liquidation", "data": row})
                        if usd >= 250_000:
                            asyncio.create_task(dispatch_signal_webhooks("liquidation_spike", row, min_score=80))
        except Exception:
            if not stop_event.is_set():
                await asyncio.sleep(5)
