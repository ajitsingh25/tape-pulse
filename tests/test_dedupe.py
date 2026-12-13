"""Headline dedupe tests."""

from api.dedupe import is_similar_headline, title_tokens


def test_identical_headlines_cluster() -> None:
    a = title_tokens("Fed signals December rate pause")
    b = title_tokens("Fed signals a December rate pause")
    assert is_similar_headline(a, b)


def test_different_stories_do_not_cluster() -> None:
    a = title_tokens("Bitcoin ETF inflows hit record high")
    b = title_tokens("Oil prices slide on OPEC supply increase")
    assert not is_similar_headline(a, b)


def test_short_titles_never_cluster() -> None:
    assert not is_similar_headline(title_tokens("Fed cuts"), title_tokens("Fed cuts rates"))


def test_stopwords_are_ignored() -> None:
    assert title_tokens("The Fed and the market") == title_tokens("Fed market")
