"""Story ranking, ticker detection, breaking calibration and cashtag search."""

from api.ingestor import detect_alert_country
from api.query_parser import matches_query
from api.story_rank import (
    breaking_reason,
    detect_tickers,
    pick_lead,
    routine_kind,
    score_story,
)


def test_detect_tickers_from_company_names_and_cashtags():
    assert detect_tickers("Lennar misses earnings estimates")[0] == "LEN"
    assert "NVDA" in detect_tickers("Nvidia and $AMD rally on chip demand")
    # Word boundaries: "army" is not ARM, "metadata" is not META.
    assert "ARM" not in detect_tickers("The army released new metadata")
    assert detect_tickers("") == []


def test_routine_content_is_classified():
    assert routine_kind("Bank of America declares preferred stock dividend") == "dividend"
    assert routine_kind("Register now for our live webinar") == "promo"
    assert routine_kind("Opinion: why the rally has legs") == "opinion"
    assert routine_kind("Fed cuts rates by 25 bps") == ""


def test_scores_differ_by_features_and_penalize_routine():
    earnings = score_story("Lennar misses Q4 estimates as orders fall 12%", "", "REUTERS", "Stocks", ["LEN"])
    dividend = score_story("Bank of America declares quarterly preferred dividend", "", "SEEKING ALPHA", "Finance", ["BAC"])
    promo = score_story("TechCrunch Disrupt: register now", "", "TECHCRUNCH", "Tech", [])
    fed = score_story("Fed cuts rates by 25 bps", "The FOMC lowered its target range.", "FED", "Finance", ["SPY"])
    assert len({earnings, dividend, promo, fed}) == 4
    assert dividend < 50 and promo < 50
    assert fed > dividend


def test_breaking_is_rare_and_never_routine():
    fed = "Fed cuts rates by 25 bps in emergency decision"
    high = score_story(fed, "", "FED", "Finance", ["SPY"])
    assert breaking_reason(fed, "", high) == "central bank decision"
    # Routine content can never be breaking, whatever its score.
    assert breaking_reason("Opinion: Fed cuts rates by 25 bps", "", 95) == ""
    # A hard event with a low score is not breaking either.
    assert breaking_reason("Company declares bankruptcy", "", 40) == ""


def test_lead_prefers_ranked_eligible_story_over_newest():
    items = [
        {"id": "new-dividend", "title": "BofA declares preferred dividend", "summary": "", "importance_overall": 90, "published_at": "2026-12-16T23:00:00+00:00"},
        {"id": "promo", "title": "Join our webinar today", "summary": "", "importance_overall": 88, "published_at": "2026-12-16T22:59:00+00:00"},
        {"id": "earnings", "title": "Lennar misses estimates", "summary": "Orders fell.", "importance_overall": 73, "published_at": "2026-12-16T22:58:00+00:00"},
    ]
    assert pick_lead(items)["id"] == "earnings"


def test_cashtag_search_is_exact_ticker_and_short_terms_are_whole_words():
    lennar = {"title": "Lennar misses estimates", "summary": "", "source_name": "REUTERS", "source_domain": "reuters.com", "category": "Stocks", "country": "United States", "tickers": ["LEN"], "topics": []}
    lepen = {"title": "Le Pen challenger rises in polls", "summary": "", "source_name": "FRANCE24", "source_domain": "france24.com", "category": "Politics", "country": "Europe", "tickers": [], "topics": []}
    assert matches_query("$LEN", lennar)
    assert not matches_query("$LEN", lepen)
    assert matches_query("filter.ticker:LEN", lennar)
    assert not matches_query("filter.ticker:LEN", lepen)


def test_country_detection_prefers_explicit_country_over_institutions():
    assert detect_alert_country("Dutch Senate rejects the budget", "AP NEWS") == "Netherlands"
    assert detect_alert_country("Senate passes the bill", "AP NEWS") == "United States"
