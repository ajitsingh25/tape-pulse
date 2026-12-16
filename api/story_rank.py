"""Deterministic story ranking, ticker detection and breaking-news calibration.

Every number produced here is derived from observable properties of the story
(source, headline, summary, tickers, event vocabulary). Nothing is random and
nothing is invented: identical inputs always produce identical scores, and
different stories produce different scores because they score different
features.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

# ---------------------------------------------------------------------------
# Ticker detection
# ---------------------------------------------------------------------------
# Company/product aliases -> ticker. Aliases are matched on word boundaries and
# only aliases that are unambiguous in a news headline are listed ("ford", not
# "f"; "caterpillar", not "cat"). Order of the dict does not matter: matches are
# returned in the order they appear in the text.
TICKER_ALIASES: dict[str, tuple[str, ...]] = {
    # Crypto
    "BTC": ("bitcoin", "btc"),
    "ETH": ("ethereum", "ether", "eth"),
    "SOL": ("solana", "sol"),
    "XRP": ("ripple", "xrp"),
    "DOGE": ("dogecoin", "doge"),
    "ADA": ("cardano",),
    "AVAX": ("avalanche",),
    "LINK": ("chainlink",),
    "SUI": ("sui",),
    # Mega-cap tech
    "NVDA": ("nvidia", "nvda"),
    "AAPL": ("apple", "aapl", "iphone", "ipad", "macbook"),
    "MSFT": ("microsoft", "msft", "azure"),
    "GOOGL": ("google", "alphabet", "googl"),
    "META": ("meta platforms", "facebook", "instagram", "whatsapp"),
    "AMZN": ("amazon", "amzn", "aws"),
    "TSLA": ("tesla", "tsla"),
    "NFLX": ("netflix", "nflx"),
    "AMD": ("amd", "advanced micro devices"),
    "INTC": ("intel", "intc"),
    "QCOM": ("qualcomm", "qcom"),
    "AVGO": ("broadcom", "avgo"),
    "MU": ("micron", "mu"),
    "TSM": ("tsmc", "taiwan semiconductor"),
    "ASML": ("asml",),
    "ARM": ("arm holdings", "arm ltd"),
    "ORCL": ("oracle", "orcl"),
    "CRM": ("salesforce", "crm"),
    "ADBE": ("adobe", "adbe"),
    "IBM": ("ibm",),
    "NOW": ("servicenow",),
    "SNOW": ("snowflake",),
    "PLTR": ("palantir", "pltr"),
    "SHOP": ("shopify", "shop"),
    "UBER": ("uber",),
    "ABNB": ("airbnb",),
    "DASH": ("doordash",),
    "LYFT": ("lyft",),
    "COIN": ("coinbase", "coin"),
    "HOOD": ("robinhood", "hood"),
    "MSTR": ("microstrategy", "mstr"),
    # Finance
    "JPM": ("jpmorgan", "jp morgan", "jpm"),
    "BAC": ("bank of america", "bofa", "bac"),
    "GS": ("goldman sachs", "goldman", "gs"),
    "MS": ("morgan stanley",),
    "WFC": ("wells fargo", "wfc"),
    "C": ("citigroup", "citi"),
    "BLK": ("blackrock", "blk"),
    "BRK-B": ("berkshire hathaway", "berkshire", "buffett"),
    "V": ("visa inc",),
    "MA": ("mastercard",),
    "PYPL": ("paypal", "pypl"),
    "AXP": ("american express", "amex", "axp"),
    "SCHW": ("charles schwab", "schwab", "schw"),
    "COF": ("capital one", "cof"),
    # Health
    "PFE": ("pfizer", "pfe"),
    "MRNA": ("moderna", "mrna"),
    "JNJ": ("johnson & johnson", "johnson and johnson", "jnj"),
    "MRK": ("merck", "mrk"),
    "LLY": ("eli lilly", "lilly", "lly"),
    "NVO": ("novo nordisk", "nvo", "ozempic", "wegovy"),
    "UNH": ("unitedhealth", "unitedhealth group", "unh"),
    "CVS": ("cvs health", "cvs"),
    # Consumer / industrial / energy
    "WMT": ("walmart", "wmt"),
    "TGT": ("target corp",),
    "COST": ("costco",),
    "HD": ("home depot", "hd"),
    "KO": ("coca-cola", "coca cola"),
    "PEP": ("pepsi", "pepsico"),
    "MCD": ("mcdonald's", "mcdonalds", "mcd"),
    "SBUX": ("starbucks", "sbux"),
    "NKE": ("nike", "nke"),
    "DIS": ("disney", "dis"),
    "BA": ("boeing",),
    "CAT": ("caterpillar",),
    "DE": ("deere", "john deere"),
    "F": ("ford motor", "ford"),
    "GM": ("general motors",),
    "XOM": ("exxon", "exxonmobil", "xom"),
    "CVX": ("chevron", "cvx"),
    "COP": ("conocophillips", "cop"),
    "SHEL": ("shell plc",),
    "BP": ("bp plc",),
    "OXY": ("occidental", "oxy"),
    "LEN": ("lennar",),
    "DHI": ("d.r. horton", "dr horton", "dhi"),
    "PHM": ("pultegroup", "pulte", "phm"),
    "UAL": ("united airlines",),
    "DAL": ("delta air lines", "delta airlines"),
    "AAL": ("american airlines",),
    "LUV": ("southwest airlines",),
    "FDX": ("fedex", "fdx"),
    "UPS": ("ups inc", "united parcel service"),
    "UNP": ("union pacific", "unp"),
    # Indices / macro proxies
    "SPY": ("s&p 500", "s&p500", "spy"),
    "QQQ": ("nasdaq 100", "qqq"),
    "DIA": ("dow jones", "dow 30"),
    "IWM": ("russell 2000", "iwm"),
    "VIX": ("vix", "volatility index"),
    "DXY": ("dollar index", "dxy", "us dollar"),
    "US10Y": ("10-year treasury", "10 year yield", "10-year yield", "treasury yield", "us10y"),
}


def _alias_regex(alias: str) -> re.Pattern[str]:
    escaped = re.escape(alias.lower())
    return re.compile(rf"(?<![a-z0-9]){escaped}(?![a-z0-9])")


_ALIAS_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (ticker, _alias_regex(alias))
    for ticker, aliases in TICKER_ALIASES.items()
    for alias in aliases
]

_CASHTAG_RE = re.compile(r"\$([A-Za-z]{1,5})\b")


def detect_tickers(text: str) -> list[str]:
    """Return tickers mentioned in ``text``, in order of first appearance.

    Explicit cashtags (``$LEN``) always win; company/product aliases are matched
    on word boundaries so "army" is not ARM and "metadata" is not META.
    """
    low = (text or "").lower()
    hits: list[tuple[int, str]] = []
    for match in _CASHTAG_RE.finditer(text or ""):
        hits.append((match.start(), match.group(1).upper()))
    for ticker, pattern in _ALIAS_PATTERNS:
        m = pattern.search(low)
        if m:
            hits.append((m.start(), ticker))
    seen: set[str] = set()
    ordered: list[str] = []
    for _, ticker in sorted(hits, key=lambda h: h[0]):
        if ticker not in seen:
            seen.add(ticker)
            ordered.append(ticker)
    return ordered[:6]


# ---------------------------------------------------------------------------
# Routine / low-signal suppression
# ---------------------------------------------------------------------------
_ROUTINE_PATTERNS: list[tuple[str, re.Pattern[str], int]] = [
    (
        "dividend",
        re.compile(
            r"\b(declares?|announces?|sets?|approves?)\b.{0,60}\b(dividend|distribution)\b"
            r"|\bpreferred (stock )?dividend\b|\bex-dividend\b|\bmonthly dividend\b"
            r"|\bquarterly dividend\b|\bdividend of \$"
        ),
        -38,
    ),
    (
        "promo",
        re.compile(
            r"\b(webinar|register now|join us|summit|conference|podcast|episode \d+|sponsored)\b"
            r"|\b(live event|fireside chat|demo day)\b"
        ),
        -32,
    ),
    (
        "opinion",
        re.compile(r"\b(opinion|op-ed|oped|column|commentary|editorial)\b|\banalysis:"),
        -18,
    ),
    (
        "evergreen",
        re.compile(
            r"\b(how to|tips|ways to|things to know|explained|what is|guide to|you should)\b"
            r"|^\d+ (best|ways|things)\b"
        ),
        -12,
    ),
]


def routine_kind(title: str, summary: str = "") -> str:
    """Classify low-signal stories: dividend, promo, opinion, evergreen, or ''."""
    text = f"{title} {summary or ''}".lower()
    for kind, pattern, _penalty in _ROUTINE_PATTERNS:
        if pattern.search(text):
            return kind
    return ""


def routine_penalty(title: str, summary: str = "") -> int:
    kind = routine_kind(title, summary)
    for name, _pattern, penalty in _ROUTINE_PATTERNS:
        if name == kind:
            return penalty
    return 0


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------
_SOURCE_TIERS: dict[str, int] = {
    "FED": 12,
    "SEC": 12,
    "ECB PRESS": 12,
    "BOE NEWS": 12,
    "TREASURY": 12,
    "BLS": 12,
    "REUTERS": 10,
    "BLOOMBERG": 10,
    "BLOOMBERG MARKETS": 10,
    "BLOOMBERG UK": 10,
    "WSJ": 10,
    "FT": 10,
    "AP NEWS": 9,
    "CNBC": 9,
    "BBC BIZ": 8,
    "BBC": 8,
    "BBC WORLD": 8,
    "BBC ASIA": 8,
    "NPR": 8,
    "THE ECONOMIST": 8,
    "ECONOMIST": 8,
    "POLITICO": 8,
    "AXIOS": 8,
    "FORTUNE": 8,
    "FINANCIAL POST": 7,
    "MARKETWATCH": 7,
    "BARRON'S": 8,
    "BENZINGA": 7,
    "SEEKING ALPHA": 6,
    "TECHCRUNCH": 6,
    "THE VERGE": 6,
    "WIRED": 6,
    "ARSTECHNICA": 7,
    "HACKER NEWS": 5,
    "HN": 5,
}


def source_tier(name: str) -> int:
    """0-12 authority weight for a source; longest matching name wins."""
    upper = (name or "").upper().strip()
    best = 0
    best_len = 0
    for key, tier in _SOURCE_TIERS.items():
        if (upper == key or upper.startswith(key + " ") or upper.startswith(key + ":")) and len(key) > best_len:
            best = tier
            best_len = len(key)
    return best


_CATEGORY_WEIGHT = {
    "Finance": 6,
    "Stocks": 6,
    "Energy": 6,
    "Crypto": 5,
    "Politics": 5,
    "Tech": 4,
}

_EVENT_WEIGHTS: list[tuple[int, re.Pattern[str]]] = [
    (
        14,
        re.compile(
            r"\b(rate (decision|hike|cut)|raises? rates|cuts? rates|interest rates?|fomc|"
            r"central bank (decision|meeting))\b"
        ),
    ),
    (
        12,
        re.compile(
            r"\b(cpi|inflation data|nonfarm|non-farm|jobs report|payrolls|gdp|ppi|"
            r"unemployment (rate|data)|jobless claims)\b"
        ),
    ),
    (
        10,
        re.compile(
            r"\b(earnings|guidance (cut|raise)|merger|acquisition|acquires?|takeover|"
            r"ipo|bankrupt(cy)?|default|halted|trading halt|hack(ed)?|exploit|"
            r"sec approves|fda approves|tariffs?|sanctions?|declares? war|invasion|"
            r"military strike|airstrike|ceasefire|resigns?|emergency)\b"
        ),
    ),
    (
        8,
        re.compile(
            r"\b(layoffs?|recall|probe|investigation|lawsuit|settlement|upgrade[sd]?|"
            r"downgrade[sd]?|record high|all-time high|plunge[sd]?|surge[sd]?|crash(es|ed)?|"
            r"rally|sell-?off|misses? estimates|beats? estimates)\b"
        ),
    ),
    (
        6,
        re.compile(
            r"\b(deal|partnership|launch(es|ed)?|ban(s|ned)?|protest|election|"
            r"strike|shutdown|approval|contract|investment|stake)\b"
        ),
    ),
]

_QUANTIFIED_RE = re.compile(
    r"\d+(\.\d+)?\s?(%|bps?|basis points|bn|billion|million|trillion)|\$\s?\d"
)


def _event_weight(low: str) -> int:
    total = 0
    for weight, pattern in _EVENT_WEIGHTS:
        if pattern.search(low):
            total += weight
    return min(18, total)


def score_story(
    title: str,
    summary: str,
    source_name: str,
    category: str,
    tickers: list[str],
    published_at: str | datetime | None = None,
) -> int:
    """Deterministic 0-97 importance score from real story features.

    Components: source authority, event vocabulary, ticker presence,
    quantification, direction, summary quality, and routine-content penalties.
    """
    low = f"{title} {summary or ''}".lower()
    score = 40
    score += source_tier(source_name)
    score += _CATEGORY_WEIGHT.get(category, 3)
    score += _event_weight(low)
    score += min(8, len(tickers) * 4)
    if _QUANTIFIED_RE.search(title or ""):
        score += 6
    if any(w in low for w in ("surge", "soar", "plunge", "crash", "halt", "jump", "tumble")):
        score += 2
    if summary and summary.strip().lower() != (title or "").strip().lower() and len(summary) > 60:
        score += 3
    if 40 <= len(title or "") <= 130:
        score += 1
    if (title or "").endswith("?"):
        score -= 6
    if (title or "").isupper() and len(title or "") > 12:
        score -= 3
    score += routine_penalty(title, summary)
    if published_at:
        try:
            dt = (
                datetime.fromisoformat(published_at)
                if isinstance(published_at, str)
                else published_at
            )
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            age_min = (datetime.now(timezone.utc) - dt).total_seconds() / 60
            # Fresh stories matter slightly more; old catch-up items less.
            if age_min <= 30:
                score += 3
            elif age_min > 720:
                score -= 4
        except (ValueError, TypeError):
            pass
    return max(5, min(97, score))


# ---------------------------------------------------------------------------
# Breaking calibration
# ---------------------------------------------------------------------------
# Event -> how much it can justify a breaking badge on its own (0-10).
_HARD_EVENTS: list[tuple[re.Pattern[str], str, int]] = [
    (re.compile(r"\b(rate (decision|hike|cut)|raises? rates|cuts? rates|fomc)\b"), "central bank decision", 10),
    (re.compile(r"\b(cpi|inflation data|nonfarm|payrolls|gdp|ppi|jobs report)\b"), "macro print", 8),
    (re.compile(r"\b(declares? war|invasion|military strike|airstrike|ceasefire|attack)\b"), "geopolitical event", 8),
    (re.compile(r"\b(trading halt|halted|circuit breaker|bankrupt(cy)?|default)\b"), "market halt", 8),
    (re.compile(r"\b(hack(ed)?|exploit|breach)\b"), "security incident", 4),
    (re.compile(r"\b(merger|acquisition|acquires?|takeover|ipo)\b"), "corporate action", 0),
    (re.compile(r"\b(sec approves|fda approves|approval granted)\b"), "regulatory approval", 2),
    (re.compile(r"\b(tariffs?|sanctions?|emergency|resigns?)\b"), "policy shock", 2),
    (re.compile(r"\b(plunge[sd]?|crash(es|ed)?|surge[sd]?)\b.*\d+(\.\d+)?\s?%"), "sharp move", 4),
]

BREAKING_SCORE_FLOOR = 80
# A severe event can break at a lower score, but never below this.
BREAKING_SEVERE_FLOOR = 64
MAX_BREAKING_PER_HOUR = 6


def breaking_reason(title: str, summary: str, score: int) -> str:
    """Return why a story is breaking, or '' when it is not.

    Two narrow paths: a high score with any hard event, or a severe event
    (central bank, halt, war, macro print) at a moderate score. Routine content
    (dividends, promos, opinion) can never be breaking, and the caller caps
    breaking stories per hour.
    """
    if routine_kind(title, summary):
        return ""
    text = f"{title} {summary or ''}".lower()
    for pattern, reason, severity in _HARD_EVENTS:
        if not pattern.search(text):
            continue
        if score >= BREAKING_SCORE_FLOOR or (severity >= 8 and score >= BREAKING_SEVERE_FLOOR):
            return reason
    return ""


# ---------------------------------------------------------------------------
# Lead selection
# ---------------------------------------------------------------------------


def rank_value(item: dict) -> float:
    """Rank for the lead slot: importance with a 12-hour half-life decay."""
    score = float(item.get("importance_overall") or 0)
    published = item.get("published_at") or ""
    try:
        dt = datetime.fromisoformat(published)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        age_h = max(0.0, (datetime.now(timezone.utc) - dt).total_seconds() / 3600)
    except (ValueError, TypeError):
        age_h = 0.0
    recency = 0.5 ** (age_h / 12)
    breaking = 1.08 if item.get("is_breaking") else 1.0
    source = 1.0 + min(0.12, source_tier(str(item.get("source_name", ""))) / 100)
    return score * recency * breaking * source


def pick_lead(items: list[dict], scan: int = 30) -> dict | None:
    """Highest-ranked recent story that is eligible to lead the page."""
    candidates = items[: max(1, scan)]
    eligible = [
        item
        for item in candidates
        if not routine_kind(str(item.get("title", "")), str(item.get("summary", "") or ""))
    ]
    pool = eligible or candidates
    return max(pool, key=rank_value) if pool else None
