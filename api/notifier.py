"""Pro webhook dispatcher with SSRF protection for Discord, Slack, and JSON webhooks."""

from __future__ import annotations

import ipaddress
import socket
from typing import Any
from urllib.parse import urlparse

import httpx

from api.db import get_conn
from api.query_parser import matches_query


def validate_webhook_url(url: str) -> str:
    """Validate that a webhook URL is public HTTPS (or HTTP for non-private hosts) and not SSRF."""
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"https", "http"}:
        raise ValueError("Webhook URL must use http or https")
    if not parsed.hostname:
        raise ValueError("Webhook URL is missing a hostname")
    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "::1"} or host.endswith(".local"):
        raise ValueError("Private or localhost webhook URLs are not allowed")
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ValueError("Private IP webhook URLs are not allowed")
    except ValueError as exc:
        if "not allowed" in str(exc):
            raise
        # Hostname, resolve DNS best-effort to block internal IPs
        try:
            for info in socket.getaddrinfo(host, None):
                addr = info[4][0]
                ip = ipaddress.ip_address(addr)
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                    raise ValueError("Webhook hostname resolves to a private IP")
        except socket.gaierror:
            pass
    return url.strip()


async def dispatch_alert_webhooks(alert: dict[str, Any]) -> int:
    """Send matching alert to all active Pro user webhooks. Returns count of deliveries attempted."""
    conn = get_conn()
    try:
        rows = conn.execute(
            """
            SELECT w.id, w.url, w.query, w.min_importance, w.kind
            FROM alert_webhooks w
            JOIN users u ON u.id = w.user_id
            WHERE w.enabled = 1 AND u.is_pro = 1
            """
        ).fetchall()
    finally:
        conn.close()

    if not rows:
        return 0

    sent = 0
    async with httpx.AsyncClient(timeout=5.0) as client:
        for row in rows:
            if int(alert.get("importance_overall", 0)) < int(row["min_importance"]):
                continue
            q = (row["query"] or "").strip()
            if q and not matches_query(alert, q):
                continue

            kind = row["kind"]
            title = alert.get("title", "TapePulse Alert")
            source = alert.get("source_name", "TapePulse")
            url = alert.get("source_url", "")
            imp = alert.get("importance_overall", 50)
            asset = alert.get("impact_asset", "Market")
            direction = alert.get("impact_direction", "neutral")

            if kind == "discord":
                payload: dict[str, Any] = {
                    "content": f"**[{source}]** ({imp}/100 • {asset} {direction})\n{title}\n{url}"
                }
            elif kind == "slack":
                payload = {
                    "text": f"*[{source}]* ({imp}/100 • {asset} {direction})\n{title}\n{url}"
                }
            else:
                payload = {"event": "tapepulse.alert", "alert": alert}

            try:
                await client.post(row["url"], json=payload)
                sent += 1
            except Exception:
                pass
    return sent
