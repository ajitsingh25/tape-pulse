"""FastAPI backend for TapePulse Terminal."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import os
import random
import re
import secrets
import sqlite3
import time
from urllib.parse import quote, urlparse
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from fastapi import Cookie, Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from api.ai_service import (
    analyze_alert,
    answer_followup,
    generate_in_short,
    generate_market_brief,
    generate_market_playbook,
    generate_shorts_script,
    get_perspective,
    translate_alert,
)
from api.conviction import compute_conviction_scores, flush_conviction_shifts
from api.billing import (
    create_checkout_session,
    create_portal_session,
    is_dev_mode,
    is_stripe_configured,
    stripe_config,
    verify_stripe_signature,
)
from api.db import get_conn, get_db_path, init_db
from api.dedupe import deduplicate_alerts
from api.source_bias import get_source_profile
from api.image_enrichment import DEFAULT_IMAGE_REPEAT, normalize_image_url
from api.mcp_server import MCP_TOOLS, execute_mcp_tool, x402_payment_requirements
from api.notifier import send_test_webhook, validate_webhook_url
from api.pulse_30d import fetch_pulse_30d
from api.rate_limit import client_ip, rate_limiter
from api.user_store import get_user_conn, init_user_tables, is_postgres, sign_session_token, verify_session_token
from api.ingestor import (
    RSS_FEEDS,
    fetch_live_calendar,
    recalibrate_recent_alerts,
    fetch_live_macro_bls,
    fetch_live_market_pulse,
    fetch_live_rss,
    fetch_live_world_signals,
    listen_bybit_liquidations,
    listen_okx_liquidations,
)
from api.query_parser import matches_query
from api.seed_data import EXCHANGES, seed_all
from api.stock_images import get_stock_pool, pick_fallback, refresh_stock_images
from api.world_sources import fetch_debt_tracker

SESSION_COOKIE = "wg_session"


class ConnectionManager:
    MAX_CONNECTIONS = 200

    def __init__(self) -> None:
        # socket -> can see real-time alerts (Pro)
        self.active: dict[WebSocket, bool] = {}

    async def connect(self, ws: WebSocket, is_pro: bool = False) -> bool:
        if len(self.active) >= self.MAX_CONNECTIONS:
            await ws.close(code=4429)
            return False
        await ws.accept()
        self.active[ws] = is_pro
        return True

    def disconnect(self, ws: WebSocket) -> None:
        self.active.pop(ws, None)

    async def broadcast(self, message: dict[str, Any]) -> None:
        dead: list[WebSocket] = []
        payload = json.dumps(message)
        is_alert = message.get("type") == "alert"
        for ws, is_pro in list(self.active.items()):
            # Free tier must not see breaking alerts before the 5-minute delay;
            # they still get liquidations and the REST wire.
            if is_alert and not is_pro:
                continue
            try:
                # A slow or hung client must not stall ingestion.
                await asyncio.wait_for(ws.send_text(payload), timeout=2.0)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.active.pop(ws, None)
            try:
                await ws.close()
            except Exception:
                pass


ws_manager = ConnectionManager()
logger = logging.getLogger("tapepulse")


def _touch_heartbeat() -> None:
    """Record that the ingestion loop is alive, for the health endpoint."""
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        conn = get_conn()
        try:
            conn.execute(
                "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('bg_heartbeat', ?, ?)",
                (json.dumps({"tick": now_iso}), now_iso),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("heartbeat write failed")


async def _warm_short_summaries(limit: int = 10) -> None:
    """Pre-generate concise summaries for the newest uncached alerts.

    Runs in the background so /api/alerts stays fast; only real NIM output is
    stored, since fallback text is cheap to recompute.
    """
    if not os.environ.get("NVIDIA_API_KEY", "").strip():
        return
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT a.* FROM alerts a LEFT JOIN short_summaries s ON s.alert_id = a.id "
            "WHERE s.alert_id IS NULL ORDER BY a.published_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    finally:
        conn.close()
    if not rows:
        return
    generated = await generate_in_short([dict(r) for r in rows])
    created = datetime.now(timezone.utc).isoformat()
    conn = get_conn()
    try:
        for aid, gen in generated.items():
            if gen["mode"] == "nvidia-nim":
                conn.execute(
                    "INSERT OR REPLACE INTO short_summaries (alert_id, summary, mode, created_at) VALUES (?,?,?,?)",
                    (aid, gen["summary"], gen["mode"], created),
                )
        conn.commit()
    finally:
        conn.close()


async def _background_loop(stop_event: asyncio.Event) -> None:
    if os.environ.get("TAPE_PULSE_DISABLE_BG") == "1":
        return
    # Phase 1 (fast boot): fetch top 16 Tier-1 feeds + live tickers + calendar + macro releases + world signals in ~2-3s
    fast = await asyncio.gather(
        fetch_live_rss(ws_manager.broadcast, limit_feeds=16, offset_feeds=0),
        fetch_live_market_pulse(),
        fetch_live_calendar(),
        fetch_live_macro_bls(),
        fetch_live_world_signals(),
        return_exceptions=True,
    )
    for outcome in fast:
        if isinstance(outcome, Exception):
            logger.warning("fast boot fetch failed: %r", outcome)
    _touch_heartbeat()

    # Phase 2: backfill next 24 feeds without spiking free-tier RAM/CPU
    initial = await asyncio.gather(
        fetch_live_rss(ws_manager.broadcast, limit_feeds=24, offset_feeds=16),
        return_exceptions=True,
    )
    for outcome in initial:
        if isinstance(outcome, Exception):
            logger.warning("initial background fetch failed: %r", outcome)
    _touch_heartbeat()

    ws_tasks = [
        asyncio.create_task(listen_okx_liquidations(stop_event, ws_manager.broadcast)),
        asyncio.create_task(listen_bybit_liquidations(stop_event, ws_manager.broadcast)),
    ]

    tick = 0
    try:
        while not stop_event.is_set():
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=30.0)
                break
            except asyncio.TimeoutError:
                pass
            tick += 1
            try:
                await fetch_live_market_pulse()
                if tick % 2 == 0:
                    rss_offset = ((tick // 2) % 3) * 28
                    await fetch_live_rss(ws_manager.broadcast, limit_feeds=28, offset_feeds=rss_offset)
                if tick % 4 == 0:
                    await fetch_live_world_signals()
                if tick % 10 == 0:
                    await fetch_live_calendar()
                    await fetch_live_macro_bls()
                    await _warm_short_summaries()
                _touch_heartbeat()
            except Exception:
                logger.exception("background tick failed (tick=%s)", tick)
    finally:
        for wt in ws_tasks:
            wt.cancel()
        await asyncio.gather(*ws_tasks, return_exceptions=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    conn = get_conn()
    try:
        init_db(conn)
        if is_dev_mode() or os.environ.get("TAPE_PULSE_SEED_DEMO") == "1":
            seed_all(conn)
        elif (
            conn.execute("SELECT COUNT(*) FROM economic_events").fetchone()[0] == 0
            or conn.execute("SELECT COUNT(*) FROM live_releases").fetchone()[0] == 0
        ):
            # Ensure calendar & releases never boot empty even if external APIs rate-limit.
            seed_all(conn)
    finally:
        conn.close()
    init_user_tables()
    try:
        recalibrate_recent_alerts()
    except Exception:
        logger.exception("story metadata recalibration failed")
    stop_event = asyncio.Event()
    if os.environ.get("TAPE_PULSE_DISABLE_BG") != "1":
        # Warm stock-image fallbacks without blocking startup; no key means no-op.
        asyncio.create_task(refresh_stock_images())
    task = asyncio.create_task(_background_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        await asyncio.gather(task, return_exceptions=True)


app = FastAPI(title="TapePulse Market Intelligence API", version="2.0.0", lifespan=lifespan)
_cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
# Shared hosting subdomains (*.vercel.app, *.pages.dev, ...) are attacker-controlled,
# so credentialed CORS is limited to explicit origins plus local development.
if "https://tape-pulse.vercel.app" not in _cors_origins:
    _cors_origins.append("https://tape-pulse.vercel.app")

_CORS_ORIGIN_REGEX = r"http://(localhost|127\.0\.0\.1)(:\d+)?"
_cors_origin_re = re.compile(rf"^(?:{_CORS_ORIGIN_REGEX})$")


def _origin_allowed(origin: str) -> bool:
    """Origin allowlist shared by CORS and the WebSocket handshake."""
    return origin in _cors_origins or bool(_cors_origin_re.match(origin))


app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=_CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def cookie_origin_guard(request: Request, call_next):
    """CSRF defense for cookie-authenticated calls.

    The session cookie is SameSite=None (Vercel frontend, Render API), so a
    browser attaches it to cross-site requests. Requests that carry the cookie
    but no Authorization header must come from an allowed origin.
    """
    if (
        not request.url.path.startswith("/share/")
        and request.url.path not in ("/llms.txt", "/sitemap.xml", "/api/digest.rss", "/api/digest.txt")
        and request.cookies.get(SESSION_COOKIE)
        and not request.headers.get("authorization")
    ):
        origin = request.headers.get("origin", "")
        if not origin:
            referer = request.headers.get("referer", "")
            if referer:
                parsed = urlparse(referer)
                origin = f"{parsed.scheme}://{parsed.netloc}"
        if origin and not _origin_allowed(origin):
            return JSONResponse(status_code=403, content={"detail": "Cross-origin request blocked"})
    return await call_next(request)


def _hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000).hex()


def _extract_token(request: Request, wg_session: str | None = Cookie(default=None)) -> str | None:
    api_key = request.headers.get("x-api-key", "").strip()
    if api_key:
        return f"apikey:{api_key}"
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        tok = auth[7:].strip()
        if tok:
            return tok
    return wg_session


def _is_https_request(request: Request) -> bool:
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return proto == "https" or request.url.scheme == "https"


def _set_session_cookie(response: Response, request: Request, token: str) -> None:
    https = _is_https_request(request)
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        secure=https,
        samesite="none" if https else "lax",
        max_age=86400 * 30,
    )


def _is_user_pro(user: dict[str, Any] | None, settings: dict[str, Any]) -> bool:
    if user and user.get("is_pro"):
        return True
    if is_dev_mode() and settings.get("pro_preview"):
        return True
    return False


def _current_user(session_token: str | None) -> dict[str, Any] | None:
    if not session_token:
        return None
    conn = get_user_conn()
    try:
        if session_token.startswith("apikey:"):
            raw_key = session_token[7:]
            key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
            row = conn.execute(
                """
                SELECT u.id, u.email, u.name, u.is_pro, u.stripe_customer_id, u.subscription_status, u.created_at, k.id AS api_key_id
                FROM api_keys k
                JOIN users u ON u.id = k.user_id
                WHERE k.key_hash = ?
                """,
                (key_hash,),
            ).fetchone()
            if not row:
                return None
            conn.execute(
                "UPDATE api_keys SET calls_count = calls_count + 1, last_used_at = ? WHERE id = ?",
                (datetime.now(timezone.utc).isoformat(), row["api_key_id"]),
            )
            conn.commit()
            d = dict(row)
            d.pop("api_key_id", None)
            d["is_pro"] = bool(d["is_pro"])
            return d

        row = conn.execute(
            """
            SELECT u.id, u.email, u.name, u.is_pro, u.stripe_customer_id, u.subscription_status, u.created_at,
                   s.created_at AS session_created
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (session_token,),
        ).fetchone()
        if not row:
            signed_uid = verify_session_token(session_token)
            if not signed_uid:
                return None
            urow = conn.execute(
                "SELECT id, email, name, is_pro, stripe_customer_id, subscription_status, created_at FROM users WHERE id = ?",
                (signed_uid,),
            ).fetchone()
            if not urow:
                return None
            d = dict(urow)
            d["is_pro"] = bool(d["is_pro"])
            return d
        d = dict(row)
        session_created = d.pop("session_created", "")
        if session_created:
            created = datetime.fromisoformat(str(session_created).replace("Z", "+00:00"))
            if datetime.now(timezone.utc) - created > timedelta(days=30):
                conn.execute("DELETE FROM sessions WHERE token = ?", (session_token,))
                conn.commit()
                return None
        d["is_pro"] = bool(d["is_pro"])
        return d
    finally:
        conn.close()


