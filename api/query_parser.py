"""Boolean and structured query syntax parser for TapePulse News Terminal.

Supports:
- Boolean OR / AND (implicit AND between adjacent terms)
- Negation with -term or -"quoted phrase"
- Exact phrase matching with "quoted phrase"
- Field filters: filter.source:, filter.ticker:, filter.category:, filter.country:, query.text:
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

TOKEN_RE = re.compile(
    r'-?"[^"]*"'
    r'|filter\.(?:source|ticker|category|country):(?:"[^"]*"|\S+)'
    r'|query\.text:(?:"[^"]*"|\S+)'
    r'|\bOR\b|\bAND\b|\(|\)|\S+'
)


@dataclass(frozen=True)
class Predicate:
    field: str | None
    value: str
    negated: bool = False


def tokenize_query(query: str) -> list[str]:
    if not query or not query.strip():
        return []
    return TOKEN_RE.findall(query.strip())


def _parse_predicate(tok: str) -> Predicate:
    neg = False
    raw = tok
    if raw.startswith("-") and len(raw) > 1:
        neg = True
        raw = raw[1:]

    if ":" in raw and (raw.startswith("filter.") or raw.startswith("query.text:")):
        key, val = raw.split(":", 1)
        val = val.strip('"').lower().lstrip("$")
        return Predicate(field=key.lower(), value=val, negated=neg)

    value = raw.strip('"').lower()
    # Cashtags are exact ticker searches: "$LEN" must not match "challenger".
    if value.startswith("$") and len(value) > 1:
        return Predicate(field="filter.ticker", value=value[1:], negated=neg)
    return Predicate(field=None, value=value, negated=neg)


def _match_predicate(pred: Predicate, alert: dict[str, Any]) -> bool:
    title = str(alert.get("title", "")).lower()
    summary = str(alert.get("summary", "")).lower()
    source = str(alert.get("source_name", "")).lower()
    domain = str(alert.get("source_domain", "")).lower()
    category = str(alert.get("category", "")).lower()
    country = str(alert.get("country", "")).lower()

    tickers_raw = alert.get("tickers", [])
    if isinstance(tickers_raw, str):
        tickers_raw = json.loads(tickers_raw)
    tickers = [str(t).lower() for t in tickers_raw]

    topics_raw = alert.get("topics", [])
    if isinstance(topics_raw, str):
        topics_raw = json.loads(topics_raw)
    topics = [str(t).lower() for t in topics_raw]

    if pred.field == "filter.source":
        hit = pred.value in source or pred.value in domain
    elif pred.field == "filter.ticker":
        # Exact ticker first; a title match must be a whole word ("LEN" yes, "lend" no).
        hit = any(pred.value == t for t in tickers) or re.search(
            rf"\b{re.escape(pred.value)}\b", title
        ) is not None
    elif pred.field == "filter.category":
        hit = pred.value == category or any(pred.value == tp for tp in topics)
    elif pred.field == "filter.country":
        hit = pred.value in country
    elif pred.field == "query.text":
        hit = pred.value in title or pred.value in summary
    else:
        haystack = " ".join([title, summary, source, category, country, *tickers, *topics])
        # Short terms must be whole words: "AI" should not match "airlines".
        if len(pred.value) <= 4:
            hit = re.search(rf"(?<![a-z0-9]){re.escape(pred.value)}(?![a-z0-9])", haystack) is not None
        else:
            hit = pred.value in haystack

    return (not hit) if pred.negated else hit


def matches_query(query: str, alert: dict[str, Any], _depth: int = 0) -> bool:
    """Evaluate a TapePulse search query string against an alert record."""
    if _depth > 20:
        return False  # pathological nesting guard
    tokens = tokenize_query(query)
    if not tokens:
        return True

    # Split into OR-branches of AND-clauses (respecting parentheses lightly via recursive split)
    or_groups: list[list[str]] = [[]]
    depth = 0
    for tok in tokens:
        if tok == "(":
            depth += 1
            or_groups[-1].append(tok)
        elif tok == ")":
            depth = max(0, depth - 1)
            or_groups[-1].append(tok)
        elif tok == "OR" and depth == 0:
            or_groups.append([])
        elif tok == "AND" and depth == 0:
            continue
        else:
            or_groups[-1].append(tok)

    for group in or_groups:
        if not group:
            continue
        if _eval_and_group(group, alert, _depth):
            return True
    return False


def _eval_and_group(tokens: list[str], alert: dict[str, Any], depth: int = 0) -> bool:
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok == "(":
            depth = 1
            j = i + 1
            while j < len(tokens) and depth > 0:
                if tokens[j] == "(":
                    depth += 1
                elif tokens[j] == ")":
                    depth -= 1
                j += 1
            inner = " ".join(tokens[i + 1 : j - 1])
            if not matches_query(inner, alert, depth + 1):
                return False
            i = j
            continue
        if tok in ("AND", "OR", ")"):
            i += 1
            continue
        if not _match_predicate(_parse_predicate(tok), alert):
            return False
        i += 1
    return True
