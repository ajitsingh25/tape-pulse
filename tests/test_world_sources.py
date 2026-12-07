"""Unit tests for Polymarket payload normalization."""

from __future__ import annotations

import json

from api.world_sources import parse_polymarket_events


def _event(title: str, outcomes, prices, tags=(), volume=1000.0) -> dict:
    market = {"outcomes": outcomes, "outcomePrices": prices}
    return {
        "id": title,
        "title": title,
        "slug": title.lower().replace(" ", "-"),
        "volume24hr": volume,
        "tags": [{"label": t} for t in tags],
        "markets": [market],
    }


def test_parse_filters_sports_and_non_yes_markets() -> None:
    events = [
        _event("Dota 2 final", ["Team A", "Team B"], ["0.6", "0.4"], tags=["Esports", "Sports"]),
        _event("Cowboys vs Seahawks", ["Cowboys", "Seahawks"], ["0.3", "0.7"], tags=["NFL"]),
        _event("Fed Decision", ["Yes", "No"], ["0.25", "0.75"], tags=["Fed", "Economy"]),
    ]
    out = parse_polymarket_events(events)
    assert [m["title"] for m in out] == ["Fed Decision"]
    assert out[0]["yes_pct"] == 25.0


def test_parse_uses_the_yes_outcome_not_index_zero() -> None:
    events = [_event("Will inflation cool?", ["No", "Yes"], ["0.3", "0.7"])]
    out = parse_polymarket_events(events)
    assert out[0]["yes_pct"] == 70.0


def test_parse_handles_json_strings_and_missing_prices() -> None:
    events = [
        _event("Bitcoin above 100k", json.dumps(["Yes", "No"]), json.dumps(["0.9", "0.1"]), tags=["Crypto"]),
        _event("Price target", ["Yes", "No"], None),
    ]
    out = parse_polymarket_events(events)
    assert len(out) == 1
    assert out[0]["yes_pct"] == 90.0


def test_parse_respects_max_items_and_clamps() -> None:
    events = [_event(f"Market {i}", ["Yes", "No"], ["1.2", "-0.2"]) for i in range(10)]
    out = parse_polymarket_events(events, max_items=3)
    assert len(out) == 3
    assert out[0]["yes_pct"] == 100.0