def _get_settings(user_id: str) -> dict[str, Any]:
    conn = get_user_conn()
    try:
        row = conn.execute("SELECT * FROM user_settings WHERE user_id = ?", (user_id,)).fetchone()
        if not row:
            return {
                "uppercase_headlines": True,
                "compact_view": False,
                "grouped_alerts": True,
                "clock_times": False,
                "show_share": True,
                "highlight_threshold": 88,
                "theme": "dark",
                "pro_preview": False,
                "visible_tabs": ["All", "Finance", "Crypto", "Stocks", "Politics", "Tech"],
            }
        d = dict(row)
        return {
            "uppercase_headlines": bool(d["uppercase_headlines"]),
            "compact_view": bool(d["compact_view"]),
            "grouped_alerts": bool(d["grouped_alerts"]),
            "clock_times": bool(d["clock_times"]),
            "show_share": bool(d["show_share"]),
            "highlight_threshold": int(d["highlight_threshold"]),
            "theme": d["theme"],
            "pro_preview": bool(d["pro_preview"]),
            "visible_tabs": json.loads(d["visible_tabs_json"]),
        }
    finally:
        conn.close()


def _format_alert(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["tickers"] = json.loads(d.pop("tickers_json", "[]") or "[]")
    d["topics"] = json.loads(d.pop("topics_json", "[]") or "[]")
    d["is_breaking"] = bool(d.get("is_breaking", 0))
    # Some feeds double-encode ampersands in image URLs; normalize on read.
    d["image_url"] = normalize_image_url(d.get("image_url") or "")
    bias, factuality = get_source_profile(str(d.get("source_domain") or ""), str(d.get("category") or ""))
    d["source_bias"] = bias
    d["source_factuality"] = factuality
    d.setdefault("related_sources", [])
    return d


def _attach_stock_fallback(
    item: dict[str, Any],
    pool: dict[str, list[dict[str, Any]]],
    used: set[str] | None = None,
) -> None:
    """Attach a labeled stock-image fallback for when the article image is absent or fails.

    Always attached (even when image_url exists): many publishers block hotlinking,
    so the frontend needs a fallback for broken URLs too, not just missing ones. The
    article image still wins whenever it loads. ``used`` keeps a page duplicate-free.
    """
    fallback = pick_fallback(item["category"], item["id"], pool, used)
    if not fallback:
        return
    item["fallback_image_url"] = fallback["url"]
    item["fallback_image_credit"] = f"Photo by {fallback['photographer']} on Pexels"
    item["fallback_image_color"] = fallback["avg_color"]


class AuthRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=4, max_length=128)
    name: str | None = Field(default=None, max_length=80)


class SettingsPayload(BaseModel):
    uppercase_headlines: bool | None = None
    compact_view: bool | None = None
    grouped_alerts: bool | None = None
    clock_times: bool | None = None
    show_share: bool | None = None
    highlight_threshold: int | None = Field(default=None, ge=0, le=100)
    theme: str | None = Field(default=None, pattern="^(dark|light)$")
    pro_preview: bool | None = None
    visible_tabs: list[str] | None = None


