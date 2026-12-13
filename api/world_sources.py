import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any
import httpx
from api.osint_risk import compute_osint_stress_index

# Top 15 GDP countries tracked in debt dashboard (ISO3 → display)
DEBT_TRACKER_COUNTRIES: list[tuple[str, str, str]] = [
    ("USA", "United States", "🇺🇸"),
    ("CHN", "China",         "🇨🇳"),
    ("DEU", "Germany",       "🇩🇪"),
    ("JPN", "Japan",         "🇯🇵"),
    ("IND", "India",         "🇮🇳"),
    ("GBR", "United Kingdom","🇬🇧"),
    ("FRA", "France",        "🇫🇷"),
    ("ITA", "Italy",         "🇮🇹"),
    ("CAN", "Canada",        "🇨🇦"),
    ("KOR", "South Korea",   "🇰🇷"),
    ("AUS", "Australia",     "🇦🇺"),
    ("BRA", "Brazil",        "🇧🇷"),
    ("ESP", "Spain",         "🇪🇸"),
    ("MEX", "Mexico",        "🇲🇽"),
    ("SAU", "Saudi Arabia",  "🇸🇦"),
]

WORLDMONITOR_RSS_FEEDS: list[tuple[str, str, str, str]] = [
    ("SEC", "sec.gov", "Finance", "https://www.sec.gov/news/pressreleases.rss"),
    ("FT", "ft.com", "Finance", "https://www.ft.com/rss/home"),
    ("SEEKING ALPHA", "seekingalpha.com", "Stocks", "https://seekingalpha.com/market_currents.xml"),
    ("CNBC TOP", "cnbc.com", "Finance", "https://www.cnbc.com/id/100003114/device/rss/rss.html"),
    ("REUTERS BIZ", "reuters.com", "Finance", "https://news.google.com/rss/search?q=site:reuters.com+business+markets&hl=en-US&gl=US&ceid=US:en"),
    ("MARKETWATCH", "marketwatch.com", "Stocks", "https://news.google.com/rss/search?q=site:marketwatch.com+markets+when:1d&hl=en-US&gl=US&ceid=US:en"),
    ("BBC WORLD", "bbc.com", "Politics", "https://feeds.bbci.co.uk/news/world/rss.xml"),
    ("BBC ME", "bbc.com", "Politics", "https://feeds.bbci.co.uk/news/world/middle_east/rss.xml"),
    ("BBC ASIA", "bbc.com", "Politics", "https://feeds.bbci.co.uk/news/world/asia/rss.xml"),
    ("NPR", "npr.org", "Politics", "https://feeds.npr.org/1001/rss.xml"),
    ("ALJAZEERA", "aljazeera.com", "Politics", "https://www.aljazeera.com/xml/rss/all.xml"),
    ("FRANCE24", "france24.com", "Politics", "https://www.france24.com/en/rss"),
    ("DW", "dw.com", "Politics", "https://rss.dw.com/xml/rss-en-all"),
    ("UN NEWS", "news.un.org", "Politics", "https://news.un.org/feed/subscribe/en/news/all/rss.xml"),
    ("AXIOS", "axios.com", "Politics", "https://api.axios.com/feed/"),
    ("FOREIGN POLICY", "foreignpolicy.com", "Politics", "https://foreignpolicy.com/feed/"),
    ("IAEA", "iaea.org", "Politics", "https://www.iaea.org/feeds/topnews"),
    ("ARS TECHNICA", "arstechnica.com", "Tech", "https://feeds.arstechnica.com/arstechnica/technology-lab"),
    ("THE VERGE", "theverge.com", "Tech", "https://www.theverge.com/rss/index.xml"),
    ("MIT TECH", "technologyreview.com", "Tech", "https://www.technologyreview.com/feed/"),
    ("KREBS", "krebsonsecurity.com", "Tech", "https://krebsonsecurity.com/feed/"),
    ("CISA", "cisa.gov", "Tech", "https://www.cisa.gov/cybersecurity-advisories/all.xml"),
    ("DEFENSE NEWS", "defensenews.com", "Politics", "https://www.defensenews.com/arc/outboundfeeds/rss/?outputType=xml"),
    ("GCAPTAIN", "gcaptain.com", "Finance", "https://gcaptain.com/feed/"),
    ("OIL & GAS", "news.google.com", "Finance", "https://news.google.com/rss/search?q=(oil+price+OR+OPEC+OR+%22natural+gas%22+OR+LNG)+when:2d&hl=en-US&gl=US&ceid=US:en"),
    # --- Newly verified zero-key sources (regional & global multi-category) ---
    ("BANGKOK POST", "bangkokpost.com", "Politics", "https://www.bangkokpost.com/rss/data/topstories.xml"),
    ("DAWN PAKISTAN", "dawn.com", "Politics", "https://www.dawn.com/feeds/home"),
    ("ALLAFRICA", "allafrica.com", "Politics", "https://allafrica.com/tools/headlines/rdf/africa/headlines.rdf"),
    ("THE HINDU BIZ", "thehindu.com", "Finance", "https://www.thehindu.com/business/feeder/default.rss"),
    ("DAILY NATION", "nation.africa", "Politics", "https://www.nation.africa/kenya/rss.xml"),
    ("BLOOMBERG", "bloomberg.com", "Finance", "https://news.google.com/rss/search?q=site:bloomberg.com+markets+when:1d&hl=en-US&gl=US&ceid=US:en"),
    ("WSJ", "wsj.com", "Finance", "https://news.google.com/rss/search?q=site:wsj.com+markets+economy+when:1d&hl=en-US&gl=US&ceid=US:en"),
    ("ECB PRESS", "ecb.europa.eu", "Finance", "https://www.ecb.europa.eu/rss/press.html"),
    ("BOE NEWS", "bankofengland.co.uk", "Finance", "https://www.bankofengland.co.uk/rss/news"),
    ("SCMP BIZ", "scmp.com", "Stocks", "https://www.scmp.com/rss/5/feed"),
    ("JAPAN TIMES", "japantimes.co.jp", "Politics", "https://www.japantimes.co.jp/feed/"),
    ("THE BLOCK", "theblock.co", "Crypto", "https://www.theblock.co/rss.xml"),
    ("DECRYPT", "decrypt.co", "Crypto", "https://decrypt.co/feed"),
    ("BLOCKWORKS", "blockworks.co", "Crypto", "https://blockworks.co/feed"),
    ("WIRED", "wired.com", "Tech", "https://www.wired.com/feed/rss"),
    ("IEEE SPECTRUM", "spectrum.ieee.org", "Tech", "https://spectrum.ieee.org/feeds/feed.rss"),
    ("SEMAFOR", "semafor.com", "Politics", "https://www.semafor.com/rss.xml"),
    ("POLITICO", "politico.com", "Politics", "https://rss.politico.com/politics-news.xml"),
    ("SKY WORLD", "news.sky.com", "Politics", "https://feeds.skynews.com/feeds/rss/world.xml"),
    # --- Flipboard curated publisher RSS & direct feeds ---
    ("REUTERS", "flipboard.com", "Finance", "https://flipboard.com/@Reuters.rss"),
    ("ECONOMIST", "flipboard.com", "Finance", "https://flipboard.com/@TheEconomist.rss"),
    ("BLOOMBERG UK", "flipboard.com", "Finance", "https://flipboard.com/@BloombergUK.rss"),
    ("AP NEWS", "flipboard.com", "Politics", "https://flipboard.com/@AssociatedPress.rss"),
    ("BIZ INSIDER", "flipboard.com", "Stocks", "https://flipboard.com/@BusinessInsider.rss"),
    ("CITY AM", "flipboard.com", "Finance", "https://flipboard.com/@CityAM.rss"),
    ("THESTREET", "flipboard.com", "Stocks", "https://flipboard.com/@TheStreet.rss"),
    ("NEW SCIENTIST", "flipboard.com", "Tech", "https://flipboard.com/@NewScientist.rss"),
    ("ENGADGET", "engadget.com", "Tech", "https://www.engadget.com/rss.xml"),
    ("9TO5MAC", "9to5mac.com", "Tech", "https://9to5mac.com/feed/"),
    ("SCIENCEALERT", "sciencealert.com", "Tech", "https://www.sciencealert.com/feed"),
    ("BENZINGA", "benzinga.com", "Stocks", "https://www.benzinga.com/feed"),
    ("STRAITS TIMES", "straitstimes.com", "Finance", "https://www.straitstimes.com/news/business/rss.xml"),
    ("THE HILL", "thehill.com", "Politics", "https://thehill.com/feed/"),
    # --- Curated high-signal RSS feeds (Folio catalog verified) ---
    ("BLOOMBERG MKTS", "bloomberg.com", "Finance", "https://feeds.bloomberg.com/markets/news.rss"),
    ("FORBES", "forbes.com", "Stocks", "https://www.forbes.com/innovation/feed2"),
    ("THE DECODER", "the-decoder.com", "Tech", "https://the-decoder.com/feed/"),
    ("ANTHROPIC NEWS", "anthropic.com", "Tech", "https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml"),
    ("MIT AI", "technologyreview.com", "Tech", "https://www.technologyreview.com/topic/artificial-intelligence/feed"),
    ("TC AI", "techcrunch.com", "Tech", "https://techcrunch.com/category/artificial-intelligence/feed/"),
    ("ARS AI", "arstechnica.com", "Tech", "https://arstechnica.com/ai/feed/"),
    ("ABC AU", "abc.net.au", "Politics", "https://www.abc.net.au/news/feed/51120/rss.xml"),
    ("BANKLESS", "bankless.com", "Crypto", "https://www.bankless.com/rss/feed"),
    ("BTC MAG", "bitcoinmagazine.com", "Crypto", "https://bitcoinmagazine.com/.rss/full/"),
    ("INSIDE CLIMATE", "insideclimatenews.org", "Energy", "https://insideclimatenews.org/feed/"),
    ("GRIST", "grist.org", "Energy", "https://grist.org/feed/"),
    ("BLEEPINGCOMP", "bleepingcomputer.com", "Tech", "https://bleepingcomputer.com/feed"),
    ("404 MEDIA", "404media.co", "Tech", "https://www.404media.co/rss/"),
    ("KIWI NEWS", "news.kiwistand.com", "Crypto", "https://news.kiwistand.com/new.xml"),
    ("LOBSTERS", "lobste.rs", "Tech", "https://lobste.rs/rss"),
    ("LEMMY WORLD", "lemmy.world", "Politics", "https://lemmy.world/feeds/c/worldnews.xml?sort=Hot"),
    # Verified Dec 2026: Fox's official RSS is live; Telegraph blocks direct RSS
    # (402), so its Google News site feed is used like the other wire-backed sources.
    ("FOX NEWS", "foxnews.com", "Politics", "https://moxie.foxnews.com/google-publisher/latest.xml"),
    ("TELEGRAPH", "telegraph.co.uk", "Politics", "https://news.google.com/rss/search?q=site:telegraph.co.uk+when:1d&hl=en-US&gl=US&ceid=US:en"),
]

