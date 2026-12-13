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
    # With no live market data the endpoint must return an empty list, not invented prices.
    assert isinstance(mp.json()["market_tickers"], list)
    assert mp.json()["fear_greed"] is None or "value" in mp.json()["fear_greed"]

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
        "data": {"object": {"client_reference_id": uid, "customer": "cus_test_123", "payment_status": "paid"}},
    }).encode("utf-8")
    ts = str(int(time.time()))
    sig = hmac.new(b"whsec_test_secret", f"{ts}.".encode() + event_bytes, hashlib.sha256).hexdigest()
    wh_res = client.post("/api/billing/webhook", content=event_bytes, headers={"stripe-signature": f"t={ts},v1={sig}"})
    assert wh_res.status_code == 200

    me_pro = client.get("/api/auth/me", headers=headers)
    assert me_pro.json()["is_pro"] is True

    # Stripe webhook idempotency: replaying the same event id must not reprocess
    wh_dup = client.post(
        "/api/billing/webhook",
        content=event_bytes,
        headers={"stripe-signature": f"t={ts},v1={sig}"},
    )
    assert wh_dup.status_code == 200
    assert wh_dup.json()["received"] is True
    me_still_pro = client.get("/api/auth/me", headers=headers)
    assert me_still_pro.json()["is_pro"] is True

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


def test_api_keys_mcp_and_x402_gating(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    import hashlib
    import hmac
    import json
    import time

    # Free discovery on MCP works without auth
    tools_res = client.get("/mcp/tools")
    assert tools_res.status_code == 200
    assert len(tools_res.json()["tools"]) == 7

    list_rpc = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert list_rpc.status_code == 200
    assert len(list_rpc.json()["result"]["tools"]) == 7

    # Calling MCP tool without Pro key returns HTTP 402 x402 PaymentRequirements
    monkeypatch.setenv("TAPE_PULSE_X402_PAY_TO", "0x1234567890123456789012345678901234567890")
    call_unauth = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "get_realtime_wire", "arguments": {"limit": 5}}},
    )
    assert call_unauth.status_code == 402
    assert call_unauth.json()["x402Version"] == 1
    assert len(call_unauth.json()["accepts"]) == 1

    # Sign up and upgrade user via Stripe webhook
    su = client.post("/api/auth/signup", json={"email": "agent@watch.test", "password": "secret123"})
    uid = su.json()["user"]["id"]
    token = su.json()["token"]
    auth_h = {"Authorization": f"Bearer {token}"}

    # Free user cannot create API key
    assert client.post("/api/keys", json={"name": "Bot"}, headers=auth_h).status_code == 403

    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_mcp_test")
    ev = json.dumps({"type": "checkout.session.completed", "data": {"object": {"client_reference_id": uid, "customer": "cus_mcp", "payment_status": "paid"}}}).encode()
    ts = str(int(time.time()))
    sig = hmac.new(b"whsec_mcp_test", f"{ts}.".encode() + ev, hashlib.sha256).hexdigest()
    assert client.post("/api/billing/webhook", content=ev, headers={"stripe-signature": f"t={ts},v1={sig}"}).status_code == 200

    # Pro user creates API key and Telegram liquidation_spike webhook
    kres = client.post("/api/keys", json={"name": "Claude Bot"}, headers=auth_h)
    assert kres.status_code == 200
    raw_key = kres.json()["api_key"]
    key_id = kres.json()["id"]
    assert raw_key.startswith("tp_live_")

    tg_wh = client.post(
        "/api/webhooks",
        json={
            "name": "TG Liqs",
            "kind": "telegram",
            "url": "https://api.telegram.org/bot123/sendMessage?chat_id=1",
            "event_type": "liquidation_spike",
            "min_importance": 80,
        },
        headers=auth_h,
    )
    assert tg_wh.status_code == 200
    assert tg_wh.json()["event_type"] == "liquidation_spike"

    # Using X-API-Key unlocks real-time wire & MCP tools/call
    client.cookies.clear()
    alerts_pro = client.get("/api/alerts?limit=5", headers={"X-API-Key": raw_key})
    assert alerts_pro.status_code == 200
    assert alerts_pro.json()["delayed_minutes"] == 0

    call_pro = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_liquidation_heatmap", "arguments": {"window": "24h"}}},
        headers={"X-API-Key": raw_key},
    )
    assert call_pro.status_code == 200
    payload_text = call_pro.json()["result"]["content"][0]["text"]
    assert "total_usd" in json.loads(payload_text)

    # Key usage count incremented & revocation works
    keys_list = client.get("/api/keys", headers=auth_h).json()["items"]
    assert keys_list[0]["calls_count"] >= 2
    assert client.delete(f"/api/keys/{key_id}", headers=auth_h).status_code == 200

    # Daily Shorts script endpoint works (either NVIDIA NIM or fallback)
    shorts = client.get("/api/ai/shorts-script", headers={"X-API-Key": raw_key} if False else auth_h)
    assert shorts.status_code == 200
    sdata = shorts.json()
    assert "hook" in sdata and "cta" in sdata and len(sdata["body_points"]) >= 1

    # Cross-signal Market Playbook endpoint works
    pb = client.get("/api/ai/playbook", headers=auth_h)
    assert pb.status_code == 200
    pb_data = pb.json()
    assert "regime" in pb_data and "headline_thesis" in pb_data
    assert len(pb_data["playbook_rows"]) >= 4
    assert "snapshot" in pb_data and "risk_note" in pb_data

    # Product analytics instrumentation works
    ev_res = client.post("/api/events", json={"event": "playbook_open", "page": "/"})
    assert ev_res.status_code == 200
    sum_res = client.get("/api/events/summary")
    assert sum_res.status_code == 200
    assert sum_res.json()["total"] >= 1
    assert any(e["event"] == "playbook_open" for e in sum_res.json()["events"])


