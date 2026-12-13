"""Dual PostgreSQL (DATABASE_URL) / SQLite persistence for user accounts, sessions, settings, feeds, webhooks, API keys, and analytics."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import queue
import time
from typing import Any
from urllib.parse import quote

from api.db import get_conn


def database_url() -> str:
    return os.environ.get("DATABASE_URL", "").strip()


def normalize_pg_url(url: str) -> str:
    """Ensure special characters (like %, $, @, &) in a raw Postgres password are URL-encoded."""
    if "://" not in url or "@" not in url:
        return url
    scheme, rest = url.split("://", 1)
    userinfo, hostpart = rest.rsplit("@", 1)
    if ":" not in userinfo:
        return url
    user, password = userinfo.split(":", 1)
    try:
        from psycopg.conninfo import conninfo_to_dict

        conninfo_to_dict(url)
        return url
    except Exception:
        encoded_pw = quote(password, safe="")
        return f"{scheme}://{quote(user, safe='')}:{encoded_pw}@{hostpart}"


def is_postgres() -> bool:
    url = database_url().lower()
    return url.startswith("postgres://") or url.startswith("postgresql://")


def _auth_secret() -> bytes:
    secret = os.environ.get("TAPE_PULSE_AUTH_SECRET", "").strip()
    if not secret:
        # Derive deterministic fallback from DB URL or local key so signed tokens survive restarts when secret is configured
        seed = database_url() or os.environ.get("NVIDIA_API_KEY", "") or "tapepulse-local-dev-secret"
        secret = hashlib.sha256(f"tp_auth:{seed}".encode()).hexdigest()
    return secret.encode("utf-8")


def sign_session_token(user_id: str, ttl_days: int = 30) -> str:
    """Create an HMAC-SHA256 signed session token: tp1.<payload_b64>.<sig_hex>."""
    exp = int(time.time()) + ttl_days * 86400
    payload = base64.urlsafe_b64encode(json.dumps({"uid": user_id, "exp": exp}).encode()).decode().rstrip("=")
    sig = hmac.new(_auth_secret(), payload.encode(), hashlib.sha256).hexdigest()[:32]
    return f"tp1.{payload}.{sig}"


def verify_session_token(token: str) -> str | None:
    """Verify signed session token and return user_id if valid and unexpired."""
    if not token.startswith("tp1."):
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    _, payload, sig = parts
    expected = hmac.new(_auth_secret(), payload.encode(), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(expected, sig):
        return None
    padded = payload + "=" * (-len(payload) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded).decode())
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        uid = str(data.get("uid", "")).strip()
        return uid or None
    except Exception:
        return None


class _CursorWrapper:
    def __init__(self, cur: Any) -> None:
        self._cur = cur

    def fetchone(self) -> Any:
        return self._cur.fetchone()

    def fetchall(self) -> list[Any]:
        return self._cur.fetchall()


_PG_POOL: queue.LifoQueue[Any] = queue.LifoQueue(maxsize=4)


class UserConnWrapper:
    """Unified connection wrapper supporting '?' placeholders on both SQLite and PostgreSQL."""

    def __init__(self, conn: Any, pg: bool) -> None:
        self._conn = conn
        self._pg = pg

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> _CursorWrapper:
        if self._pg:
            pg_sql = sql.replace("?", "%s")
            try:
                cur = self._conn.execute(pg_sql, params)
            except Exception:
                # Reconnect once if pooled TLS connection went stale
                try:
                    self._conn.close()
                except Exception:
                    pass
                import psycopg
                from psycopg.rows import dict_row

                self._conn = psycopg.connect(normalize_pg_url(database_url()), row_factory=dict_row)
                cur = self._conn.execute(pg_sql, params)
            return _CursorWrapper(cur)
        cur = self._conn.execute(sql, params)
        return _CursorWrapper(cur)

    def commit(self) -> None:
        self._conn.commit()

    def close(self) -> None:
        if self._pg:
            try:
                if not self._conn.closed:
                    self._conn.rollback()
                    _PG_POOL.put_nowait(self._conn)
                    return
            except Exception:
                pass
        try:
            self._conn.close()
        except Exception:
            pass


def get_user_conn() -> UserConnWrapper:
    """Open a connection to PostgreSQL (pooled) or local SQLite."""
    if is_postgres():
        import psycopg
        from psycopg.rows import dict_row

        while not _PG_POOL.empty():
            try:
                pooled = _PG_POOL.get_nowait()
                if not pooled.closed:
                    return UserConnWrapper(pooled, pg=True)
            except queue.Empty:
                break
        conn = psycopg.connect(normalize_pg_url(database_url()), row_factory=dict_row)
        return UserConnWrapper(conn, pg=True)
    return UserConnWrapper(get_conn(), pg=False)


def init_user_tables() -> None:
    """Ensure all user-state tables exist in PostgreSQL when DATABASE_URL is configured."""
    if not is_postgres():
        return
    conn = get_user_conn()
    try:
        stmts = [
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                is_pro INTEGER NOT NULL DEFAULT 0,
                stripe_customer_id TEXT NOT NULL DEFAULT '',
                subscription_status TEXT NOT NULL DEFAULT 'free',
                created_at TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS custom_feeds (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                query TEXT NOT NULL DEFAULT '',
                categories_json TEXT NOT NULL DEFAULT '[]',
                min_importance INTEGER NOT NULL DEFAULT 50,
                created_at TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS alert_webhooks (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'json',
                url TEXT NOT NULL,
                query TEXT NOT NULL DEFAULT '',
                min_importance INTEGER NOT NULL DEFAULT 75,
                event_type TEXT NOT NULL DEFAULT 'news',
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS api_keys (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                key_prefix TEXT NOT NULL,
                key_hash TEXT UNIQUE NOT NULL,
                calls_count INTEGER NOT NULL DEFAULT 0,
                last_used_at TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS user_settings (
                user_id TEXT PRIMARY KEY,
                uppercase_headlines INTEGER NOT NULL DEFAULT 0,
                compact_view INTEGER NOT NULL DEFAULT 0,
                grouped_alerts INTEGER NOT NULL DEFAULT 1,
                clock_times INTEGER NOT NULL DEFAULT 0,
                show_share INTEGER NOT NULL DEFAULT 1,
                highlight_threshold INTEGER NOT NULL DEFAULT 88,
                theme TEXT NOT NULL DEFAULT 'dark',
                pro_preview INTEGER NOT NULL DEFAULT 0,
                visible_tabs_json TEXT NOT NULL DEFAULT '["All","Finance","Crypto","Stocks","Politics","Tech"]'
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS product_events (
                id TEXT PRIMARY KEY,
                event TEXT NOT NULL,
                page TEXT NOT NULL DEFAULT '/',
                user_id TEXT NOT NULL DEFAULT 'anon',
                meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            )
            """,
        ]
        for stmt in stmts:
            conn.execute(stmt)
        conn.commit()
    finally:
        conn.close()