YAHOO_MACROS = [
    ("^GSPC", "S&P500"),
    ("^IXIC", "NASDAQ"),
    ("GC=F", "GOLD"),
    ("CL=F", "WTI OIL"),
    ("^TNX", "US10Y"),
    ("^VIX", "VIX"),
    ("DX-Y.NYB", "DXY"),
    ("EURUSD=X", "EUR/USD"),
]

async def fetch_yahoo_macro_tickers(client: httpx.AsyncClient) -> list[dict[str, Any]]:
    async def _one(sym: str, label: str) -> dict[str, Any] | None:
        encoded_sym = sym.replace("^", "%5E")
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{encoded_sym}?range=2d&interval=1d"
        try:
            resp = await client.get(url)
            if resp.status_code != 200:
                return None
            res_list = resp.json().get("chart", {}).get("result")
            if not res_list:
                return None
            meta = res_list[0].get("meta", {})
            price = meta.get("regularMarketPrice")
            prev = meta.get("chartPreviousClose")
            if price is None:
                return None
            change_pct = round(((price - prev) / prev) * 100, 2) if prev and prev > 0 else 0.0
            return {
                "symbol": label,
                "price": round(float(price), 2),
                "change_pct": change_pct,
                "quote_vol": 0.0,
            }
        except Exception:
            return None

    fetched = await asyncio.gather(*[_one(sym, label) for sym, label in YAHOO_MACROS], return_exceptions=True)
    return [item for item in fetched if isinstance(item, dict)]

