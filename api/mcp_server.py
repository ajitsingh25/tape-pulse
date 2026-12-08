"""Streamable HTTP MCP server for AI agents with Pro API-key and x402 HTTP 402 gating."""

from __future__ import annotations

import asyncio
import json
import os
from typing import Any

from api.ai_service import generate_market_brief, generate_market_playbook
from api.conviction import compute_conviction_scores, flush_conviction_shifts
from api.db import get_conn
from api.query_parser import matches_query

USDC_BASE_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"

MCP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_realtime_wire",
        "description": "Fetch real-time financial & crypto news alerts with boolean query filtering and importance scores.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Optional boolean query (e.g. 'BTC AND ETF', 'filter.source:CNBC')"},
                "category": {"type": "string", "description": "Category filter (All, Finance, Crypto, Stocks, Politics, Tech)"},
                "min_importance": {"type": "integer", "minimum": 0, "maximum": 100, "default": 50},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 15},
            },
        },
    },
    {
        "name": "get_liquidation_heatmap",
        "description": "Get real-time crypto futures liquidation totals and per-exchange/asset breakdown.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "window": {"type": "string", "enum": ["30m", "1h", "4h", "12h", "24h"], "default": "24h"},
            },
        },
    },
    {
        "name": "get_osint_risk_signals",
        "description": "Get live Polymarket prediction odds, global seismic/infra alerts, and stablecoin signals.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_macro_calendar",
        "description": "Get upcoming and released economic calendar events with forecast, previous, and actual prints.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "country": {"type": "string", "default": "All"},
                "min_importance": {"type": "integer", "minimum": 0, "maximum": 100, "default": 60},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20},
            },
        },
    },
    {
        "name": "get_ai_market_brief",
        "description": "Generate an AI-synthesized executive market brief across live TapePulse sources.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "category": {"type": "string", "default": "All"},
                "hours": {"type": "integer", "minimum": 1, "maximum": 168, "default": 24},
            },
        },
    },
    {
        "name": "get_market_playbook",
        "description": "Synthesize live prices, VIX, US10Y, Polymarket odds, calendar catalysts, and liquidations into a cross-signal Market Playbook.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_macro_conviction",
        "description": "Get real-time macro conviction scores per theme with divergence alerts.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]


def x402_payment_requirements(resource_url: str) -> dict[str, Any]:
    """Return standard HTTP 402 x402 PaymentRequirements payload for autonomous agents."""
    pay_to = os.environ.get("TAPE_PULSE_X402_PAY_TO", "").strip()
    payload: dict[str, Any] = {
        "x402Version": 1,
        "error": "Payment or Pro X-API-Key required to execute TapePulse MCP tools.",
        "accepts": [],
    }
    if not pay_to:
        # Without a configured receiving address, advertising payment would
        # send agents to the zero address (burned funds) with no access grant.
        return payload
    payload["accepts"].append(
        {
            "scheme": "exact",
            "network": "eip155:8453",
            "maxAmountRequired": "20000",
            "resource": resource_url,
            "description": "TapePulse real-time market intelligence tool call ($0.02 USDC on Base)",
            "mimeType": "application/json",
            "payTo": pay_to,
            "maxTimeoutSeconds": 60,
            "asset": USDC_BASE_ADDRESS,
            "extra": {"name": "USD Coin", "version": "2"},
        }
    )
    return payload


async def execute_mcp_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
    """Execute a TapePulse MCP tool and return structured JSON content."""
    if name == "get_realtime_wire":
        query = str(args.get("query", "")).strip()
        category = str(args.get("category", "All"))
        min_imp = int(args.get("min_importance", 50))
        limit = max(1, min(50, int(args.get("limit", 15))))
        conn = get_conn()
        try:
            rows = conn.execute(
                "SELECT id, title, category, source_name, source_url, summary, impact_asset, impact_direction, importance_overall, tickers_json, topics_json, country, published_at FROM alerts WHERE importance_overall >= ? ORDER BY published_at DESC LIMIT 200",
                (min_imp,),
            ).fetchall()
        finally:
            conn.close()
        out = []
        for r in rows:
            d = dict(r)
            d["tickers"] = json.loads(d.pop("tickers_json", "[]"))
            d["topics"] = json.loads(d.pop("topics_json", "[]"))
            if category != "All" and d["category"].lower() != category.lower():
                continue
            if query and not matches_query(query, d):
                continue
            out.append(d)
            if len(out) >= limit:
                break
        return {"count": len(out), "items": out}

    if name == "get_liquidation_heatmap":
        from datetime import datetime, timedelta, timezone

        window = str(args.get("window", "24h"))
        mins = {"30m": 30, "1h": 60, "4h": 240, "12h": 720, "24h": 1440}.get(window, 1440)
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=mins)
        conn = get_conn()
        try:
            rows = conn.execute(
                "SELECT symbol, exchange, side, usd_value, occurred_at FROM liquidations WHERE occurred_at >= ? ORDER BY occurred_at DESC",
                (cutoff.isoformat(),),
            ).fetchall()
        finally:
            conn.close()
        total = 0.0
        longs = 0.0
        shorts = 0.0
        by_asset: dict[str, float] = {}
        for r in rows:
            dt = datetime.fromisoformat(r["occurred_at"].replace("Z", "+00:00"))
            if dt < cutoff:
                continue
            val = float(r["usd_value"])
            total += val
            if r["side"] == "Long":
                longs += val
            else:
                shorts += val
            by_asset[r["symbol"]] = by_asset.get(r["symbol"], 0.0) + val
        top_assets = sorted(({"symbol": k, "usd": round(v, 2)} for k, v in by_asset.items()), key=lambda x: x["usd"], reverse=True)[:12]
        return {
            "window": window,
            "total_usd": round(total, 2),
            "longs_usd": round(longs, 2),
            "shorts_usd": round(shorts, 2),
            "top_assets": top_assets,
        }

    if name == "get_osint_risk_signals":
        conn = get_conn()
        try:
            row = conn.execute("SELECT value_json, updated_at FROM kv_state WHERE key = 'world_signals'").fetchone()
        finally:
            conn.close()
        if not row:
            return {"polymarket": [], "earthquakes": [], "stablecoins": [], "infra_status": []}
        data = json.loads(row["value_json"])
        data["updated_at"] = row["updated_at"]
        return data

    if name == "get_macro_calendar":
        country = str(args.get("country", "All"))
        min_imp = int(args.get("min_importance", 60))
        limit = max(1, min(50, int(args.get("limit", 20))))
        conn = get_conn()
        try:
            rows = conn.execute(
                "SELECT id, title, category, country, event_date, event_time, importance, forecast, previous, actual, status FROM economic_events WHERE importance >= ? ORDER BY event_date ASC, event_time ASC LIMIT 100",
                (min_imp,),
            ).fetchall()
        finally:
            conn.close()
        items = [dict(r) for r in rows if country == "All" or r["country"].lower() == country.lower()][:limit]
        return {"count": len(items), "items": items}

    if name == "get_ai_market_brief":
        category = str(args.get("category", "All"))
        hours = int(args.get("hours", 24))
        return await generate_market_brief(category=category, hours=hours)

    if name == "get_market_playbook":
        return await generate_market_playbook()

    if name == "get_macro_conviction":
        # Sync SQLite-heavy computation: keep it off the event loop.
        data = await asyncio.to_thread(compute_conviction_scores)
        await flush_conviction_shifts()
        return data

    raise KeyError(f"Unknown MCP tool: {name}")
