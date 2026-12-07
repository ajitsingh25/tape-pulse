"""Backend unit and API tests for TapePulse Terminal."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.query_parser import matches_query


def test_query_parser_boolean_and_field_filters() -> None:
    alert = {
        "title": "FEDERAL RESERVE SIGNALS DECEMBER RATE PAUSE",
        "summary": "Fed officials watch CPI and payroll data closely.",
        "source_name": "CNBC",
        "source_domain": "cnbc.com",
        "category": "Finance",
        "country": "United States",
        "tickers": ["SPY", "DXY"],
        "topics": ["Central Banks", "Rates"],
    }
    assert matches_query('filter.source:CNBC "rate pause"', alert)
    assert matches_query("BTC OR filter.ticker:DXY", alert)
    assert not matches_query("federal -pause", alert)
    assert matches_query("query.text:payroll -crypto", alert)
    assert not matches_query("filter.source:BLOCK", alert)


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_tape-pulse.db"
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(db_file))
    monkeypatch.setenv("TAPE_PULSE_DISABLE_BG", "1")
    from api.main import app

    with TestClient(app) as tc:
        yield tc


def test_health_and_alerts_delay_vs_pro(client: TestClient) -> None:
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["alerts"] >= 20
    assert h.json()["rss_feeds"] >= 30

    # Anonymous free tier hides <5m alerts
    free_res = client.get("/api/alerts?limit=50")
    assert free_res.status_code == 200
    free_data = free_res.json()
    assert free_data["delayed_minutes"] == 5
    assert free_data["hidden_realtime_count"] >= 2

    # Production mode blocks free Pro toggle
    blocked = client.post("/api/auth/upgrade-pro", json={"enabled": True})
    assert blocked.status_code == 403

    # Dev mode allows Pro preview toggle for local testing
    os.environ["TAPE_PULSE_DEV_MODE"] = "1"
    try:
        up = client.post("/api/auth/upgrade-pro", json={"enabled": True})
        assert up.status_code == 200
        assert up.json()["is_pro"] is True

        pro_res = client.get("/api/alerts?limit=50")
        assert pro_res.status_code == 200
        pro_data = pro_res.json()
        assert pro_data["delayed_minutes"] == 0
        assert pro_data["hidden_realtime_count"] == 0
        assert len(pro_data["items"]) > len(free_data["items"])
    finally:
        os.environ.pop("TAPE_PULSE_DEV_MODE", None)


def test_alert_detail_and_query_search(client: TestClient) -> None:
    detail = client.get("/api/alerts/NB1Ohes")
    assert detail.status_code == 200
    body = detail.json()
    assert body["alert"]["source_name"] == "CNBC"
    assert len(body["related_stories"]) == 5
    assert len(body["importance_breakdown"]) == 6

    q_res = client.get("/api/alerts", params={"q": 'filter.source:CNBC "World Liberty"'})
    assert q_res.status_code == 200
    assert any(a["id"] == "NB1Ohes" for a in q_res.json()["items"])

    c_res = client.get("/api/alerts", params={"country": "Europe"})
    assert c_res.status_code == 200
    assert all(a["country"] in ("Europe", "European Union") for a in c_res.json()["items"])


def test_auth_custom_feeds_and_settings(client: TestClient) -> None:
    # Unauthenticated feed creation fails
    unauth = client.post("/api/feeds", json={"name": "BTC Only", "query": "BTC"})
    assert unauth.status_code == 401

    su = client.post("/api/auth/signup", json={"email": "analyst@watch.test", "password": "secret123", "name": "Analyst"})
    assert su.status_code == 200
    assert su.json()["user"]["email"] == "analyst@watch.test"

    cf = client.post("/api/feeds", json={"name": "BTC Macro", "query": "BTC OR Fed", "categories": ["Crypto", "Finance"], "min_importance": 70})
    assert cf.status_code == 200
    feed_id = cf.json()["id"]

    feeds = client.get("/api/feeds").json()["items"]
    assert any(f["id"] == feed_id for f in feeds)

    upd = client.put("/api/settings", json={"theme": "light", "uppercase_headlines": False, "highlight_threshold": 90})
    assert upd.status_code == 200
    assert upd.json()["theme"] == "light"
    assert upd.json()["uppercase_headlines"] is False


def test_calendar_releases_liquidations_halving_debt(client: TestClient) -> None:
    cal = client.get("/api/calendar", params={"min_importance": 70, "live_only": "true"})
    assert cal.status_code == 200
    assert len(cal.json()["items"]) >= 3

    cal_eu = client.get("/api/calendar", params={"country": "Europe"})
    assert cal_eu.status_code == 200
    assert all(ev["country"].upper() in ("EUR", "EU", "EUROPE", "EUROPEAN UNION") for ev in cal_eu.json()["items"])

    rel = client.get("/api/releases")
    assert rel.status_code == 200
    assert len(rel.json()["items"]) >= 6

    liq = client.get("/api/liquidations", params={"window": "24h", "group_by": "assets"})
    assert liq.status_code == 200
    ldata = liq.json()
    assert ldata["kpis"]["total_usd"] > 0
    assert len(ldata["by_exchange"]) == 12
    assert len(ldata["heatmap"]) >= 5

    btc = client.get("/api/bitcoin-halving")
    assert btc.status_code == 200
    assert btc.json()["target_block"] == 1050000
    assert len(btc.json()["blocks"]) >= 10

    debt = client.get("/api/us-debt")
    assert debt.status_code == 200
    assert debt.json()["live_debt_usd"] > 40e12
    assert len(debt.json()["reports"]) >= 8

    mp = client.get("/api/market-pulse")
    assert mp.status_code == 200
    assert len(mp.json()["market_tickers"]) >= 4
    assert "value" in mp.json()["fear_greed"]

    dt = client.get("/api/debt-tracker")
    assert dt.status_code == 200
    dt_data = dt.json()
    assert isinstance(dt_data, list)
    assert len(dt_data) <= 15
    for c in dt_data:
        assert "iso3" in c and "name" in c and "flag" in c
        assert "debt_pct_gdp" in c and "risk" in c
        assert c["risk"] in ("critical", "high", "elevated", "moderate", "unknown")

    wsig = client.get("/api/world-signals")
    assert wsig.status_code == 200
    wdata = wsig.json()
    for key in ("polymarket", "earthquakes", "stablecoins", "infra_status"):
        assert key in wdata


def test_websocket_stream(client: TestClient) -> None:
    with client.websocket_connect("/ws/stream") as ws:
        msg = ws.receive_json()
        assert msg["type"] == "connected"
        ws.send_text("ping")
        pong = ws.receive_json()
        assert pong["type"] == "pong"


def test_bearer_auth_webhooks_stripe_and_rate_limit(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    import hashlib
    import hmac
    import json
    import time
    from api.rate_limit import rate_limiter

    rate_limiter.reset()
    su = client.post("/api/auth/signup", json={"email": "pro@watch.test", "password": "secret123", "name": "ProUser"})
    assert su.status_code == 200
    token = su.json()["token"]
    uid = su.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    # Clear cookies to prove Bearer token auth works standalone (cross-origin safe)
    client.cookies.clear()
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["user"]["id"] == uid
    assert me.json()["is_pro"] is False

    # Free user cannot create Pro alert webhooks
    denied = client.post(
        "/api/webhooks",
        json={"name": "Discord", "kind": "discord", "url": "https://discord.com/api/webhooks/1/a", "query": "BTC"},
        headers=headers,
    )
    assert denied.status_code == 403

    # Stripe webhook activates Pro with valid HMAC signature
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret")
    event_bytes = json.dumps({
        "type": "checkout.session.completed",
        "data": {"object": {"client_reference_id": uid, "customer": "cus_test_123"}},
    }).encode("utf-8")
    ts = str(int(time.time()))
    sig = hmac.new(b"whsec_test_secret", f"{ts}.".encode() + event_bytes, hashlib.sha256).hexdigest()
    wh_res = client.post("/api/billing/webhook", content=event_bytes, headers={"stripe-signature": f"t={ts},v1={sig}"})
    assert wh_res.status_code == 200

    me_pro = client.get("/api/auth/me", headers=headers)
    assert me_pro.json()["is_pro"] is True

    # SSRF private IP blocked
    ssrf = client.post(
        "/api/webhooks",
        json={"name": "Local", "kind": "json", "url": "http://127.0.0.1:8000/hook", "query": "BTC"},
        headers=headers,
    )
    assert ssrf.status_code == 400

    # Valid Pro webhook works
    ok_wh = client.post(
        "/api/webhooks",
        json={"name": "Discord BTC", "kind": "discord", "url": "https://discord.com/api/webhooks/1/a", "query": "BTC"},
        headers=headers,
    )
    assert ok_wh.status_code == 200
    wid = ok_wh.json()["id"]
    assert len(client.get("/api/webhooks", headers=headers).json()["items"]) == 1
    assert client.delete(f"/api/webhooks/{wid}", headers=headers).status_code == 200

    # Rate limiter blocks excessive auth attempts
    for _ in range(25):
        r = client.post("/api/auth/login", json={"email": "pro@watch.test", "password": "wrong"})
        if r.status_code == 429:
            break
    else:
        pytest.fail("Expected 429 rate limit on repeated login attempts")