# Event tags that never carry market signal (keeps the dock and conviction input clean).
_POLY_EXCLUDED_TAGS = {"sports", "games", "esports"}

# Keywords that make a Polymarket title relevant to geopolitical stress.
_GEO_MARKET_KEYWORDS = {
    "war", "military", "strike", "conflict", "ceasefire", "nuclear", "sanction",
    "ukraine", "russia", "israel", "gaza", "iran", "china", "taiwan", "nato",
    "election", "recession",
}


def _is_geopolitical(title: str) -> bool:
    tokens = set(re.findall(r"[a-z0-9]{3,}", title.lower()))
    return bool(tokens & _GEO_MARKET_KEYWORDS)


def _json_list(value: Any) -> list[Any]:
    """Gamma returns list fields either as JSON strings or as real lists."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except Exception:
            return []
    return value if isinstance(value, list) else []


def yes_probability(market: dict[str, Any]) -> float | None:
    """Return the Yes outcome probability (0-100), or None when unavailable.

    ``outcomePrices[0]`` is wrong for markets whose first outcome is a team or
    candidate name, so the outcome labeled "Yes" is matched explicitly.
    """
    outcomes = [str(o).strip().lower() for o in _json_list(market.get("outcomes"))]
    prices = _json_list(market.get("outcomePrices"))
    if "yes" not in outcomes:
        return None
    index = outcomes.index("yes")
    if index >= len(prices):
        return None
    try:
        return max(0.0, min(100.0, float(prices[index]) * 100.0))
    except (TypeError, ValueError):
        return None


def parse_polymarket_events(events: list[dict[str, Any]], max_items: int = 8) -> list[dict[str, Any]]:
    """Normalize Gamma events into market-relevant rows with a real Yes price.

    Drops sports/esports events and markets whose outcomes have no literal
    "Yes" (team names, candidates, ...). The previous code used
    ``outcomePrices[0]``, which mislabeled those markets as a Yes probability.
    """
    out: list[dict[str, Any]] = []
    for ev in events:
        if len(out) >= max_items:
            break
        tags = {
            str(t.get("label") or t.get("slug") or "").strip().lower()
            for t in (ev.get("tags") or [])
        }
        if tags & _POLY_EXCLUDED_TAGS:
            continue
        markets = ev.get("markets") or []
        if not markets:
            continue
        m0 = markets[0]
        yes_pct = yes_probability(m0)
        if yes_pct is None:
            continue
        slug = str(ev.get("slug") or "")
        out.append(
            {
                "id": ev.get("id"),
                "title": m0.get("question") or ev.get("title"),
                "yes_pct": round(yes_pct, 2),
                "volume_24h": float(ev.get("volume24hr", 0.0) or 0.0),
                "url": f"https://polymarket.com/event/{slug}" if slug else "https://polymarket.com",
            }
        )
    return out


async def _fetch_polymarket_markets(client: httpx.AsyncClient) -> list[dict[str, Any]]:
    """Fetch top non-sports Polymarket events across economy, finance, politics, and crypto."""
    tags = ("economy", "finance", "politics", "crypto")
    urls = [
        f"https://gamma-api.polymarket.com/events?closed=false&active=true&archived=false&order=volume24hr&ascending=false&limit=20&tag_slug={tag}"
        for tag in tags
    ]
    responses = await asyncio.gather(*(client.get(u) for u in urls), return_exceptions=True)
    seen_ids: set[str] = set()
    merged: list[dict[str, Any]] = []
    for resp in responses:
        if isinstance(resp, Exception) or resp.status_code != 200:
            continue
        try:
            parsed = parse_polymarket_events(resp.json(), max_items=10)
        except Exception:
            continue
        for item in parsed:
            mid = str(item.get("id") or item.get("title") or "")
            if not mid or mid in seen_ids:
                continue
            seen_ids.add(mid)
            merged.append(item)
    merged.sort(key=lambda m: float(m.get("volume_24h") or 0.0), reverse=True)
    return merged[:20]


async def fetch_world_signals_payload() -> dict[str, Any]:
    client_headers = {"User-Agent": "Mozilla/5.0 TapePulse/2.0"}
    async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=client_headers) as client:
        poly_task = _fetch_polymarket_markets(client)
        usgs_task = client.get("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson")
        cg_task = client.get("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=tether,usd-coin,dai")
        cf_task = client.get("https://www.cloudflarestatus.com/api/v2/status.json")
        gh_task = client.get("https://www.githubstatus.com/api/v2/status.json")
        openai_task = client.get("https://status.openai.com/api/v2/status.json")
        claude_task = client.get("https://status.claude.com/api/v2/status.json")
        yahoo_task = fetch_yahoo_macro_tickers(client)

        res = await asyncio.gather(
            poly_task, usgs_task, cg_task, cf_task, gh_task, openai_task, claude_task, yahoo_task,
            return_exceptions=True
        )

    polymarket_markets = res[0] if isinstance(res[0], list) else []

    earthquakes = []
    if not isinstance(res[1], Exception) and res[1].status_code == 200:
        try:
            eq_data = res[1].json()
            features = eq_data.get("features", [])[:6]
            for feat in features:
                props = feat.get("properties", {})
                eq_id = feat.get("id")
                mag = props.get("mag")
                place = props.get("place")
                time_ms = props.get("time")
                time_iso = datetime.fromtimestamp(time_ms / 1000.0, timezone.utc).isoformat() if time_ms else ""
                url = props.get("url")
                earthquakes.append({
                    "id": eq_id,
                    "mag": mag,
                    "place": place,
                    "time_iso": time_iso,
                    "url": url
                })
        except Exception:
            pass

    stablecoins = []
    if not isinstance(res[2], Exception) and res[2].status_code == 200:
        try:
            cg_data = res[2].json()
            for coin in cg_data:
                mcap = coin.get("market_cap", 0.0) or 0.0
                mcap_b = round(mcap / 1e9, 2)
                stablecoins.append({
                    "symbol": coin.get("symbol", "").upper(),
                    "name": coin.get("name") or coin.get("symbol", "").upper(),
                    "price": float(coin.get("current_price") or 1.0),
                    "change_24h": round(float(coin.get("price_change_percentage_24h") or 0.0), 3),
                    "mcap_b": mcap_b,
                })
        except Exception:
            pass

    infra_sources = [
        ("Cloudflare", res[3]),
        ("GitHub", res[4]),
        ("OpenAI", res[5]),
        ("Claude", res[6]),
    ]
    infra_status = []
    for name, irep in infra_sources:
        indicator = "unknown"
        description = "Unknown"
        if not isinstance(irep, Exception) and irep.status_code == 200:
            try:
                idata = irep.json()
                status_obj = idata.get("status", {})
                indicator = status_obj.get("indicator", "none")
                description = status_obj.get("description", "All Systems Operational")
            except Exception:
                pass
        infra_status.append({
            "name": name,
            "indicator": indicator,
            "description": description
        })

    yahoo_tickers = res[7] if not isinstance(res[7], Exception) else []
    # Only geopolitical-ish markets feed the OSINT tension factor; general
    # crypto/econ events made it meaningless.
    geo_markets = [m for m in polymarket_markets if _is_geopolitical(str(m.get("title", "")))]
    osint_risk = compute_osint_stress_index(yahoo_tickers, geo_markets)

    return {
        "polymarket": polymarket_markets,
        "earthquakes": earthquakes,
        "stablecoins": stablecoins,
        "infra_status": infra_status,
        "macro_tickers": yahoo_tickers,
        "osint_risk": osint_risk,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }


# ---------------------------------------------------------------------------
# Debt Tracker — IMF WEO (via DBnomics) + World Bank GDP (zero key required)
# Indicators:
#   IMF/WEO:2024-10/<ISO3>.GGXWDG_NGDP.pcent_gdp (General Gov Gross Debt % GDP)
#   World Bank: GC.DOD.TOTL.GD.ZS (fallback), NY.GDP.MKTP.CD (GDP USD)
# ---------------------------------------------------------------------------

_WB_BASE = "https://api.worldbank.org/v2"
_DBNOMICS_API = "https://api.db.nomics.world/v22"
_DBNOMICS_BASE = f"{_DBNOMICS_API}/series"
_DEBT_ISO2 = "US;JP;DE;GB;FR;IN;CN;CA;AU;KR;BR;IT;MX;ES;SA"

_ISO3_LIST = [c[0] for c in DEBT_TRACKER_COUNTRIES]
_ISO3_SET = set(_ISO3_LIST)

_WEO_VINTAGE: str | None = None


async def _latest_weo_vintage(client: httpx.AsyncClient) -> str:
    """Resolve the newest IMF WEO vintage on DBnomics, cached per process.

    Probes candidate datasets (October/April of recent years) because the
    dataset listing endpoint is paginated and rate-limited.
    """
    global _WEO_VINTAGE
    if _WEO_VINTAGE:
        return _WEO_VINTAGE
    fallback = "WEO:2024-10"
    year = datetime.now(timezone.utc).year
    candidates = [f"WEO:{y}-{m}" for y in range(year, year - 3, -1) for m in ("10", "04")]
    try:
        # Probe in parallel: this runs once per process and shouldn't stall tests.
        responses = await asyncio.gather(
            *[
                client.get(f"{_DBNOMICS_BASE}/IMF/{code}/USA.GGXWDG_NGDP.pcent_gdp", params={"observations": 0})
                for code in candidates
            ],
            return_exceptions=True,
        )
        for code, resp in zip(candidates, responses):
            if not isinstance(resp, Exception) and resp.status_code == 200:
                _WEO_VINTAGE = code
                return code
    except Exception:
        pass
    return fallback


def _latest_two_obs(periods: list[Any], values: list[Any], max_year: str) -> tuple[str, float, float | None]:
    """Latest numeric observation up to max_year plus the previous year's value."""
    obs = {
        str(p): float(v)
        for p, v in zip(periods, values)
        if isinstance(v, (int, float)) and str(p).isdigit() and str(p) <= max_year
    }
    if not obs:
        return "", 0.0, None
    latest_year = max(obs, key=int)
    return latest_year, obs[latest_year], obs.get(str(int(latest_year) - 1))