class FeedPayload(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    query: str = ""
    categories: list[str] = Field(default_factory=list)
    min_importance: int = Field(default=50, ge=0, le=100)


class ProTogglePayload(BaseModel):
    enabled: bool = True


class ProductEventPayload(BaseModel):
    event: str = Field(min_length=1, max_length=60)
    page: str = Field(default="/", max_length=100)
    meta: dict[str, Any] = Field(default_factory=dict)


@app.post("/api/events")
def track_product_event(
    body: ProductEventPayload,
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, bool]:
    """Record a lightweight product activation/usage event."""
    rate_limiter.check(f"evt:{client_ip(request)}", limit=60, window_seconds=60)
    user = _current_user(session_token)
    uid = user["id"] if user else "anon"
    eid = "evt_" + secrets.token_hex(6)
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_user_conn()
    try:
        conn.execute(
            "INSERT INTO product_events (id, event, page, user_id, meta_json, created_at) VALUES (?,?,?,?,?,?)",
            (eid, body.event.strip(), body.page.strip(), uid, json.dumps(body.meta), now_iso),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@app.get("/api/events/summary")
def product_events_summary() -> dict[str, Any]:
    """Return 7-day product event counts for activation & feature usage measurement."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    conn = get_user_conn()
    try:
        rows = conn.execute(
            "SELECT event, COUNT(*) AS count FROM product_events WHERE created_at >= ? GROUP BY event ORDER BY count DESC",
            (cutoff,),
        ).fetchall()
        total = sum(int(r["count"]) for r in rows)
        return {"days": 7, "total": total, "events": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.get("/api/health")
def health() -> dict[str, Any]:
    conn = get_conn()
    try:
        alerts_count = conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
        liq_count = conn.execute("SELECT COUNT(*) FROM liquidations").fetchone()[0]
        cal_count = conn.execute("SELECT COUNT(*) FROM economic_events").fetchone()[0]
        hb_row = conn.execute("SELECT value_json FROM kv_state WHERE key = 'bg_heartbeat'").fetchone()
        db_path = str(get_db_path())
        stock_pool = get_stock_pool()

        if os.environ.get("TAPE_PULSE_DISABLE_BG") == "1":
            background: Any = "disabled"
        elif hb_row:
            last_tick = datetime.fromisoformat(json.loads(hb_row["value_json"])["tick"])
            background = round((datetime.now(timezone.utc) - last_tick).total_seconds())
        else:
            background = "starting"

        return {
            "status": "ok",
            "alerts": alerts_count,
            "liquidations": liq_count,
            "calendar_events": cal_count,
            "rss_feeds": len(RSS_FEEDS),
            "background_tick_age_s": background,
            "stripe_configured": is_stripe_configured(),
            "dev_mode": is_dev_mode(),
            "user_store": "postgres" if is_postgres() else "sqlite",
            "persistence_mode": "postgres_user_store" if is_postgres() else ("configured_path" if os.environ.get("TAPE_PULSE_DB_PATH") else "local_sqlite"),
            "db_path": db_path if is_dev_mode() else "redacted",
            "pexels_configured": bool(os.environ.get("PEXELS_API_KEY", "").strip()),
            "stock_images": {category: len(items) for category, items in stock_pool.items()},
        }
    finally:
        conn.close()


@app.get("/api/market-pulse")
def market_pulse(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "public, max-age=15, stale-while-revalidate=45"
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT key, value_json, updated_at FROM kv_state WHERE key IN ('market_tickers','fear_greed','btc_diff')"
        ).fetchall()
    finally:
        conn.close()
    data: dict[str, Any] = {}
    updated_at = ""
    for r in rows:
        data[r["key"]] = json.loads(r["value_json"])
        updated_at = max(updated_at, str(r["updated_at"] or ""))
    # No invented defaults: an empty DB means "no data yet", never fake prices.
    data.setdefault("market_tickers", [])
    data.setdefault("fear_greed", None)
    data["updated_at"] = updated_at or None
    data["source"] = "Binance · Yahoo Finance"
    return data


_QUOTE_CACHE: dict[str, tuple[float, dict[str, float] | None]] = {}
_QUOTE_TTL = 60.0
_SYMBOL_RE = re.compile(r"^[A-Z0-9.\-]{1,12}$")
_QUOTE_ALIASES = {
    "BTC": "BTC-USD",
    "ETH": "ETH-USD",
    "SOL": "SOL-USD",
    "XRP": "XRP-USD",
    "DOGE": "DOGE-USD",
    "ADA": "ADA-USD",
    "AVAX": "AVAX-USD",
    "LINK": "LINK-USD",
    "SUI": "SUI-USD",
    "SPY": "SPY",
    "QQQ": "QQQ",
    "DIA": "DIA",
    "IWM": "IWM",
    "VIX": "^VIX",
    "DXY": "DX-Y.NYB",
    "US10Y": "^TNX",
    "BRK-B": "BRK-B",
}


async def _fetch_quote(client: httpx.AsyncClient, symbol: str) -> dict[str, float] | None:
    yahoo_symbol = _QUOTE_ALIASES.get(symbol, symbol)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(yahoo_symbol)}?range=1d&interval=1d"
    try:
        resp = await client.get(url)
        if resp.status_code != 200:
            return None
        result = (resp.json().get("chart") or {}).get("result") or []
        if not result:
            return None
        meta = result[0].get("meta") or {}
        price = meta.get("regularMarketPrice")
        prev = meta.get("chartPreviousClose") or meta.get("previousClose")
        if price is None or not prev:
            return None
        return {
            "price": round(float(price), 4),
            "change_pct": round((float(price) - float(prev)) / float(prev) * 100, 2),
        }
    except Exception:
        return None


@app.get("/api/quotes")
async def get_quotes(
    request: Request,
    response: Response,
    symbols: str = Query(default="", max_length=200),
) -> dict[str, Any]:
    """Batch quote lookup for ticker chips. Cached 60s per symbol."""
    rate_limiter.check(f"quotes:{client_ip(request)}", limit=30, window_seconds=60)
    requested: list[str] = []
    for raw in symbols.split(","):
        sym = raw.strip().upper()
        if sym and _SYMBOL_RE.match(sym) and sym not in requested:
            requested.append(sym)
    requested = requested[:12]
    now = time.time()
    missing = [
        s for s in requested if s not in _QUOTE_CACHE or now - _QUOTE_CACHE[s][0] > _QUOTE_TTL
    ]
    if missing:
        async with httpx.AsyncClient(
            timeout=5.0,
            headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) TapePulse/2.0"},
        ) as client:
            fetched = await asyncio.gather(*[_fetch_quote(client, s) for s in missing])
        for sym, quote_data in zip(missing, fetched):
            _QUOTE_CACHE[sym] = (now, quote_data)
        if len(_QUOTE_CACHE) > 500:
            for sym in [k for k, (ts, _) in _QUOTE_CACHE.items() if now - ts > _QUOTE_TTL]:
                del _QUOTE_CACHE[sym]
    quotes = {
        s: _QUOTE_CACHE[s][1]
        for s in requested
        if _QUOTE_CACHE.get(s) and _QUOTE_CACHE[s][1]
    }
    response.headers["Cache-Control"] = "public, max-age=30"
    return {
        "quotes": quotes,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "source": "Yahoo Finance",
    }


@app.get("/api/world-signals")
def world_signals(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60"
    conn = get_conn()
    try:
        row = conn.execute("SELECT value_json FROM kv_state WHERE key = 'world_signals'").fetchone()
    finally:
        conn.close()
    if row:
        return json.loads(row["value_json"])
    return {
        "polymarket": [],
        "earthquakes": [],
        "stablecoins": [],
        "infra_status": [],
        "macro_tickers": [],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


_MOVER_ALIASES: dict[str, tuple[str, ...]] = {
    "BTC": ("btc", "bitcoin"),
    "ETH": ("eth", "ethereum"),
    "SOL": ("sol", "solana"),
    "XRP": ("xrp", "ripple"),
    "DOGE": ("doge", "dogecoin"),
    "SUI": ("sui",),
    "AVAX": ("avax", "avalanche"),
    "LINK": ("link", "chainlink"),
    "S&P500": ("s&p", "spy", "wall street", "stocks"),
    "NASDAQ": ("nasdaq", "qqq", "tech", "nvda"),
    "GOLD": ("gold", "xau", "bullion"),
    "WTI OIL": ("oil", "wti", "brent", "crude", "opec"),
    "US10Y": ("yield", "treasury", "fed", "fomc", "rates"),
    "VIX": ("vix", "volatility", "selloff"),
    "DXY": ("dollar", "dxy", "fx"),
    "EUR/USD": ("eur", "ecb", "euro"),
}


@app.get("/api/movers")
def get_movers(
    response: Response,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return live crypto and macro movers cross-linked to recent news catalysts."""
    user = _current_user(session_token)
    is_pro = bool(user and user.get("plan") == "pro")
    response.headers["Cache-Control"] = "public, max-age=15, stale-while-revalidate=30"
    conn = get_conn()
    try:
        mp_row = conn.execute("SELECT value_json FROM kv_state WHERE key = 'market_tickers'").fetchone()
        ws_row = conn.execute("SELECT value_json FROM kv_state WHERE key = 'world_signals'").fetchone()
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        if is_pro:
            recent_alerts = conn.execute(
                "SELECT id, title, source_name, tickers_json, published_at, importance_overall FROM alerts ORDER BY published_at DESC LIMIT 80"
            ).fetchall()
        else:
            recent_alerts = conn.execute(
                "SELECT id, title, source_name, tickers_json, published_at, importance_overall FROM alerts WHERE published_at <= ? ORDER BY published_at DESC LIMIT 80",
                (cutoff,),
            ).fetchall()
    finally:
        conn.close()

    tickers: list[dict[str, Any]] = []
    if mp_row:
        tickers.extend(json.loads(mp_row["value_json"]))
    if ws_row:
        ws_data = json.loads(ws_row["value_json"])
        tickers.extend(ws_data.get("macro_tickers") or [])

    parsed_alerts = [
        {
            "id": r["id"],
            "title": r["title"],
            "source_name": r["source_name"],
            "published_at": r["published_at"],
            "search_blob": f"{r['title']} {r['tickers_json']}".lower(),
        }
        for r in recent_alerts
    ]

    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for t in tickers:
        sym = str(t.get("symbol") or "").strip()
        if not sym or sym in seen:
            continue
        seen.add(sym)
        aliases = _MOVER_ALIASES.get(sym.upper(), (sym.lower(),))
        catalyst = None
        for a in parsed_alerts:
            if any(al in a["search_blob"] for al in aliases):
                catalyst = {
                    "id": a["id"],
                    "title": a["title"],
                    "source_name": a["source_name"],
                    "published_at": a["published_at"],
                }
                break
        items.append(
            {
                "symbol": sym,
                "price": float(t.get("price") or 0.0),
                "change_pct": float(t.get("change_pct") or 0.0),
                "quote_vol": float(t.get("quote_vol") or 0.0),
                "catalyst": catalyst,
            }
        )

    items.sort(key=lambda x: abs(x["change_pct"]), reverse=True)
    return {
        "items": items,
        "gainers": [x for x in items if x["change_pct"] > 0][:5],
        "losers": [x for x in items if x["change_pct"] < 0][:5],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/api/auth/signup")
def signup(body: AuthRequest, request: Request, response: Response) -> dict[str, Any]:
    rate_limiter.check(f"auth:signup:{client_ip(request)}", limit=15, window_seconds=60)
    email = body.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    name = (body.name or email.split("@")[0]).strip() or "Trader"
    conn = get_user_conn()
    try:
        if conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Email already registered")
        uid = "usr_" + secrets.token_hex(6)
        salt = secrets.token_hex(16)
        pw_hash = _hash_password(body.password, salt)
        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "INSERT INTO users (id, email, name, password_hash, salt, is_pro, subscription_status, created_at) VALUES (?,?,?,?,?,0,'free',?)",
            (uid, email, name, pw_hash, salt, now_iso),
        )
        token = sign_session_token(uid)
        conn.execute("INSERT INTO sessions (token, user_id, created_at) VALUES (?,?,?)", (token, uid, now_iso))
        conn.commit()
    except HTTPException:
        raise
    except Exception as exc:
        if "unique" in str(exc).lower() or isinstance(exc, sqlite3.IntegrityError):
            raise HTTPException(status_code=409, detail="Email already registered") from exc
        raise
    finally:
        conn.close()
    _set_session_cookie(response, request, token)
    return {"user": {"id": uid, "email": email, "name": name, "is_pro": False, "subscription_status": "free"}, "token": token}


@app.post("/api/auth/login")
def login(body: AuthRequest, request: Request, response: Response) -> dict[str, Any]:
    rate_limiter.check(f"auth:login:{client_ip(request)}", limit=20, window_seconds=60)
    email = body.email.strip().lower()
    conn = get_user_conn()
    try:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not hmac.compare_digest(_hash_password(body.password, row["salt"]), row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        token = sign_session_token(row["id"])
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at) VALUES (?,?,?)",
            (token, row["id"], datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
        user_out = {
            "id": row["id"],
            "email": row["email"],
            "name": row["name"],
            "is_pro": bool(row["is_pro"]),
            "subscription_status": row.get("subscription_status", "free") if isinstance(row, dict) else (row["subscription_status"] if "subscription_status" in row.keys() else "free"),
        }
    finally:
        conn.close()
    _set_session_cookie(response, request, token)
    return {"user": user_out, "token": token}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, session_token: str | None = Depends(_extract_token)) -> dict[str, bool]:
    if session_token:
        conn = get_user_conn()
        try:
            conn.execute("DELETE FROM sessions WHERE token = ?", (session_token,))
            conn.commit()
        finally:
            conn.close()
    https = _is_https_request(request)
    response.delete_cookie(SESSION_COOKIE, secure=https, samesite="none" if https else "lax")
    return {"ok": True}


@app.get("/api/auth/me")
def me(response: Response, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    # User-specific: never let a shared cache store it.
    response.headers["Cache-Control"] = "private, no-store"
    user = _current_user(session_token)
    uid = user["id"] if user else "anon"
    settings = _get_settings(uid)
    return {"user": user, "settings": settings, "is_pro": _is_user_pro(user, settings)}


@app.post("/api/auth/upgrade-pro")
def upgrade_pro(body: ProTogglePayload, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    if not is_dev_mode():
        raise HTTPException(
            status_code=403,
            detail="Direct Pro toggle is disabled in production. Use Stripe Checkout.",
        )
    user = _current_user(session_token)
    conn = get_user_conn()
    try:
        if user:
            conn.execute("UPDATE users SET is_pro = ? WHERE id = ?", (1 if body.enabled else 0, user["id"]))
            uid = user["id"]
        else:
            uid = "anon"
        conn.execute("INSERT INTO user_settings (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING", (uid,))
        conn.execute("UPDATE user_settings SET pro_preview = ? WHERE user_id = ?", (1 if body.enabled else 0, uid))
        conn.commit()
    finally:
        conn.close()
    return {"is_pro": body.enabled, "settings": _get_settings(uid)}


class CheckoutRequest(BaseModel):
    interval: str = Field(default="yearly", pattern="^(monthly|yearly)$")
    success_url: str | None = None
    cancel_url: str | None = None


@app.get("/api/billing/status")
def billing_status(session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    uid = user["id"] if user else "anon"
    settings = _get_settings(uid)
    return {
        "stripe_configured": is_stripe_configured(),
        "dev_mode": is_dev_mode(),
        "is_pro": _is_user_pro(user, settings),
        "subscription_status": user.get("subscription_status", "free") if user else "free",
    }


@app.post("/api/billing/checkout")
async def billing_checkout(
    body: CheckoutRequest,
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Log in or sign up before upgrading to Pro")
    if not is_stripe_configured():
        raise HTTPException(status_code=503, detail="Stripe billing is not configured yet on this server")
    origin = request.headers.get("origin") or ""
    if not _origin_allowed(origin):
        # Never bounce a paying user to an attacker-supplied origin.
        origin = os.environ.get("FRONTEND_ORIGIN", "https://tape-pulse.vercel.app").rstrip("/")
    success_url = body.success_url or f"{origin}/?billing=success"
    cancel_url = body.cancel_url or f"{origin}/?billing=cancelled"
    session = await create_checkout_session(
        user_id=user["id"],
        email=user["email"],
        customer_id=user.get("stripe_customer_id", ""),
        interval=body.interval,
        success_url=success_url,
        cancel_url=cancel_url,
    )
    return {"checkout_url": session.get("url"), "session_id": session.get("id")}


@app.post("/api/billing/portal")
async def billing_portal(
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    if not user.get("stripe_customer_id"):
        raise HTTPException(status_code=400, detail="No active Stripe customer record found")
    origin = request.headers.get("origin") or ""
    if not _origin_allowed(origin):
        # Never bounce a paying user to an attacker-supplied origin.
        origin = os.environ.get("FRONTEND_ORIGIN", "https://tape-pulse.vercel.app").rstrip("/")
    session = await create_portal_session(customer_id=user["stripe_customer_id"], return_url=f"{origin}/")
    return {"portal_url": session.get("url")}


@app.post("/api/billing/webhook")
async def billing_webhook(request: Request) -> dict[str, bool]:
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")
    secret = stripe_config()["webhook_secret"]
    if not verify_stripe_signature(payload, sig, secret):
        raise HTTPException(status_code=400, detail="Invalid Stripe signature")
    event = json.loads(payload.decode("utf-8"))
    etype = event.get("type", "")
    event_id = event.get("id")
    obj = event.get("data", {}).get("object", {})
    conn = get_conn()
    uconn = get_user_conn()
    try:
        # Idempotency: claim the event id atomically before processing it.
        if event_id:
            claimed = conn.execute(
                "INSERT OR IGNORE INTO stripe_events (id, type, created_at) VALUES (?,?,?)",
                (event_id, etype, datetime.now(timezone.utc).isoformat()),
            )
            if claimed.rowcount == 0:
                conn.commit()
                return {"received": True}
        if etype in {"checkout.session.completed", "checkout.session.async_payment_succeeded"}:
            uid = obj.get("client_reference_id") or obj.get("metadata", {}).get("user_id")
            cust_id = obj.get("customer") or ""
            paid = obj.get("payment_status") in {"paid", "no_payment_required"}
            if uid and cust_id:
                uconn.execute(
                    "UPDATE users SET stripe_customer_id = ? WHERE id = ? AND stripe_customer_id = ''",
                    (cust_id, uid),
                )
            if uid and paid:
                uconn.execute(
                    "UPDATE users SET is_pro = 1, stripe_customer_id = ?, subscription_status = 'active' WHERE id = ?",
                    (cust_id, uid),
                )
        elif etype in {"customer.subscription.updated", "customer.subscription.deleted"}:
            cust_id = obj.get("customer") or ""
            status = obj.get("status") or ("canceled" if etype.endswith("deleted") else "active")
            active = 1 if status in {"active", "trialing"} else 0
            if cust_id:
                uconn.execute(
                    "UPDATE users SET is_pro = ?, subscription_status = ? WHERE stripe_customer_id = ?",
                    (active, status, cust_id),
                )
        uconn.commit()
        conn.commit()
    finally:
        uconn.close()
        conn.close()
    return {"received": True}


@app.get("/api/settings")
def get_settings(session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    return _get_settings(user["id"] if user else "anon")


@app.put("/api/settings")
def update_settings(payload: SettingsPayload, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    uid = user["id"] if user else "anon"
    current = _get_settings(uid)
    merged = {
        "uppercase_headlines": payload.uppercase_headlines if payload.uppercase_headlines is not None else current["uppercase_headlines"],
        "compact_view": payload.compact_view if payload.compact_view is not None else current["compact_view"],
        "grouped_alerts": payload.grouped_alerts if payload.grouped_alerts is not None else current["grouped_alerts"],
        "clock_times": payload.clock_times if payload.clock_times is not None else current["clock_times"],
        "show_share": payload.show_share if payload.show_share is not None else current["show_share"],
        "highlight_threshold": payload.highlight_threshold if payload.highlight_threshold is not None else current["highlight_threshold"],
        "theme": payload.theme if payload.theme is not None else current["theme"],
        "pro_preview": (payload.pro_preview if (is_dev_mode() and payload.pro_preview is not None) else current["pro_preview"]),
        "visible_tabs": payload.visible_tabs if payload.visible_tabs is not None else current["visible_tabs"],
    }
    conn = get_user_conn()
    try:
        conn.execute(
            """
            INSERT INTO user_settings (
                user_id, uppercase_headlines, compact_view, grouped_alerts,
                clock_times, show_share, highlight_threshold, theme, pro_preview, visible_tabs_json
            ) VALUES (?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT (user_id) DO UPDATE SET
                uppercase_headlines = excluded.uppercase_headlines,
                compact_view = excluded.compact_view,
                grouped_alerts = excluded.grouped_alerts,
                clock_times = excluded.clock_times,
                show_share = excluded.show_share,
                highlight_threshold = excluded.highlight_threshold,
                theme = excluded.theme,
                pro_preview = excluded.pro_preview,
                visible_tabs_json = excluded.visible_tabs_json
            """,
            (
                uid,
                int(merged["uppercase_headlines"]),
                int(merged["compact_view"]),
                int(merged["grouped_alerts"]),
                int(merged["clock_times"]),
                int(merged["show_share"]),
                int(merged["highlight_threshold"]),
                merged["theme"],
                int(merged["pro_preview"]),
                json.dumps(merged["visible_tabs"]),
            ),
        )
        conn.commit()
    finally:
        conn.close()
    return merged


@app.get("/api/feeds")
def list_feeds(session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        return {"items": []}
    conn = get_user_conn()
    try:
        rows = conn.execute("SELECT * FROM custom_feeds WHERE user_id = ? ORDER BY created_at DESC", (user["id"],)).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["categories"] = json.loads(d.pop("categories_json", "[]"))
            items.append(d)
        return {"items": items}
    finally:
        conn.close()


@app.post("/api/feeds")
def create_feed(body: FeedPayload, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Log in or sign up to create custom feeds")
    fid = "feed_" + secrets.token_hex(4)
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_user_conn()
    try:
        conn.execute(
            "INSERT INTO custom_feeds (id, user_id, name, query, categories_json, min_importance, created_at) VALUES (?,?,?,?,?,?,?)",
            (fid, user["id"], body.name.strip(), body.query.strip(), json.dumps(body.categories), body.min_importance, now_iso),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": fid, "name": body.name.strip(), "query": body.query.strip(), "categories": body.categories, "min_importance": body.min_importance}


@app.delete("/api/feeds/{feed_id}")
def delete_feed(feed_id: str, session_token: str | None = Depends(_extract_token)) -> dict[str, bool]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    conn = get_user_conn()
    try:
        conn.execute("DELETE FROM custom_feeds WHERE id = ? AND user_id = ?", (feed_id, user["id"]))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


class WebhookPayload(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    kind: str = Field(default="discord", pattern="^(discord|slack|telegram|json)$")
    url: str = Field(min_length=8, max_length=500)
    query: str = Field(default="", max_length=200)
    min_importance: int = Field(default=75, ge=0, le=100)
    event_type: str = Field(default="news", pattern="^(news|liquidation_spike|osint_risk_high|conviction_shift)$")


@app.get("/api/webhooks")
def list_webhooks(session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        return {"items": []}
    conn = get_user_conn()
    try:
        rows = conn.execute(
            "SELECT id, name, kind, url, query, min_importance, event_type, enabled, created_at FROM alert_webhooks WHERE user_id = ? ORDER BY created_at DESC",
            (user["id"],),
        ).fetchall()
        items = [dict(r) for r in rows]
        for item in items:
            item["enabled"] = bool(item["enabled"])
        return {"items": items}
    finally:
        conn.close()


@app.post("/api/webhooks")
def create_webhook(body: WebhookPayload, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Log in or sign up to create alert webhooks")
    settings = _get_settings(user["id"])
    if not _is_user_pro(user, settings):
        raise HTTPException(status_code=403, detail="Real-time Discord, Slack, Telegram, and JSON alert webhooks require TapePulse Pro")
    try:
        safe_url = validate_webhook_url(body.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    wid = "wh_" + secrets.token_hex(4)
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_user_conn()
    try:
        conn.execute(
            "INSERT INTO alert_webhooks (id, user_id, name, kind, url, query, min_importance, event_type, enabled, created_at) VALUES (?,?,?,?,?,?,?,?,1,?)",
            (wid, user["id"], body.name.strip(), body.kind, safe_url, body.query.strip(), body.min_importance, body.event_type, now_iso),
        )
        conn.commit()
    finally:
        conn.close()
    return {
        "id": wid,
        "name": body.name.strip(),
        "kind": body.kind,
        "url": safe_url,
        "query": body.query.strip(),
        "min_importance": body.min_importance,
        "event_type": body.event_type,
        "enabled": True,
        "created_at": now_iso,
    }


@app.post("/api/webhooks/{webhook_id}/test")
async def test_webhook(webhook_id: str, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    settings = _get_settings(user["id"])
    if not _is_user_pro(user, settings):
        raise HTTPException(status_code=403, detail="Webhook testing requires TapePulse Pro")
    conn = get_user_conn()
    try:
        row = conn.execute(
            "SELECT id, kind, url FROM alert_webhooks WHERE id = ? AND user_id = ?",
            (webhook_id, user["id"]),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Webhook not found")
    ok, status_code = await send_test_webhook(dict(row))
    return {"ok": ok, "status_code": status_code}


@app.delete("/api/webhooks/{webhook_id}")
def delete_webhook(webhook_id: str, session_token: str | None = Depends(_extract_token)) -> dict[str, bool]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    conn = get_user_conn()
    try:
        conn.execute("DELETE FROM alert_webhooks WHERE id = ? AND user_id = ?", (webhook_id, user["id"]))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


class ApiKeyPayload(BaseModel):
    name: str = Field(min_length=1, max_length=40)


@app.get("/api/keys")
def list_api_keys(session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        return {"items": []}
    conn = get_user_conn()
    try:
        rows = conn.execute(
            "SELECT id, name, key_prefix, calls_count, last_used_at, created_at FROM api_keys WHERE user_id = ? ORDER BY created_at DESC",
            (user["id"],),
        ).fetchall()
        return {"items": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.post("/api/keys")
def create_api_key(body: ApiKeyPayload, session_token: str | None = Depends(_extract_token)) -> dict[str, Any]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Log in or sign up to create API keys")
    settings = _get_settings(user["id"])
    if not _is_user_pro(user, settings):
        raise HTTPException(status_code=403, detail="Developer & Agent API keys require TapePulse Pro")
    raw_key = "tp_live_" + secrets.token_urlsafe(24)
    key_prefix = raw_key[:14] + "..."
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
    kid = "key_" + secrets.token_hex(4)
    now_iso = datetime.now(timezone.utc).isoformat()
    conn = get_user_conn()
    try:
        conn.execute(
            "INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, created_at) VALUES (?,?,?,?,?,?)",
            (kid, user["id"], body.name.strip(), key_prefix, key_hash, now_iso),
        )
        conn.commit()
    finally:
        conn.close()
    return {
        "id": kid,
        "name": body.name.strip(),
        "key_prefix": key_prefix,
        "api_key": raw_key,
        "calls_count": 0,
        "last_used_at": "",
        "created_at": now_iso,
    }


@app.delete("/api/keys/{key_id}")
def delete_api_key(key_id: str, session_token: str | None = Depends(_extract_token)) -> dict[str, bool]:
    user = _current_user(session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    conn = get_user_conn()
    try:
        conn.execute("DELETE FROM api_keys WHERE id = ? AND user_id = ?", (key_id, user["id"]))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


_COUNTRY_ALIASES: dict[str, set[str]] = {
    "united states": {"united states", "us", "usd"},
    "europe": {"europe", "european union", "eu", "eur"},
    "united kingdom": {"united kingdom", "uk", "gb", "gbp"},
    "middle east": {"middle east", "saudi arabia", "israel", "sa", "il"},
    "china": {"china", "cn", "cny"},
    "japan": {"japan", "jp", "jpy"},
    "india": {"india", "in", "inr"},
    "canada": {"canada", "ca", "cad"},
    "australia": {"australia", "au", "aud"},
    "switzerland": {"switzerland", "ch", "chf"},
    "new zealand": {"new zealand", "nz", "nzd"},
    "asia-pacific": {"asia-pacific", "japan", "china", "india", "australia", "new zealand", "jp", "cn", "au", "nz"},
    "global": {"global"},
}


def _matches_country(record_country: str, selected: str) -> bool:
    if not selected or selected.lower() == "all":
        return True
    sel_low = selected.strip().lower()
    rec_low = record_country.strip().lower()
    aliases = _COUNTRY_ALIASES.get(sel_low)
    return rec_low in aliases if aliases else rec_low == sel_low


_REPEATED_IMAGES_CACHE: dict[str, tuple[float, int, set[str]]] = {}


def _get_repeated_images_cached(conn: Any) -> set[str]:
    db_key = str(get_db_path())
    now_ts = time.time()
    # Cheap row-count check invalidates cache automatically when new alerts arrive.
    total_cnt = conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
    cached = _REPEATED_IMAGES_CACHE.get(db_key)
    if cached and (now_ts - cached[0]) < 60.0 and cached[1] == total_cnt:
        return cached[2]
    found = {
        row[0]
        for row in conn.execute(
            "SELECT image_url FROM alerts WHERE image_url != '' GROUP BY image_url HAVING COUNT(*) >= ?",
            (DEFAULT_IMAGE_REPEAT,),
        ).fetchall()
    }
    _REPEATED_IMAGES_CACHE[db_key] = (now_ts, total_cnt, found)
    return found


@app.get("/api/alerts")
def list_alerts(
    request: Request,
    response: Response,
    category: str = "All",
    country: str = "All",
    q: str = Query(default="", max_length=300),
    scope: str = Query(default="all", pattern="^(all|feed)$"),
    min_importance: int = Query(default=0, ge=0, le=100),
    sort: str = Query(default="latest", pattern="^(latest|top)$"),
    window: str = Query(default="all", pattern="^(1h|4h|12h|24h|48h|all)$"),
    feed_id: str | None = None,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=1000),
    cursor: str | None = Query(default=None, max_length=200),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    rate_limiter.check(f"alerts:{client_ip(request)}", limit=120, window_seconds=60)
    user = _current_user(session_token)
    uid = user["id"] if user else "anon"
    settings = _get_settings(uid)
    is_pro = _is_user_pro(user, settings)

    effective_query = q.strip()
    effective_cats: list[str] = []
    if feed_id and user:
        uconn = get_user_conn()
        try:
            frow = uconn.execute("SELECT * FROM custom_feeds WHERE id = ? AND user_id = ?", (feed_id, user["id"])).fetchone()
        finally:
            uconn.close()
        if frow:
            effective_cats = json.loads(frow["categories_json"])
            if frow["query"] and not effective_query:
                effective_query = frow["query"]
            elif frow["query"] and effective_query:
                effective_query = f"({frow['query']}) ({effective_query})"
            min_importance = max(min_importance, int(frow["min_importance"]))

    conn = get_conn()
    try:

        now = datetime.now(timezone.utc)
        cutoff_delay = now - timedelta(minutes=5)
        window_hours = {"1h": 1, "4h": 4, "12h": 12, "24h": 24, "48h": 48}.get(window)
        cutoff_window = (now - timedelta(hours=window_hours)) if window_hours else None

        # Push simple filters into SQL so we don't load all rows into Python
        where_parts: list[str] = []
        params: list[Any] = []

        if effective_cats:
            placeholders = ",".join(["?"] * len(effective_cats))
            where_parts.append(f"category IN ({placeholders})")
            params.extend(effective_cats)
        elif category != "All" and (scope == "feed" or not effective_query):
            if category.lower() == "finance":
                where_parts.append("LOWER(category) IN ('finance', 'stocks')")
            else:
                where_parts.append("LOWER(category) = LOWER(?)")
                params.append(category)

        if country != "All":
            aliases = _COUNTRY_ALIASES.get(country)
            if aliases:
                placeholders = ",".join(["?"] * len(aliases))
                where_parts.append(f"LOWER(country) IN ({placeholders})")
                params.extend([a.lower() for a in aliases])
            else:
                where_parts.append("LOWER(country) = LOWER(?)")
                params.append(country)

        where_parts.append("(importance_feed >= ? OR importance_overall >= ?)")
        params.extend([min_importance, min_importance])

        if cutoff_window:
            where_parts.append("published_at >= ?")
            params.append(cutoff_window.isoformat())

        filter_parts = list(where_parts)
        filter_params = list(params)
        if not is_pro:
            # Free tier delay is applied in SQL so pagination stays correct.
            where_parts.append("published_at <= ?")
            params.append(cutoff_delay.isoformat())

        total_where_sql = "WHERE " + " AND ".join(where_parts) if where_parts else ""
        sql_total = 0
        if not effective_query:
            sql_total = conn.execute(f"SELECT COUNT(*) FROM alerts {total_where_sql}", params).fetchone()[0]

        if cursor and sort == "latest":
            # Keyset pagination: continue after the last row of the previous page.
            cursor_ts, _, cursor_id = cursor.partition("|")
            where_parts.append("(published_at < ? OR (published_at = ? AND id < ?))")
            params.extend([cursor_ts, cursor_ts, cursor_id])

        where_sql = "WHERE " + " AND ".join(where_parts) if where_parts else ""

        if sort == "top":
            order_sql = "ORDER BY importance_feed DESC, importance_overall DESC, published_at DESC"
        else:
            # id tiebreaker: the cursor predicate assumes this exact ordering.
            order_sql = "ORDER BY published_at DESC, id DESC"

        if is_pro:
            hidden_realtime_count = 0
        else:
            # Same filters as the feed, but only the rows still inside the delay.
            hidden_where = ("WHERE " + " AND ".join(filter_parts) + " AND ") if filter_parts else "WHERE "
            hidden_realtime_count = conn.execute(
                f"SELECT COUNT(*) FROM alerts {hidden_where}published_at > ?",
                filter_params + [cutoff_delay.isoformat()],
            ).fetchone()[0]

        # Publisher default images repeat across many articles; blank them so cards fall back.
        repeated_images = _get_repeated_images_cached(conn)

        # Batched scan with early stop: keep batch tight when no text query so
        # page-1 loads don't deserialize & O(n^2)-dedupe 500 rows unnecessarily.
        collected: list[dict[str, Any]] = []
        scan_offset = 0
        batch_size = 500 if effective_query else min(500, max(100, (offset + limit) * 3))
        while len(collected) < offset + limit:
            batch_rows = conn.execute(
                f"SELECT * FROM alerts {where_sql} {order_sql} LIMIT ? OFFSET ?",
                params + [batch_size, scan_offset],
            ).fetchall()
            if not batch_rows:
                break
            scan_offset += len(batch_rows)
            for r in batch_rows:
                item = _format_alert(r)
                if item["image_url"] in repeated_images:
                    item["image_url"] = ""
                if effective_query and not matches_query(effective_query, item):
                    continue
                collected.append(item)
            if settings.get("grouped_alerts", True):
                collected = deduplicate_alerts(collected)
            if len(batch_rows) < batch_size:
                break
    finally:
        conn.close()

    # Exact total when there is no free-text query (SQL filters cover it);
    # otherwise the count of matches found while filling the page.
    effective_total = sql_total if not effective_query else len(collected)
    anon_gated = False
    if not user and offset + limit > 20:
        anon_gated = effective_total > 20

    page_slice = collected[offset : offset + limit]
    if not user and offset >= 20:
        page_slice = []

    next_cursor = None
    if user and page_slice and sort == "latest" and len(page_slice) == limit:
        last = page_slice[-1]
        next_cursor = f"{last['published_at']}|{last['id']}"
    if not user and cursor:
        # Anonymous callers stay capped at their first page.
        page_slice = []
        next_cursor = None

    pool = get_stock_pool()
    used_fallbacks: set[str] = set()
    for item in page_slice:
        _attach_stock_fallback(item, pool, used_fallbacks)

    # Attach cached short summaries so every view can show the concise version.
    if page_slice:
        ids = [item["id"] for item in page_slice]
        placeholders = ",".join(["?"] * len(ids))
        conn = get_conn()
        try:
            shorts = {
                r["alert_id"]: r["summary"]
                for r in conn.execute(
                    f"SELECT alert_id, summary FROM short_summaries WHERE alert_id IN ({placeholders})",
                    ids,
                ).fetchall()
            }
        finally:
            conn.close()
        for item in page_slice:
            item["short"] = shorts.get(item["id"], "")

    if not user and not is_pro:
        response.headers["Cache-Control"] = "public, max-age=10, stale-while-revalidate=30"
    else:
        response.headers["Cache-Control"] = "private, no-store"
    return {
        "items": page_slice,
        "total": effective_total,
        "next_cursor": next_cursor,
        "has_more": bool(next_cursor) if sort == "latest" else (offset + len(page_slice)) < effective_total,
        "anon_gated": anon_gated or (not user and effective_total > 20),
        "is_pro": is_pro,
        "delayed_minutes": 0 if is_pro else 5,
        "hidden_realtime_count": hidden_realtime_count,
    }


@app.get("/api/alerts/{alert_id}")
def get_alert_detail(
    alert_id: str,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alert not found")
        item = _format_alert(row)
        user = _current_user(session_token)
        settings = _get_settings(user["id"] if user else "anon")
        if not _is_user_pro(user, settings):
            published = datetime.fromisoformat(item["published_at"].replace("Z", "+00:00"))
            if published > datetime.now(timezone.utc) - timedelta(minutes=5):
                raise HTTPException(status_code=403, detail="This alert is still inside the free-tier 5-minute delay")
        related_sql = "SELECT * FROM alerts WHERE id != ?"
        related_params: list[Any] = [alert_id]
        if not _is_user_pro(user, settings):
            related_sql += " AND published_at <= ?"
            related_params.append((datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat())
        # Bounded scan: score a few hundred recent candidates instead of the whole table.
        all_rows = conn.execute(related_sql + " ORDER BY published_at DESC LIMIT 300", related_params).fetchall()
    finally:
        conn.close()

    item_topics = set(item["topics"])
    item_tickers = set(item["tickers"])
    scored_related: list[tuple[int, dict[str, Any]]] = []
    for r in all_rows:
        cand = _format_alert(r)
        overlap = len(item_topics.intersection(cand["topics"])) * 2 + len(item_tickers.intersection(cand["tickers"])) * 4
        if cand["category"] == item["category"]:
            overlap += 2
        scored_related.append((overlap, cand))
    scored_related.sort(key=lambda x: (x[0], x[1]["published_at"]), reverse=True)
    related = [c for _, c in scored_related[:5]]

    _attach_stock_fallback(item, get_stock_pool())

    return {
        "alert": item,
        "related_stories": related,
        "importance_breakdown": [
            {"label": "This feed", "score": item["importance_feed"]},
            {"label": "Overall", "score": item["importance_overall"]},
            {"label": "Engagement", "score": item["engagement_score"]},
            {"label": "Crypto", "score": item["crypto_score"]},
            {"label": "Business", "score": item["business_score"]},
            {"label": "Moves crypto", "score": item["moves_crypto"]},
        ],
    }


@app.get("/api/calendar")
def get_calendar(
    q: str = "",
    country: str = "All",
    min_importance: int = Query(default=0, ge=0, le=100),
    categories: str = "",
    live_only: bool = False,
) -> dict[str, Any]:
    conn = get_conn()
    try:
        rows = conn.execute("SELECT * FROM economic_events ORDER BY event_date ASC, event_time ASC").fetchall()
    finally:
        conn.close()

    cat_filter = {c.strip().lower() for c in categories.split(",") if c.strip()} if categories else set()
    q_low = q.strip().lower()

    items = []
    for r in rows:
        d = dict(r)
        d["is_live_release"] = bool(d["is_live_release"])
        if d["importance"] < min_importance:
            continue
        if live_only and not d["is_live_release"]:
            continue
        if cat_filter and d["category"].lower() not in cat_filter:
            continue
        if not _matches_country(d["country"], country):
            continue
        if q_low and q_low not in d["title"].lower() and q_low not in d["country"].lower() and q_low not in d["category"].lower():
            continue
        items.append(d)

    return {"items": items, "today": datetime.now(timezone.utc).date().isoformat()}


@app.get("/api/releases")
def get_releases() -> dict[str, Any]:
    conn = get_conn()
    try:
        rows = conn.execute(
            """
            SELECT * FROM live_releases
            ORDER BY CASE WHEN status = 'released' THEN 0 ELSE 1 END, release_at DESC
            """
        ).fetchall()
    finally:
        conn.close()
    return {"items": [dict(r) for r in rows]}


@app.get("/api/liquidations")
def get_liquidations(
    window: str = Query(default="24h", pattern="^(30m|1h|4h|12h|24h)$"),
    min_usd: float = Query(default=1000.0, ge=0),
    group_by: str = Query(default="assets", pattern="^(assets|exchanges|exchange_asset)$"),
    minute_bucket: str = Query(default="5m", pattern="^(5m|15m|1h)$"),
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    win_mins = {"30m": 30, "1h": 60, "4h": 240, "12h": 720, "24h": 1440}[window]
    cutoff = now - timedelta(minutes=win_mins)

    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM liquidations WHERE occurred_at >= ? ORDER BY occurred_at DESC",
            (cutoff.isoformat(),),
        ).fetchall()
    finally:
        conn.close()

    in_window: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        dt = datetime.fromisoformat(d["occurred_at"].replace("Z", "+00:00"))
        if dt >= cutoff:
            in_window.append(d)

    total_usd = sum(x["usd_value"] for x in in_window)
    longs_usd = sum(x["usd_value"] for x in in_window if x["side"] == "Long")
    shorts_usd = sum(x["usd_value"] for x in in_window if x["side"] == "Short")
    longs_pct = round((longs_usd / total_usd) * 100, 1) if total_usd > 0 else 50.0
    shorts_pct = round(100.0 - longs_pct, 1) if total_usd > 0 else 50.0

    # Treemap aggregation
    agg: dict[str, dict[str, Any]] = {}
    for x in in_window:
        if group_by == "assets":
            key = x["symbol"]
        elif group_by == "exchanges":
            key = x["exchange"]
        else:
            key = f"{x['exchange']} › {x['symbol']}"
        bucket = agg.setdefault(key, {"name": key, "usd": 0.0, "longs_usd": 0.0, "shorts_usd": 0.0, "count": 0})
        bucket["usd"] += x["usd_value"]
        if x["side"] == "Long":
            bucket["longs_usd"] += x["usd_value"]
        else:
            bucket["shorts_usd"] += x["usd_value"]
        bucket["count"] += 1

    heatmap = []
    for node in sorted(agg.values(), key=lambda n: n["usd"], reverse=True)[:24]:
        lp = round((node["longs_usd"] / node["usd"]) * 100, 1) if node["usd"] > 0 else 50.0
        heatmap.append({
            "name": node["name"],
            "usd": round(node["usd"], 2),
            "longs_pct": lp,
            "count": node["count"],
        })

    # Exchange breakdown across all 12 exchanges
    ex_map: dict[str, dict[str, Any]] = {
        ex: {"exchange": ex, "total_usd": 0.0, "longs_usd": 0.0, "shorts_usd": 0.0, "count": 0}
        for ex in EXCHANGES
    }
    for x in in_window:
        e = ex_map.setdefault(x["exchange"], {"exchange": x["exchange"], "total_usd": 0.0, "longs_usd": 0.0, "shorts_usd": 0.0, "count": 0})
        e["total_usd"] += x["usd_value"]
        e["count"] += 1
        if x["side"] == "Long":
            e["longs_usd"] += x["usd_value"]
        else:
            e["shorts_usd"] += x["usd_value"]
    by_exchange = sorted(ex_map.values(), key=lambda e: e["total_usd"], reverse=True)

    # Per-minute / bucket chart
    b_mins = {"5m": 5, "15m": 15, "1h": 60}[minute_bucket]
    num_buckets = 18
    buckets = []
    for idx in range(num_buckets - 1, -1, -1):
        b_end = now - timedelta(minutes=idx * b_mins)
        b_start = b_end - timedelta(minutes=b_mins)
        b_longs = 0.0
        b_shorts = 0.0
        for x in in_window:
            dt = datetime.fromisoformat(x["occurred_at"].replace("Z", "+00:00"))
            if b_start <= dt < b_end:
                if x["side"] == "Long":
                    b_longs += x["usd_value"]
                else:
                    b_shorts += x["usd_value"]
        buckets.append({
            "label": b_end.strftime("%H:%M"),
            "longs": round(b_longs, 2),
            "shorts": round(b_shorts, 2),
            "total": round(b_longs + b_shorts, 2),
        })

    # Stream filtered by min_usd
    stream = [x for x in in_window if x["usd_value"] >= min_usd][:60]

    return {
        "kpis": {
            "total_usd": round(total_usd, 2),
            "count": len(in_window),
            "longs_usd": round(longs_usd, 2),
            "shorts_usd": round(shorts_usd, 2),
            "longs_pct": longs_pct,
            "shorts_pct": shorts_pct,
        },
        "heatmap": heatmap,
        "per_minute": buckets,
        "by_exchange": by_exchange,
        "stream": stream,
    }


@app.get("/api/bitcoin-halving")
def get_bitcoin_halving() -> dict[str, Any]:
    conn = get_conn()
    try:
        blocks = [dict(r) for r in conn.execute("SELECT * FROM btc_blocks ORDER BY height DESC LIMIT 18").fetchall()]
        kv_price = conn.execute("SELECT value_json FROM kv_state WHERE key = 'btc_price_usd'").fetchone()
    finally:
        conn.close()

    btc_price = json.loads(kv_price["value_json"]).get("usd") if kv_price else None
    current_height = blocks[0]["height"] if blocks else None
    halving_interval = 210_000
    if current_height is not None:
        next_halving = ((current_height // halving_interval) + 1) * halving_interval
        prev_halving = next_halving - halving_interval
        blocks_remaining = max(0, next_halving - current_height)
        progress_pct = round(((current_height - prev_halving) / halving_interval) * 100, 2)
        epoch = current_height // halving_interval
        current_reward = 50 / (2 ** epoch)
    else:
        next_halving = None
        blocks_remaining = None
        progress_pct = None
        current_reward = None
    avg_block_s = round(sum(b["block_time_s"] for b in blocks) / len(blocks)) if blocks else None
    eta_seconds = (
        blocks_remaining * max(480, min(640, avg_block_s))
        if blocks_remaining is not None and avg_block_s is not None
        else None
    )
    predicted_dt = datetime.now(timezone.utc) + timedelta(seconds=eta_seconds) if eta_seconds is not None else None

    chart_series = []
    for i, b in enumerate(reversed(blocks)):
        chart_series.append({
            "height": f"#{b['height']}",
            "block_time_min": round(b["block_time_s"] / 60.0, 2),
            "tx_count": b["tx_count"],
            "reward_btc": b["reward_btc"],
            "predicted_days": round(eta_seconds / 86400.0 + (len(blocks) - i) * 0.007, 1) if eta_seconds is not None else None,
        })

    return {
        "current_height": current_height,
        "target_block": next_halving,
        "blocks_remaining": blocks_remaining,
        "progress_pct": progress_pct,
        "current_reward_btc": current_reward,
        "next_reward_btc": current_reward / 2 if current_reward is not None else None,
        "btc_price_usd": btc_price,
        "avg_block_time_s": avg_block_s,
        "eta_seconds": eta_seconds,
        "predicted_date": predicted_dt.strftime("%b %d, %Y") if predicted_dt else None,
        "blocks": blocks,
        "chart_series": chart_series,
    }


def _check_ai_rate(request: Request, session_token: str | None) -> bool:
    """Rate-limit an AI endpoint and return whether the caller is Pro."""
    user = _current_user(session_token)
    settings = _get_settings(user["id"] if user else "anon")
    is_pro = _is_user_pro(user, settings)
    key = f"ai:{user['id']}" if user else f"ai:ip:{client_ip(request)}"
    rate_limiter.check(key, limit=60 if is_pro else 12, window_seconds=60)
    return is_pro


def _assert_alert_visible(alert_id: str, is_pro: bool) -> None:
    """Apply the free-tier 5-minute delay to AI endpoints that read one alert."""
    if is_pro:
        return
    conn = get_conn()
    try:
        row = conn.execute("SELECT published_at FROM alerts WHERE id = ?", (alert_id,)).fetchone()
    finally:
        conn.close()
    if not row:
        return
    published = datetime.fromisoformat(str(row["published_at"]).replace("Z", "+00:00"))
    if published > datetime.now(timezone.utc) - timedelta(minutes=5):
        raise HTTPException(status_code=403, detail="This alert is still inside the free-tier 5-minute delay")


@app.get("/api/ai/brief")
async def get_ai_brief(
    request: Request,
    response: Response,
    category: str = Query(default="All"),
    refresh: bool = Query(default=False),
    hours: int = Query(default=24, ge=1, le=168),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return an AI-generated executive market brief for the selected category and window."""
    # Tier-dependent content: private, and never cached when explicitly refreshed.
    response.headers["Cache-Control"] = "private, no-store" if refresh else "private, max-age=60"
    is_pro = _check_ai_rate(request, session_token)
    return await generate_market_brief(category, refresh=refresh, hours=hours, delay_minutes=0 if is_pro else 5)


@app.get("/api/ai/shorts-script")
async def get_ai_shorts_script(
    request: Request,
    category: str = Query(default="All"),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Generate a 45-second vertical video script from live TapePulse catalysts."""
    is_pro = _check_ai_rate(request, session_token)
    return await generate_shorts_script(category, delay_minutes=0 if is_pro else 5)


@app.get("/api/ai/playbook")
async def get_ai_playbook(
    request: Request,
    refresh: bool = Query(default=False),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Synthesize prices, Polymarket odds, economic calendar, liquidations, and news into a Market Playbook."""
    is_pro = _check_ai_rate(request, session_token)
    return await generate_market_playbook(refresh=refresh, delay_minutes=0 if is_pro else 5)


@app.get("/api/conviction")
async def get_conviction(
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return cross-signal conviction scores per theme with divergence alerts.

    Combines news sentiment, Polymarket odds, price momentum, and liquidation
    skew into a per-theme Conviction Score (-100 to +100). Results are cached
    for 60 seconds; the free tier excludes alerts from the last 5 minutes
    (same delay as /api/alerts) while Pro reads real time.
    """
    rate_limiter.check(f"conviction:{client_ip(request)}", limit=60, window_seconds=60)
    user = _current_user(session_token)
    settings = _get_settings(user["id"] if user else "anon")
    is_pro = _is_user_pro(user, settings)
    result = await asyncio.to_thread(compute_conviction_scores, 0 if is_pro else 5)
    await flush_conviction_shifts()
    return result


@app.get("/mcp/tools")
def mcp_list_tools() -> dict[str, Any]:
    """Free discovery endpoint listing all TapePulse MCP tools for AI agents."""
    return {"tools": MCP_TOOLS}


@app.post("/mcp")
async def mcp_endpoint(request: Request, session_token: str | None = Depends(_extract_token)) -> Response:
    """Streamable HTTP MCP JSON-RPC 2.0 endpoint with Pro X-API-Key and x402 HTTP 402 gating."""
    try:
        body = await request.json()
    except Exception:
        return JSONResponse(status_code=400, content={"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
    if not isinstance(body, dict):
        return JSONResponse(status_code=400, content={"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}})

    req_id = body.get("id")
    method = body.get("method", "")
    params = body.get("params") or {}
    if not isinstance(params, dict):
        return JSONResponse(
            status_code=400,
            content={"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid params"}},
        )

    if method == "initialize":
        return JSONResponse(
            content={
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "serverInfo": {"name": "tapepulse-mcp", "version": "1.0.0"},
                    "capabilities": {"tools": {}},
                },
            }
        )

    if method == "tools/list":
        return JSONResponse(content={"jsonrpc": "2.0", "id": req_id, "result": {"tools": MCP_TOOLS}})

    if method == "tools/call":
        user = _current_user(session_token)
        settings = _get_settings(user["id"] if user else "anon")
        if not _is_user_pro(user, settings):
            return JSONResponse(
                status_code=402,
                content=x402_payment_requirements(str(request.url)),
            )
        # MCP tools can trigger paid NVIDIA calls; share a bounded quota.
        rate_limiter.check(f"mcp:{user['id'] if user else client_ip(request)}", limit=60, window_seconds=60)
        tool_name = str(params.get("name", ""))
        tool_args = params.get("arguments") or {}
        if not isinstance(tool_args, dict):
            return JSONResponse(
                status_code=400,
                content={"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid params"}},
            )
        try:
            data = await execute_mcp_tool(tool_name, tool_args)
        except KeyError as exc:
            return JSONResponse(
                status_code=404,
                content={"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": str(exc)}},
            )
        return JSONResponse(
            content={
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"content": [{"type": "text", "text": json.dumps(data)}]},
            }
        )

    return JSONResponse(
        status_code=400,
        content={"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}},
    )


@app.get("/share/alert/{alert_id}")
def share_alert_og(alert_id: str) -> Response:
    """Serve dynamic OpenGraph / Twitter Card HTML with the story's own news image, then redirect humans to the SPA."""
    from html import escape
    from api.stock_images import pick_fallback

    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT id, title, summary, category, source_name, image_url, published_at FROM alerts WHERE id = ?",
            (alert_id,),
        ).fetchone()
    finally:
        conn.close()

    target_url = f"https://tape-pulse.vercel.app/alert/{escape(alert_id)}"
    if not row:
        title = "TapePulse — Real-Time Global News & Market Intelligence"
        desc = "Real-time global news wire from 84 verified sources around the world."
        img = "https://tape-pulse.vercel.app/og.png"
        crumb_name, crumb_category = "Alert", "Wire"
    else:
        title = f"{row['title']} — {row['source_name']} | TapePulse"
        desc = (row["summary"] or row["title"])[:200]
        raw_img = normalize_image_url(row["image_url"] or "")
        if not raw_img:
            fb = pick_fallback(row["category"], row["id"])
            raw_img = fb["url"] if fb else ""
        img = raw_img or "https://tape-pulse.vercel.app/og.png"
        crumb_name, crumb_category = row["title"][:80], row["category"]

    article: dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        "headline": (row["title"] if row else title)[:110],
        "description": desc,
        "image": [img],
        "author": {"@type": "Organization", "name": row["source_name"] if row else "TapePulse"},
        "publisher": {
            "@type": "Organization",
            "name": "TapePulse",
            "logo": {"@type": "ImageObject", "url": "https://tape-pulse.vercel.app/apple-touch-icon.png"},
        },
        "mainEntityOfPage": target_url,
        "url": target_url,
    }
    if row and row["published_at"]:
        article["datePublished"] = row["published_at"]
        article["dateModified"] = row["published_at"]
    article_json = json.dumps(article)

    breadcrumb = json.dumps(
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "TapePulse", "item": "https://tape-pulse.vercel.app/"},
                {"@type": "ListItem", "position": 2, "name": crumb_category, "item": "https://tape-pulse.vercel.app/"},
                {"@type": "ListItem", "position": 3, "name": crumb_name, "item": target_url},
            ],
        }
    )

    html_body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>{escape(title)}</title>
  <meta name="description" content="{escape(desc)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="TapePulse" />
  <meta property="og:title" content="{escape(title)}" />
  <meta property="og:description" content="{escape(desc)}" />
  <meta property="og:image" content="{escape(img)}" />
  <meta property="og:url" content="{target_url}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{escape(title)}" />
  <meta name="twitter:description" content="{escape(desc)}" />
  <meta name="twitter:image" content="{escape(img)}" />
  <script type="application/ld+json">{breadcrumb}</script>
  <script type="application/ld+json">{article_json}</script>
  <meta http-equiv="refresh" content="0;url={target_url}" />
</head>
<body>
  <p>Redirecting to <a href="{target_url}">TapePulse</a>…</p>
  <script>window.location.replace("{target_url}");</script>
</body>
</html>"""
    return Response(content=html_body, media_type="text/html; charset=utf-8")


@app.get("/api/digest.txt")
def get_digest_txt(category: str = "All", limit: int = Query(default=10, ge=1, le=30)) -> Response:
    """Plain-text breaking news digest for bots, Telegram/Slack integrations, and newsletters."""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    conn = get_conn()
    try:
        if category and category != "All":
            rows = conn.execute(
                "SELECT id, title, source_name, category, published_at FROM alerts WHERE published_at <= ? AND LOWER(category) = LOWER(?) ORDER BY published_at DESC LIMIT ?",
                (cutoff, category, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, title, source_name, category, published_at FROM alerts WHERE published_at <= ? ORDER BY published_at DESC LIMIT ?",
                (cutoff, limit),
            ).fetchall()
    finally:
        conn.close()
    lines = [f"TapePulse Digest ({category}) · {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}", ""]
    for idx, r in enumerate(rows, 1):
        lines.append(f"{idx}. [{r['source_name']}] {r['title']}")
        lines.append(f"   https://tape-pulse.vercel.app/alert/{r['id']}")
    return Response(content="\n".join(lines), media_type="text/plain; charset=utf-8")


@app.get("/api/digest.rss")
def get_digest_rss(category: str = "All", limit: int = Query(default=20, ge=1, le=50)) -> Response:
    """Subscribe-ready RSS 2.0 feed of top TapePulse headlines."""
    from html import escape

    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    conn = get_conn()
    try:
        if category and category != "All":
            rows = conn.execute(
                "SELECT id, title, summary, source_name, published_at FROM alerts WHERE published_at <= ? AND LOWER(category) = LOWER(?) ORDER BY published_at DESC LIMIT ?",
                (cutoff, category, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, title, summary, source_name, published_at FROM alerts WHERE published_at <= ? ORDER BY published_at DESC LIMIT ?",
                (cutoff, limit),
            ).fetchall()
    finally:
        conn.close()

    items_xml = []
    for r in rows:
        link = f"https://tape-pulse.vercel.app/alert/{escape(r['id'])}"
        desc = escape((r["summary"] or r["title"])[:300])
        items_xml.append(
            f"<item><title>{escape(r['title'])} ({escape(r['source_name'])})</title>"
            f"<link>{link}</link><guid>{link}</guid>"
            f"<description>{desc}</description>"
            f"<pubDate>{escape(r['published_at'])}</pubDate></item>"
        )
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0"><channel>'
        f"<title>TapePulse {escape(category)} Digest</title>"
        "<link>https://tape-pulse.vercel.app/</link>"
        "<description>Real-Time Global News &amp; Market Intelligence</description>"
        + "".join(items_xml)
        + "</channel></rss>"
    )
    return Response(content=xml, media_type="application/rss+xml; charset=utf-8")


@app.get("/llms.txt")
def get_llms_txt() -> Response:
    """Machine-readable API & feed guide for AI agents (Kiwi News / llms.txt convention)."""
    body = (
        "# TapePulse — Real-Time Global News & Market Intelligence\n\n"
        "> Real-time global news wire from 84 verified sources around the world, economic calendar, live macro releases, "
        "crypto liquidations, Bitcoin halving, global sovereign debt tracker, and OSINT risk signals.\n\n"
        "## Agentic MCP & Pro API Access\n"
        "- `GET /mcp/tools` — Free discovery of all TapePulse MCP tools\n"
        "- `POST /mcp` — Streamable HTTP MCP JSON-RPC 2.0 endpoint (`initialize`, `tools/list` free; `tools/call` requires Pro `X-API-Key` header or HTTP 402 x402 payment)\n"
        "- Pass `X-API-Key: tp_live_...` on any `/api/*` or `/mcp` endpoint for zero-delay wire access and 60 req/min AI quota\n\n"
        "## Public Read Endpoints (Zero-Key)\n"
        "- `GET /api/alerts?category=All&country=All&q=&sort=latest|top&limit=20` — Filtered & deduplicated news wire\n"
        "- `GET /api/alerts/{id}` — Full alert detail + related stories\n"
        "- `GET /api/calendar?country=&category=` — Economic calendar events\n"
        "- `GET /api/releases` — Live macro releases (BLS + scheduled prints)\n"
        "- `GET /api/liquidations?window=24h` — Crypto liquidations KPIs, heatmap & stream\n"
        "- `GET /api/bitcoin-halving` — Live Bitcoin halving countdown & recent blocks\n"
        "- `GET /api/debt-tracker` — Top 15 GDP economies debt-to-GDP (IMF WEO + World Bank)\n"
        "- `GET /api/us-debt` — Live US national debt & Treasury reports\n"
        "- `GET /api/world-signals` — Polymarket odds, USGS earthquakes, stablecoins, infra health, OSINT stress index\n"
        "- `GET /api/pulse-30d?q=Bitcoin&days=7` — Multi-source topic pulse (News, HN, Polymarket, Dev.to)\n"
        "- `GET /api/catalog?topic=all&q=` — Searchable 28-topic, 785-source RSS directory\n"
        "- `GET /api/feeds/opml` — OPML 2.0 export of all 82 verified RSS feeds\n"
        "- `GET /sitemap.xml` — Dynamic XML sitemap\n"
    )
    return Response(content=body, media_type="text/plain; charset=utf-8")


@app.get("/sitemap.xml")
def get_sitemap_xml() -> Response:
    """Return dynamic XML sitemap for core pages and recent alerts."""
    from html import escape
    # <loc> must be absolute; the frontend lives on its own origin.
    origin = os.environ.get("FRONTEND_ORIGIN", "https://tape-pulse.vercel.app").rstrip("/")
    static_routes = [
        ("/", "always", "1.0"),
        ("/economic-calendar", "hourly", "0.9"),
        ("/releases", "hourly", "0.9"),
        ("/liquidations", "always", "0.8"),
        ("/bitcoin-halving", "hourly", "0.8"),
        ("/debt-tracker", "daily", "0.8"),
        ("/us-debt", "hourly", "0.8"),
    ]
    urls = [
        f"  <url><loc>{origin}{p}</loc><changefreq>{freq}</changefreq><priority>{prio}</priority></url>"
        for p, freq, prio in static_routes
    ]
    conn = get_conn()
    try:
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        rows = conn.execute(
            "SELECT id, published_at FROM alerts WHERE published_at <= ? ORDER BY published_at DESC LIMIT 100",
            (cutoff,),
        ).fetchall()
        for r in rows:
            lastmod = str(r["published_at"])[:10]
            urls.append(f"  <url><loc>{origin}/alert/{escape(r['id'])}</loc><lastmod>{escape(lastmod)}</lastmod><priority>0.6</priority></url>")
    finally:
        conn.close()
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n"
    return Response(content=xml, media_type="application/xml")


@app.get("/api/feeds/opml")
def export_feeds_opml() -> Response:
    """Export all 81 verified TapePulse RSS feeds as an OPML 2.0 XML file."""
    from html import escape
    outlines = "\n".join(
        f'    <outline text="{escape(name)}" title="{escape(name)}" type="rss" xmlUrl="{escape(url)}" category="{escape(cat)}" />'
        for name, _dom, cat, url in RSS_FEEDS
    )
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<opml version="2.0">\n'
        '  <head><title>TapePulse RSS Feeds</title></head>\n'
        '  <body>\n'
        f'{outlines}\n'
        '  </body>\n'
        '</opml>\n'
    )
    return Response(
        content=xml,
        media_type="application/xml",
        headers={"Content-Disposition": 'attachment; filename="tapepulse-feeds.opml"'},
    )


@app.post("/api/ai/analyze/{alert_id}")
async def post_ai_analyze_alert(
    alert_id: str,
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return AI takeaways and market impact for a specific alert."""
    is_pro = _check_ai_rate(request, session_token)
    _assert_alert_visible(alert_id, is_pro)
    return await analyze_alert(alert_id)


@app.post("/api/ai/perspective/{alert_id}")
async def post_ai_perspective(
    alert_id: str,
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return Bull/Bear and blindspot counter-perspectives for an alert."""
    is_pro = _check_ai_rate(request, session_token)
    _assert_alert_visible(alert_id, is_pro)
    return await get_perspective(alert_id)


@app.post("/api/ai/translate/{alert_id}")
async def post_ai_translate(
    alert_id: str,
    request: Request,
    lang: str = Query(default="Spanish", max_length=30),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Translate an alert's title and summary into the target language."""
    is_pro = _check_ai_rate(request, session_token)
    _assert_alert_visible(alert_id, is_pro)
    return await translate_alert(alert_id, lang=lang)


class AiFollowupRequest(BaseModel):
    question: str = Field(min_length=1, max_length=200)
    category: str = "All"
    alert_id: str = ""
    history: list[dict[str, str]] = Field(default_factory=list)


@app.post("/api/ai/followup")
async def post_ai_followup(
    body: AiFollowupRequest,
    request: Request,
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Answer a concise follow-up question grounded in live TapePulse sources."""
    is_pro = _check_ai_rate(request, session_token)
    if body.alert_id:
        _assert_alert_visible(body.alert_id, is_pro)
    return await answer_followup(
        question=body.question,
        category=body.category,
        alert_id=body.alert_id,
        history=body.history,
        delay_minutes=0 if is_pro else 5,
    )


@app.get("/api/in-short")
async def get_in_short(
    request: Request,
    category: str = "All",
    country: str = "All",
    q: str = "",
    limit: int = Query(default=20, ge=1, le=30),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return the wire as In Short cards: headline + 2-3 neutral sentences.

    Summaries are generated by NIM when available and cached in SQLite, so a
    view costs at most one model call per new batch. Free tier keeps the same
    5-minute wire delay as /api/alerts.
    """
    _check_ai_rate(request, session_token)
    user = _current_user(session_token)
    settings = _get_settings(user["id"] if user else "anon")
    is_pro = _is_user_pro(user, settings)
    now = datetime.now(timezone.utc)

    where_parts: list[str] = []
    params: list[Any] = []
    if category != "All":
        where_parts.append("LOWER(category) = LOWER(?)")
        params.append(category)
    if country != "All":
        aliases = _COUNTRY_ALIASES.get(country)
        if aliases:
            where_parts.append(f"LOWER(country) IN ({','.join(['?'] * len(aliases))})")
            params.extend([a.lower() for a in aliases])
        else:
            where_parts.append("LOWER(country) = LOWER(?)")
            params.append(country)
    if not is_pro:
        where_parts.append("published_at <= ?")
        params.append((now - timedelta(minutes=5)).isoformat())
    where_sql = "WHERE " + " AND ".join(where_parts) if where_parts else ""

    conn = get_conn()
    try:
        rows = conn.execute(
            f"SELECT * FROM alerts {where_sql} ORDER BY published_at DESC, id DESC LIMIT ?",
            params + [limit if not q.strip() else limit * 5],
        ).fetchall()
        if q.strip():
            rows = [r for r in rows if matches_query(q.strip(), _format_alert(r))][:limit]
        if not rows:
            return {"items": [], "updated_at": now.isoformat(), "delayed_minutes": 0 if is_pro else 5, "mode": "fallback"}

        ids = [r["id"] for r in rows]
        placeholders = ",".join(["?"] * len(ids))
        cached = {
            r["alert_id"]: dict(r)
            for r in conn.execute(
                f"SELECT alert_id, summary, mode FROM short_summaries WHERE alert_id IN ({placeholders})",
                ids,
            ).fetchall()
        }
        missing = [dict(r) for r in rows if r["id"] not in cached]
        generated = await generate_in_short(missing) if missing else {}
        if generated:
            created = now.isoformat()
            for aid, gen in generated.items():
                cached[aid] = {"summary": gen["summary"], "mode": gen["mode"]}
                # Only cache real model output: a NIM failure would otherwise pin the
                # fallback text to that alert id forever with no retry.
                if gen["mode"] == "nvidia-nim":
                    conn.execute(
                        "INSERT OR REPLACE INTO short_summaries (alert_id, summary, mode, created_at) VALUES (?,?,?,?)",
                        (aid, gen["summary"], gen["mode"], created),
                    )
            conn.commit()
    finally:
        conn.close()

    items: list[dict[str, Any]] = []
    for r in rows:
        d = _format_alert(r)
        short = cached.get(d["id"]) or {}
        # Full alert shape + the short text, so every view shares the same features.
        d["short"] = short.get("summary") or d.get("summary") or d["title"]
        d["mode"] = short.get("mode", "fallback")
        items.append(d)
    return {
        "items": items,
        "updated_at": now.isoformat(),
        "delayed_minutes": 0 if is_pro else 5,
        "mode": "nvidia-nim" if any(i["mode"] == "nvidia-nim" for i in items) else "fallback",
    }


@app.get("/api/catalog")
def get_source_catalog(
    topic: str = Query(default="all"),
    q: str = Query(default=""),
    limit: int = Query(default=60, ge=1, le=200),
) -> dict[str, Any]:
    """Return all 28 Folio topics and searchable 785-source RSS directory."""
    from pathlib import Path
    cat_path = Path(__file__).with_name("folio_catalog.json")
    if not cat_path.exists():
        return {"topics": [], "total": 0, "items": []}
    data = json.loads(cat_path.read_text())
    topics = data.get("topics", [])
    sources = data.get("sources", [])
    if topic and topic != "all":
        sources = [s for s in sources if s.get("topic") == topic]
    if q.strip():
        ql = q.strip().lower()
        sources = [s for s in sources if ql in (s.get("name", "") + " " + s.get("url", "") + " " + s.get("topic", "")).lower()]
    return {"topics": topics, "total": len(sources), "items": sources[:limit]}


@app.get("/api/pulse-30d")
async def get_pulse_30d(
    request: Request,
    q: str = Query(default="Bitcoin", min_length=1, max_length=80),
    days: int = Query(default=7, ge=1, le=90),
    session_token: str | None = Depends(_extract_token),
) -> dict[str, Any]:
    """Return customizable N-day zero-key topic pulse across news archive, HN, Polymarket, and Dev.to."""
    _check_ai_rate(request, session_token)
    user = _current_user(session_token)
    settings = _get_settings(user["id"] if user else "anon")
    delay = 0 if _is_user_pro(user, settings) else 5
    return await fetch_pulse_30d(q, days=days, delay_minutes=delay)


@app.get("/api/debt-tracker")
async def get_debt_tracker() -> list[dict[str, Any]]:
    """Return government debt-to-GDP and GDP for top 15 countries via World Bank API."""
    return await fetch_debt_tracker()


@app.get("/api/us-debt")
def get_us_debt() -> dict[str, Any]:
    conn = get_conn()
    try:
        reports = [dict(r) for r in conn.execute("SELECT * FROM treasury_reports ORDER BY report_date DESC").fetchall()]
        kv_debt = conn.execute("SELECT value_json FROM kv_state WHERE key = 'us_debt_live'").fetchone()
        kv_mts = conn.execute("SELECT value_json FROM kv_state WHERE key = 'us_mts_latest'").fetchone()
    finally:
        conn.close()

    base_debt = 0.0
    record_date = ""
    if kv_debt:
        parsed = json.loads(kv_debt["value_json"])
        if parsed.get("debt_usd", 0) > 30_000_000_000_000:
            base_debt = float(parsed["debt_usd"])
            record_date = str(parsed.get("record_date") or "")
    if not base_debt and reports:
        base_debt = float(reports[0]["estimate_debt_t"]) * 1e12
        record_date = str(reports[0]["report_date"])

    # Recent rate implied by the official daily statements (average of up to 10
    # days to avoid a single noisy issuance day). No invented drift.
    debt_per_sec: float | None = None
    daily_changes = [
        float(r["daily_change_b"]) for r in reports[:10] if r.get("daily_change_b") is not None
    ]
    if daily_changes:
        debt_per_sec = round(sum(daily_changes) / len(daily_changes) * 1e9 / 86400, 2)

    anchor = (
        datetime.fromisoformat(f"{record_date}T00:00:00+00:00")
        if record_date
        else datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    )
    elapsed_s = max(0.0, (datetime.now(timezone.utc) - anchor).total_seconds())
    live_debt = base_debt + (debt_per_sec or 0.0) * elapsed_s

    # Fiscal-year outlays and monthly deficits from the Treasury Monthly Statement.
    monthly_fiscal: list[dict[str, Any]] = []
    if kv_mts:
        for row in json.loads(kv_mts["value_json"]):
            try:
                spending = float(row.get("current_month_gross_outly_amt"))
            except (TypeError, ValueError):
                continue
            try:
                deficit = float(row.get("current_month_dfct_sur_amt"))
            except (TypeError, ValueError):
                deficit = None
            monthly_fiscal.append(
                {
                    "month": str(row.get("classification_desc") or ""),
                    "spending_usd": spending,
                    "deficit_usd": deficit,
                }
            )
    fy_spending = sum(m["spending_usd"] for m in monthly_fiscal) if monthly_fiscal else None

    month_numbers = {
        "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
        "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
    }
    deficit_by_month: dict[int, float] = {}
    for m in monthly_fiscal:
        num = month_numbers.get(m["month"].strip().lower())
        if num and m["deficit_usd"] is not None:
            deficit_by_month[num] = round(m["deficit_usd"] / 1e9, 1)

    history_series = [
        {
            "year": r["report_date"],
            "debt_t": r["reported_debt_t"] if r["reported_debt_t"] is not None else r["estimate_debt_t"],
            "daily_change_b": r["daily_change_b"],
            "deficit_b": deficit_by_month.get(int(str(r["report_date"])[5:7])),
        }
        for r in reversed(reports)
    ]

    return {
        "live_debt_usd": round(live_debt, 2),
        "debt_per_second": debt_per_sec,
        "reported_debt_t": round(base_debt / 1e12, 2) if base_debt else None,
        "fy_spending_usd": fy_spending,
        "spending_per_second": None,
        "reported_spending_b": round(fy_spending / 1e9, 2) if fy_spending else None,
        "past_year_change_t": None,
        "debt_ceiling_t": None,
        "below_ceiling_b": None,
        "reports": reports,
        "monthly_fiscal": monthly_fiscal,
        "history_series": history_series,
        "data_source": "US Treasury Fiscal Data API" if (kv_debt or reports) else "unavailable",
        "methodology": "Debt is the latest Treasury 'Debt to the Penny' print plus elapsed time at the rate implied by the last two daily statements. Fiscal-year outlays and monthly deficits come from the Monthly Treasury Statement.",
    }


@app.websocket("/ws/stream")
async def websocket_stream(ws: WebSocket) -> None:
    # Block cross-site WebSocket hijacking: a SameSite=None session cookie would
    # otherwise be attached to any attacker page's handshake.
    origin = ws.headers.get("origin", "")
    if origin and not _origin_allowed(origin):
        await ws.close(code=4403)
        return
    token = ws.cookies.get(SESSION_COOKIE)
    user = _current_user(token) if token else None
    settings = _get_settings(user["id"] if user else "anon")
    if not await ws_manager.connect(ws, _is_user_pro(user, settings)):
        return
    try:
        await ws.send_text(json.dumps({"type": "connected", "ts": datetime.now(timezone.utc).isoformat()}))
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
    except Exception:
        ws_manager.disconnect(ws)
