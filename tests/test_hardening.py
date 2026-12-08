"""Regression tests for the security hardening pass."""

from __future__ import annotations

import hashlib
import hmac
import json
import socket
import time
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from api.net_safety import validate_public_url


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-hardening.db"))
    monkeypatch.setenv("TAPE_PULSE_DISABLE_BG", "1")
    from api.main import app

    with TestClient(app) as tc:
        yield tc


def test_validate_public_url_rejects_special_use_and_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    # CGNAT (100.64.0.0/10) is not is_private but is not global either.
    with pytest.raises(ValueError):
        validate_public_url("http://100.64.0.1/hook")
    with pytest.raises(ValueError):
        validate_public_url("http://127.0.0.1/hook")

    def private_dns(*_a, **_k):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.5", 0))]

    monkeypatch.setattr(socket, "getaddrinfo", private_dns)
    with pytest.raises(ValueError):
        validate_public_url("https://example.com/x")

    def broken_dns(*_a, **_k):
        raise socket.gaierror("nope")

    monkeypatch.setattr(socket, "getaddrinfo", broken_dns)
    with pytest.raises(ValueError):  # fail closed
        validate_public_url("https://does-not-exist.invalid/x")

    monkeypatch.setattr(
        socket, "getaddrinfo",
        lambda *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0))],
    )
    assert validate_public_url("https://example.com/x") == "https://example.com/x"


def test_cors_allows_only_known_origins(client: TestClient) -> None:
    ok = client.get("/api/health", headers={"Origin": "https://tape-pulse.vercel.app"})
    assert ok.headers.get("access-control-allow-origin") == "https://tape-pulse.vercel.app"

    bad = client.get("/api/health", headers={"Origin": "https://evil.vercel.app"})
    assert bad.headers.get("access-control-allow-origin") is None


def test_client_ip_uses_rightmost_forwarded_address() -> None:
    from api.rate_limit import client_ip

    scope = {
        "type": "http",
        "headers": [(b"x-forwarded-for", b"1.2.3.4, 9.9.9.9")],
        "client": ("127.0.0.1", 1234),
    }
    assert client_ip(Request(scope)) == "9.9.9.9"


def test_mcp_rejects_non_object_json(client: TestClient) -> None:
    res = client.post("/mcp", json=["not", "an", "object"])
    assert res.status_code == 400
    assert res.json()["error"]["code"] == -32600


def test_unpaid_checkout_does_not_grant_pro(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    signup = client.post("/api/auth/signup", json={"email": "unpaid@test.dev", "password": "secret123"})
    uid = signup.json()["user"]["id"]
    token = signup.json()["token"]

    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_unpaid")
    event = json.dumps({
        "type": "checkout.session.completed",
        "data": {"object": {"client_reference_id": uid, "customer": "cus_unpaid", "payment_status": "unpaid"}},
    }).encode()
    ts = str(int(time.time()))
    sig = hmac.new(b"whsec_unpaid", f"{ts}.".encode() + event, hashlib.sha256).hexdigest()
    res = client.post("/api/billing/webhook", content=event, headers={"stripe-signature": f"t={ts},v1={sig}"})
    assert res.status_code == 200

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.json()["is_pro"] is False


def test_alert_detail_hides_fresh_alerts_from_free_users(client: TestClient) -> None:
    from api.db import get_conn

    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO alerts (id, title, category, source_name, source_domain, source_url, published_at)"
            " VALUES ('fresh1', 'Fresh breaking story', 'Finance', 'TEST', 'test.com', 'https://test.com', ?)",
            (datetime.now(timezone.utc).isoformat(),),
        )
        conn.commit()
    finally:
        conn.close()

    assert client.get("/api/alerts/fresh1").status_code == 403


@pytest.mark.asyncio
async def test_ws_broadcast_filters_alerts_for_free_connections() -> None:
    from api.main import ConnectionManager

    sent: list[str] = []

    class FakeWS:
        async def accept(self) -> None:
            return None

        async def send_text(self, payload: str) -> None:
            sent.append(payload)

    mgr = ConnectionManager()
    await mgr.connect(FakeWS(), is_pro=False)  # type: ignore[arg-type]
    await mgr.broadcast({"type": "alert", "data": {"id": "x"}})
    await mgr.broadcast({"type": "liquidation", "data": {"id": "y"}})
    assert len(sent) == 1
    assert "liquidation" in sent[0]


def test_ws_rejects_foreign_origin(client: TestClient) -> None:
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/stream", headers={"origin": "https://evil.example"}):
            pass


def test_ws_accepts_local_origin(client: TestClient) -> None:
    with client.websocket_connect("/ws/stream", headers={"origin": "http://localhost:5177"}) as ws:
        assert ws.receive_json()["type"] == "connected"


def test_in_short_query_does_not_crash(client: TestClient) -> None:
    res = client.get("/api/in-short", params={"q": "market", "limit": 3})
    assert res.status_code == 200


def test_fresh_alert_blocked_in_ai_by_id(client: TestClient) -> None:
    from api.db import get_conn

    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO alerts (id, title, category, source_name, source_domain, source_url, published_at)"
            " VALUES ('freshai', 'Fresh AI leak', 'Finance', 'TEST', 'test.com', 'https://test.com', ?)",
            (datetime.now(timezone.utc).isoformat(),),
        )
        conn.commit()
    finally:
        conn.close()

    assert client.post("/api/ai/translate/freshai").status_code == 403


def test_query_parser_survives_deep_nesting() -> None:
    from api.query_parser import matches_query

    query = "(" * 200 + "x" + ")" * 200
    assert matches_query(query, {"title": "x"}) in (True, False)  # must not raise RecursionError


def test_feed_datetime_parsing() -> None:
    from api.ingestor import _parse_feed_datetime

    rfc = _parse_feed_datetime("Tue, 08 Dec 2026 10:00:00 GMT")
    assert rfc is not None and (rfc.year, rfc.day, rfc.hour) == (2026, 8, 10)
    iso = _parse_feed_datetime("2026-12-08T10:00:00Z")
    assert iso == rfc
    naive = _parse_feed_datetime("08 Dec 2026 10:00:00")
    assert naive is not None and naive.tzinfo is not None
    assert _parse_feed_datetime("not a date") is None


def test_cursor_pagination_returns_new_pages(client: TestClient) -> None:
    su = client.post("/api/auth/signup", json={"email": "cursor@test.dev", "password": "secret123"})
    headers = {"Authorization": f"Bearer {su.json()['token']}"}

    p1 = client.get("/api/alerts", params={"limit": 5}, headers=headers).json()
    assert p1["next_cursor"]
    p2 = client.get("/api/alerts", params={"limit": 5, "cursor": p1["next_cursor"]}, headers=headers).json()
    ids1 = {a["id"] for a in p1["items"]}
    ids2 = {a["id"] for a in p2["items"]}
    assert ids2 and not (ids1 & ids2)

    # Anonymous callers stay capped at their first page.
    client.cookies.clear()
    anon1 = client.get("/api/alerts", params={"limit": 5}).json()
    assert anon1["next_cursor"] is None
    anon2 = client.get("/api/alerts", params={"limit": 5, "cursor": "2026-01-01T00:00:00+00:00|x"}).json()
    assert anon2["items"] == []
