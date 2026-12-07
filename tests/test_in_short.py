"""In Short summarizer and endpoint tests."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.ai_service import _fallback_in_short


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-short.db"))
    monkeypatch.setenv("TAPE_PULSE_DISABLE_BG", "1")
    from api.main import app

    with TestClient(app) as tc:
        yield tc


def test_fallback_short_trims_to_sentence_boundary() -> None:
    summary = "First sentence with enough detail. " + "Second sentence " * 30
    out = _fallback_in_short("Headline", summary)
    assert out.startswith("First sentence")
    assert len(out) <= 241
    assert out != "Headline"


def test_fallback_short_uses_title_without_summary() -> None:
    assert _fallback_in_short("Only headline", "") == "Only headline"


def test_in_short_endpoint_shape(client: TestClient) -> None:
    res = client.get("/api/in-short", params={"limit": 5})
    assert res.status_code == 200
    body = res.json()
    assert body["delayed_minutes"] == 5
    assert body["mode"] in ("fallback", "nvidia-nim")
    for item in body["items"]:
        for key in ("id", "title", "short", "source_name", "source_url", "published_at"):
            assert key in item
