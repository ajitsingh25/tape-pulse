"""Lightweight headline deduplication and multi-source clustering."""

from __future__ import annotations

import re
from typing import Any

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
    "in", "is", "it", "its", "of", "on", "or", "says", "that", "the", "this", "to",
    "was", "were", "will", "with", "after", "over", "into", "new", "more", "than",
}

# "Headline - Reuters", "Headline | CNBC", "Headline – The Block"
_SOURCE_SUFFIX_RE = re.compile(r"\s+[-–|]\s+[A-Za-z0-9 .&']{2,30}$")

# Opposites that mean two headlines are about different events even when most
# words overlap ("Fed raises rates by 25bp" vs "Fed cuts rates by 25bp").
_CONFLICT_PAIRS = [
    ("rise", "fall"), ("rises", "falls"), ("rising", "falling"),
    ("raise", "cut"), ("raises", "cuts"), ("raised", "cut"), ("hike", "cut"), ("hikes", "cuts"),
    ("up", "down"), ("gain", "loss"), ("gains", "losses"), ("beat", "miss"), ("beats", "misses"),
    ("surge", "plunge"), ("approve", "reject"), ("approves", "rejects"), ("win", "lose"), ("wins", "loses"),
    ("bullish", "bearish"), ("hawkish", "dovish"),
]


def normalize_title(title: str) -> str:
    """Lowercase and strip a trailing publisher suffix so wire variants align."""
    text = " ".join((title or "").split())
    match = _SOURCE_SUFFIX_RE.search(text)
    # A suffix with digits is usually content (" - 25 bps"), not a publisher.
    if match and not re.search(r"\d", match.group(0)):
        text = text[: match.start()]
    return (text or "").lower()


def title_tokens(title: str) -> set[str]:
    """Return normalized meaningful word tokens for similarity."""
    words = re.findall(r"[a-z0-9]{2,}", normalize_title(title))
    return {w for w in words if w not in _STOPWORDS}


def _significant(tokens: set[str]) -> set[str]:
    """Numbers and long words carry the most evidence of a shared story."""
    return {t for t in tokens if t.isdigit() or len(t) >= 5}


def _conflicts(a: set[str], b: set[str]) -> bool:
    return any((x in a and y in b) or (y in a and x in b) for x, y in _CONFLICT_PAIRS)


def similarity(a: set[str], b: set[str]) -> float:
    """Blend of Jaccard and containment.

    Containment keeps short headlines matchable ("Oil prices rise") without
    letting a long boilerplate title match everything.
    """
    if not a or not b:
        return 0.0
    inter = len(a & b)
    jaccard = inter / len(a | b)
    containment = inter / min(len(a), len(b))
    return max(jaccard, containment * 0.9)


def is_similar_headline(a: set[str], b: set[str], threshold: float = 0.55) -> bool:
    """Return True if two token sets describe the same story."""
    if len(a) < 3 or len(b) < 3:
        return False
    inter = len(a & b)
    if inter < 3:
        return False
    if _conflicts(a, b):
        return False
    # Require either shared significant tokens or a broad overlap.
    if not (_significant(a) & _significant(b)) and inter < 5:
        return False
    return similarity(a, b) >= threshold


def deduplicate_alerts(items: list[dict[str, Any]], threshold: float = 0.55) -> list[dict[str, Any]]:
    """Collapse near-duplicate stories while incrementing extra_sources_count on the primary item."""
    kept: list[dict[str, Any]] = []
    kept_tokens: list[set[str]] = []

    for item in items:
        toks = title_tokens(str(item.get("title", "")))
        matched_idx = -1
        for idx, existing_toks in enumerate(kept_tokens):
            if is_similar_headline(toks, existing_toks, threshold=threshold):
                matched_idx = idx
                break
        if matched_idx >= 0:
            primary = kept[matched_idx]
            related = primary.setdefault("related_sources", [])
            seen_ids = {r.get("id") for r in related}
            if item.get("id") not in seen_ids:
                primary["extra_sources_count"] = int(primary.get("extra_sources_count") or 0) + 1
                related.append(
                    {
                        "id": item.get("id", ""),
                        "source_name": item.get("source_name", ""),
                        "source_domain": item.get("source_domain", ""),
                        "source_url": item.get("source_url", ""),
                        "title": item.get("title", ""),
                        "bias": item.get("source_bias", "Center"),
                        "factuality": item.get("source_factuality", "High"),
                        "published_at": item.get("published_at", ""),
                    }
                )
        else:
            kept_item = dict(item)
            kept_item.setdefault("related_sources", [])
            kept.append(kept_item)
            kept_tokens.append(toks)
    return kept
