"""Image quality tests: entity unescaping and publisher-default detection."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.db import get_conn, init_db
from api.image_enrichment import is_default_image
from api.ingestor import _extract_rss_image


@pytest.fixture()
def temp_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-images.db"))
    conn = get_conn()
    init_db(conn)
    conn.close()


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-images-api.db"))
    monkeypatch.setenv("TAPE_PULSE_DISABLE_BG", "1")
    from api.main import app

    with TestClient(app) as tc:
        yield tc


def test_extract_rss_image_unescapes_entities() -> None:
    item = ET.fromstring(
        '<item xmlns:media="http://search.yahoo.com/mrss/">'
        '<media:content url="https://img.test/a.jpg?w=1&amp;amp;h=2" type="image/jpeg"/>'
        "</item>"
    )
    assert _extract_rss_image(item, None) == "https://img.test/a.jpg?w=1&h=2"


def test_extract_rss_image_upgrades_insecure_scheme() -> None:
    item = ET.fromstring(
        '<item xmlns:media="http://search.yahoo.com/mrss/">'
        '<media:content url="http://img.test/a.jpg" type="image/jpeg"/>'
        "</item>"
    )
    assert _extract_rss_image(item, None) == "https://img.test/a.jpg"


def test_normalize_image_url_unescapes_and_upgrades() -> None:
    from api.image_enrichment import normalize_image_url

    assert normalize_image_url("http://img.test/a.jpg?w=1&amp;h=2") == "https://img.test/a.jpg?w=1&h=2"
    assert normalize_image_url("https://img.test/a.jpg") == "https://img.test/a.jpg"
    assert normalize_image_url("") == ""


def test_is_default_image_flags_blocklist_and_repeats(temp_db: None) -> None:
    conn = get_conn()
    try:
        assert is_default_image(conn, "https://static.seekingalpha.com/assets/og_image_1200-abc")
        assert not is_default_image(conn, "https://img.test/unique.jpg")
        for i in range(3):
            conn.execute(
                "INSERT INTO alerts (id, title, category, source_name, source_domain, source_url, image_url, published_at)"
                " VALUES (?,?,?,?,?,?,?,?)",
                (f"dup{i}", f"dup {i}", "Finance", "TEST", "test.com", "https://test.com",
                 "https://img.test/repeated.jpg", "2026-01-01T00:00:00+00:00"),
            )
        conn.commit()
        assert is_default_image(conn, "https://img.test/repeated.jpg")
    finally:
        conn.close()


def test_alerts_blank_repeated_images(client: TestClient) -> None:
    old = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    conn = get_conn()
    try:
        for i in range(3):
            conn.execute(
                "INSERT INTO alerts (id, title, category, source_name, source_domain, source_url, image_url, published_at)"
                " VALUES (?,?,?,?,?,?,?,?)",
                (f"zz{i}", f"ZZUNIQUE story {i}", "Finance", "TEST", "test.com", "https://test.com",
                 "https://img.test/same-default.jpg", old),
            )
        conn.execute(
            "INSERT INTO alerts (id, title, category, source_name, source_domain, source_url, image_url, published_at)"
            " VALUES (?,?,?,?,?,?,?,?)",
            ("zzuniq", "ZZUNIQUE unique image", "Finance", "TEST", "test.com", "https://test.com",
             "https://img.test/one-off.jpg", old),
        )
        conn.commit()
    finally:
        conn.close()

    res = client.get("/api/alerts", params={"q": "zzunique", "limit": 10})
    assert res.status_code == 200
    items = {a["id"]: a for a in res.json()["items"]}
    assert len(items) == 4
    for i in range(3):
        assert items[f"zz{i}"]["image_url"] == ""
    assert items["zzuniq"]["image_url"] == "https://img.test/one-off.jpg"


def test_stock_fallback_never_overrides_article_image() -> None:
    from api.main import _attach_stock_fallback

    pool = {"Finance": [{"url": "https://img/stock.jpg", "avg_color": "#000", "photographer": "P"}]}

    # The fallback is attached even with an article image (for hotlink failures)...
    with_image = {"id": "a1", "category": "Finance", "image_url": "https://img/real.jpg"}
    _attach_stock_fallback(with_image, pool)
    assert with_image["fallback_image_url"] == "https://img/stock.jpg"
    # ...but the article image is never touched: the frontend prefers it when it loads.
    assert with_image["image_url"] == "https://img/real.jpg"

    missing_image = {"id": "a2", "category": "Finance", "image_url": ""}
    _attach_stock_fallback(missing_image, pool)
    assert missing_image["fallback_image_url"] == "https://img/stock.jpg"
