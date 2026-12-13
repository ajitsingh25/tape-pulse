"""Lightweight headline deduplication and multi-source clustering."""

from __future__ import annotations

import re
from typing import Any

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
    "in", "is", "it", "its", "of", "on", "or", "says", "that", "the", "this", "to",
    "was", "were", "will", "with", "after", "over", "into", "new", "more", "than",
}


def title_tokens(title: str) -> set[str]:
    """Return normalized meaningful word tokens for Jaccard similarity."""
    words = re.findall(r"[a-z0-9]{2,}", title.lower())
    return {w for w in words if w not in _STOPWORDS}


def is_similar_headline(a: set[str], b: set[str], threshold: float = 0.55) -> bool:
    """Return True if two token sets share >= threshold Jaccard similarity (min 3 tokens)."""
    if len(a) < 3 or len(b) < 3:
        return False
    inter = len(a & b)
    if inter < 3:
        return False
    union = len(a | b)
    return (inter / union) >= threshold if union else False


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
            item.setdefault("related_sources", [])
            kept.append(item)
            kept_tokens.append(toks)
    return kept
