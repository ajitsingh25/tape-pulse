"""Pro webhook dispatcher with SSRF protection for Discord, Slack, Telegram, and JSON webhooks."""

from __future__ import annotations

from typing import Any

import httpx

from api.db import get_conn
from api.net_safety import validate_public_url
from api.query_parser import matches_query
from api.user_store import get_user_conn


def validate_webhook_url(url: str) -> str:
    """Validate that a webhook URL targets a public host (not SSRF)."""
    return validate_public_url(url)


def format_webhook_payload(kind: str, event_type: str, data: dict[str, Any]) -> dict[str, Any]:
    """Format an alert or algorithmic signal for Discord, Slack, Telegram, or generic JSON."""
    if event_type == "news":
        title = data.get("title", "TapePulse Alert")
        source = data.get("source_name", "TapePulse")
        url = data.get("source_url", "")
        imp = data.get("importance_overall", 50)
        asset = data.get("impact_asset", "Market")
        direction = data.get("impact_direction", "neutral")
        summary_line = f"[{source}] ({imp}/100 • {asset} {direction})\n{title}\n{url}".strip()
    elif event_type == "liquidation_spike":
        symbol = data.get("symbol", "BTC")
        usd = float(data.get("usd_value", 0))
        side = data.get("side", "Long")
        ex = data.get("exchange", "Exchange")
        summary_line = f"[TapePulse Liquidation Signal] {symbol} {side} ${usd:,.0f} on {ex}"
    elif event_type == "conviction_shift":
        theme = data.get("theme_name", "Market")
        old_score = data.get("old_score", 0)
        new_score = data.get("new_score", 0)
        direction = data.get("direction", "neutral")
        summary_line = f"[TapePulse Conviction Shift] {theme}: {old_score} → {new_score} ({direction})"
    else:
        score = data.get("score", 0)
        label = data.get("label", "Elevated")
        summary_line = f"[TapePulse OSINT Risk Signal] Global Risk Index reached {score}/100 ({label})"

    if kind == "discord":
        return {"content": summary_line}
    if kind == "slack":
        return {"text": summary_line}
    if kind == "telegram":
        return {"text": summary_line, "disable_web_page_preview": False}
    return {"event": f"tapepulse.{event_type}", "data": data}


async def send_test_webhook(row: dict[str, Any]) -> tuple[bool, int]:
    """Send a test notification to a single webhook row."""
    sample = {
        "title": "TapePulse Pro Webhook Test: Real-time catalyst pipeline connected.",
        "source_name": "TapePulse",
        "source_url": "https://tape-pulse.vercel.app",
        "importance_overall": 90,
        "impact_asset": "BTC",
        "impact_direction": "bullish",
    }
    payload = format_webhook_payload(row["kind"], "news", sample)
    async with httpx.AsyncClient(timeout=6.0) as client:
        try:
            resp = await client.post(row["url"], json=payload)
        except httpx.HTTPError:
            return (False, 0)
        return (200 <= resp.status_code < 300, resp.status_code)


async def dispatch_alert_webhooks(alert: dict[str, Any]) -> int:
    """Send matching news alert to all active Pro user webhooks."""
    conn = get_user_conn()
    try:
        rows = conn.execute(
            """
            SELECT w.id, w.url, w.query, w.min_importance, w.kind, w.event_type
            FROM alert_webhooks w
            JOIN users u ON u.id = w.user_id
            WHERE w.enabled = 1 AND w.event_type = 'news' AND u.is_pro = 1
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
            if q and not matches_query(q, alert):
                continue
            payload = format_webhook_payload(row["kind"], "news", alert)
            try:
                await client.post(row["url"], json=payload)
                sent += 1
            except Exception:
                pass
    return sent


async def dispatch_signal_webhooks(event_type: str, signal: dict[str, Any], min_score: int = 0) -> int:
    """Send algorithmic signal alerts (liquidation_spike, osint_risk_high) to Pro subscribers."""
    conn = get_user_conn()
    try:
        rows = conn.execute(
            """
            SELECT w.id, w.url, w.min_importance, w.kind
            FROM alert_webhooks w
            JOIN users u ON u.id = w.user_id
            WHERE w.enabled = 1 AND w.event_type = ? AND u.is_pro = 1
            """,
            (event_type,),
        ).fetchall()
    finally:
        conn.close()

    if not rows:
        return 0

    sent = 0
    async with httpx.AsyncClient(timeout=5.0) as client:
        for row in rows:
            if min_score < int(row["min_importance"]):
                continue
            payload = format_webhook_payload(row["kind"], event_type, signal)
            try:
                await client.post(row["url"], json=payload)
                sent += 1
            except Exception:
                pass
    return sent