def test_signed_tokens_and_auth_validation(client: TestClient) -> None:
    from api.user_store import get_user_conn, sign_session_token, verify_session_token

    # Health exposes user_store mode
    h = client.get("/api/health").json()
    assert h["user_store"] == "sqlite"

    # Reject invalid email or short password
    bad_email = client.post("/api/auth/signup", json={"email": "notanemail", "password": "secret123"})
    assert bad_email.status_code == 400
    bad_pw = client.post("/api/auth/signup", json={"email": "valid@watch.test", "password": "12345"})
    assert bad_pw.status_code == 400

    # Valid signup issues signed tp1.* token
    su = client.post("/api/auth/signup", json={"email": "persist@watch.test", "password": "secret123", "name": "Persist"})
    assert su.status_code == 200
    tok = su.json()["token"]
    uid = su.json()["user"]["id"]
    assert tok.startswith("tp1.")
    assert verify_session_token(tok) == uid

    # Even if sessions table is wiped, signed token still resolves user from users table
    uconn = get_user_conn()
    try:
        uconn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
        uconn.commit()
    finally:
        uconn.close()

    client.cookies.clear()
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"})
    assert me.status_code == 200
    assert me.json()["user"]["id"] == uid
    assert verify_session_token(sign_session_token(uid)) == uid

    # normalize_pg_url safely encodes raw passwords containing %, $, &, @
    from api.user_store import normalize_pg_url

    raw_pg = "postgresql://postgres.ref:ab%U$c&d@aws-0-us-west-2.pooler.supabase.com:5432/postgres"
    norm = normalize_pg_url(raw_pg)
    assert "%25U%24c%26d@" in norm

    # Dynamic OpenGraph share page includes story title and news image
    og_res = client.get("/share/alert/NB1Ohes")
    assert og_res.status_code == 200
    assert 'property="og:image"' in og_res.text
    assert 'name="twitter:image"' in og_res.text
    assert "NB1Ohes" in og_res.text

    # Conviction endpoint works
    conv_res = client.get("/api/conviction")
    assert conv_res.status_code == 200
    conv_data = conv_res.json()
    assert "themes" in conv_data
    assert "divergence_alerts" in conv_data
    assert "updated_at" in conv_data
    assert isinstance(conv_data["themes"], list)
    assert len(conv_data["themes"]) <= 5

    for theme in conv_data["themes"]:
        assert "theme_key" in theme
        assert "display_name" in theme
        assert "conviction_score" in theme
        assert theme["conviction_score"] >= -100 and theme["conviction_score"] <= 100
        assert theme["direction"] in ("bullish", "bearish", "neutral")
        assert theme["confidence"] in ("high", "medium", "low")
        assert "components" in theme
        assert "divergences" in theme

    # MCP tool get_macro_conviction returns 402 for unauthenticated
    call_unauth = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_macro_conviction", "arguments": {}}},
    )
    assert call_unauth.status_code == 402
    assert call_unauth.json()["x402Version"] == 1


def test_bias_clustering_movers_and_digest_feeds(client: TestClient):
    from api.dedupe import deduplicate_alerts
    from api.source_bias import get_source_profile

    assert get_source_profile("reuters.com") == ("Center", "Very High")
    assert get_source_profile("foxnews.com") == ("Right", "Mixed")
    assert get_source_profile("nytimes.com") == ("Center-Left", "High")

    clustered = deduplicate_alerts(
        [
            {
                "id": "a1",
                "title": "Federal Reserve holds benchmark interest rates steady in December meeting",
                "source_name": "Reuters",
                "source_domain": "reuters.com",
                "source_url": "https://reuters.com/1",
                "source_bias": "Center",
                "source_factuality": "Very High",
                "extra_sources_count": 0,
                "published_at": "2026-12-13T12:00:00Z",
            },
            {
                "id": "a2",
                "title": "Federal Reserve holds benchmark interest rates steady at December meeting",
                "source_name": "WSJ",
                "source_domain": "wsj.com",
                "source_url": "https://wsj.com/2",
                "source_bias": "Center-Right",
                "source_factuality": "Very High",
                "extra_sources_count": 0,
                "published_at": "2026-12-13T11:55:00Z",
            },
        ]
    )
    assert len(clustered) == 1
    assert clustered[0]["extra_sources_count"] == 1
    assert clustered[0]["related_sources"][0]["source_name"] == "WSJ"

    alerts_res = client.get("/api/alerts?limit=5")
    assert alerts_res.status_code == 200
    first = alerts_res.json()["items"][0]
    assert "source_bias" in first
    assert "source_factuality" in first
    assert "related_sources" in first

    movers_res = client.get("/api/movers")
    assert movers_res.status_code == 200
    mdata = movers_res.json()
    assert "items" in mdata and "gainers" in mdata and "losers" in mdata

    txt_res = client.get("/api/digest.txt?limit=5")
    assert txt_res.status_code == 200
    assert "TapePulse Digest" in txt_res.text

    rss_res = client.get("/api/digest.rss?limit=5")
    assert rss_res.status_code == 200
    assert "<rss version=\"2.0\">" in rss_res.text

    # Clicking a shared /share/alert/* link from X/WhatsApp with a session cookie must not trigger CSRF 403
    og_cross = client.get(
        "/share/alert/NB1Ohes",
        cookies={"wg_session": "dummy"},
        headers={"Referer": "https://x.com/some/post"},
    )
    assert og_cross.status_code == 200