async def fetch_debt_tracker() -> list[dict[str, Any]]:
    """Fetch government debt-to-GDP (IMF WEO + WB fallback) and GDP (WB) for top 15 economies."""
    client_headers = {"User-Agent": "TapePulse/2.0"}
    wb_debt_url = (
        f"{_WB_BASE}/country/{_DEBT_ISO2}/indicator/GC.DOD.TOTL.GD.ZS"
        "?format=json&mrv=2&per_page=100"
    )
    gdp_url = (
        f"{_WB_BASE}/country/{_DEBT_ISO2}/indicator/NY.GDP.MKTP.CD"
        "?format=json&mrv=1&per_page=100"
    )

    async with httpx.AsyncClient(timeout=12.0, follow_redirects=True, headers=client_headers) as client:
        vintage = await _latest_weo_vintage(client)
        series_ids = ",".join(f"IMF/{vintage}/{iso3}.GGXWDG_NGDP.pcent_gdp" for iso3 in _ISO3_LIST)
        imf_url = f"{_DBNOMICS_BASE}?series_ids={series_ids}&observations=1"
        try:
            imf_resp, debt_resp, gdp_resp = await asyncio.gather(
                client.get(imf_url),
                client.get(wb_debt_url),
                client.get(gdp_url),
                return_exceptions=True,
            )
        except Exception:
            return []

    debt_map: dict[str, dict[str, Any]] = {}  # iso3 -> {current, date, prev}

    # 1. Primary: IMF WEO General Government Gross Debt % GDP (via DBnomics)
    if not isinstance(imf_resp, Exception) and imf_resp.status_code == 200:
        try:
            docs = imf_resp.json().get("series", {}).get("docs", [])
            max_year = str(datetime.now(timezone.utc).year)
            for doc in docs:
                iso3 = doc.get("series_code", "").split(".")[0]
                if iso3 not in _ISO3_SET:
                    continue
                latest_yr, current, prev = _latest_two_obs(
                    doc.get("period") or [], doc.get("value") or [], max_year
                )
                if not latest_yr:
                    continue
                debt_map[iso3] = {
                    "current": round(current, 2),
                    "date": latest_yr,
                    "prev": round(prev, 2) if prev is not None else None,
                }
        except Exception:
            pass

    # 2. Fallback: World Bank GC.DOD.TOTL.GD.ZS for any missing country
    if not isinstance(debt_resp, Exception) and debt_resp.status_code == 200:
        try:
            raw = debt_resp.json()
            entries = raw[1] if len(raw) > 1 and raw[1] else []
            for entry in entries:
                iso3 = entry.get("countryiso3code", "")
                val = entry.get("value")
                date = entry.get("date", "")
                if iso3 not in _ISO3_SET or val is None:
                    continue
                if iso3 not in debt_map:
                    debt_map[iso3] = {"current": round(float(val), 2), "date": date, "prev": None}
                elif debt_map[iso3]["prev"] is None and date != debt_map[iso3]["date"]:
                    debt_map[iso3]["prev"] = round(float(val), 2)
        except Exception:
            pass

    # 3. Parse GDP (USD) from World Bank
    gdp_map: dict[str, float] = {}
    if not isinstance(gdp_resp, Exception) and gdp_resp.status_code == 200:
        try:
            raw = gdp_resp.json()
            entries = raw[1] if len(raw) > 1 and raw[1] else []
            for entry in entries:
                iso3 = entry.get("countryiso3code", "")
                val = entry.get("value")
                if iso3 in _ISO3_SET and val is not None:
                    gdp_map[iso3] = float(val)
        except Exception:
            pass

    # Build ordered result (GDP rank order from DEBT_TRACKER_COUNTRIES list)
    result: list[dict[str, Any]] = []
    for iso3, name, flag in DEBT_TRACKER_COUNTRIES:
        d = debt_map.get(iso3, {})
        gdp_usd = gdp_map.get(iso3)
        debt_pct = d.get("current")
        prev_pct = d.get("prev")
        yoy_change = None
        if debt_pct is not None and prev_pct is not None:
            yoy_change = round(debt_pct - prev_pct, 2)
        # Estimated absolute debt = debt_pct/100 * GDP
        debt_abs_t: float | None = None
        if debt_pct is not None and gdp_usd is not None:
            debt_abs_t = round((debt_pct / 100.0) * gdp_usd / 1e12, 2)
        gdp_t = round(gdp_usd / 1e12, 2) if gdp_usd else None
        result.append({
            "iso3": iso3,
            "name": name,
            "flag": flag,
            "debt_pct_gdp": debt_pct,
            "debt_abs_t": debt_abs_t,
            "gdp_t": gdp_t,
            "yoy_change": yoy_change,
            "data_year": d.get("date"),
            "risk": _debt_risk(debt_pct),
        })
    return result


def _debt_risk(debt_pct: float | None) -> str:
    """Simple risk tier based on debt-to-GDP ratio."""
    if debt_pct is None:
        return "unknown"
    if debt_pct >= 150:
        return "critical"
    if debt_pct >= 100:
        return "high"
    if debt_pct >= 60:
        return "elevated"
    return "moderate"
