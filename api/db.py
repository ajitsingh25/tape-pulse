"""SQLite schema, connection helpers, and default settings for TapePulse Terminal."""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def get_db_path() -> Path:
    env_path = os.environ.get("TAPE_PULSE_DB_PATH")
    if env_path:
        return Path(env_path)
    return ROOT / "tape-pulse.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_path(), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS alerts (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            source_name TEXT NOT NULL,
            source_domain TEXT NOT NULL,
            source_url TEXT NOT NULL,
            extra_sources_count INTEGER NOT NULL DEFAULT 0,
            summary TEXT NOT NULL DEFAULT '',
            impact_asset TEXT NOT NULL DEFAULT 'Market',
            impact_direction TEXT NOT NULL DEFAULT 'neutral',
            importance_overall INTEGER NOT NULL DEFAULT 50,
            importance_feed INTEGER NOT NULL DEFAULT 50,
            engagement_score INTEGER NOT NULL DEFAULT 50,
            crypto_score INTEGER NOT NULL DEFAULT 0,
            business_score INTEGER NOT NULL DEFAULT 0,
            moves_crypto INTEGER NOT NULL DEFAULT 0,
            tickers_json TEXT NOT NULL DEFAULT '[]',
            topics_json TEXT NOT NULL DEFAULT '[]',
            country TEXT NOT NULL DEFAULT 'United States',
            image_url TEXT NOT NULL DEFAULT '',
            published_at TEXT NOT NULL,
            is_breaking INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS economic_events (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            country TEXT NOT NULL,
            event_date TEXT NOT NULL,
            event_time TEXT NOT NULL,
            importance INTEGER NOT NULL DEFAULT 60,
            forecast TEXT NOT NULL DEFAULT '',
            previous TEXT NOT NULL DEFAULT '',
            actual TEXT NOT NULL DEFAULT '',
            is_live_release INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'upcoming'
        );

        CREATE TABLE IF NOT EXISTS live_releases (
            id TEXT PRIMARY KEY,
            indicator TEXT NOT NULL,
            country TEXT NOT NULL,
            category TEXT NOT NULL,
            release_at TEXT NOT NULL,
            actual TEXT NOT NULL DEFAULT '',
            forecast TEXT NOT NULL DEFAULT '',
            previous TEXT NOT NULL DEFAULT '',
            delta_text TEXT NOT NULL DEFAULT '',
            impact TEXT NOT NULL DEFAULT 'neutral',
            status TEXT NOT NULL DEFAULT 'released'
        );

        CREATE TABLE IF NOT EXISTS liquidations (
            id TEXT PRIMARY KEY,
            symbol TEXT NOT NULL,
            exchange TEXT NOT NULL,
            side TEXT NOT NULL,
            quantity REAL NOT NULL,
            price REAL NOT NULL,
            usd_value REAL NOT NULL,
            occurred_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS btc_blocks (
            height INTEGER PRIMARY KEY,
            hash TEXT NOT NULL,
            tx_count INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            reward_btc REAL NOT NULL,
            block_time_s INTEGER NOT NULL,
            mined_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS treasury_reports (
            report_date TEXT PRIMARY KEY,
            reported_debt_t REAL,
            estimate_debt_t REAL NOT NULL,
            daily_change_b REAL NOT NULL,
            status TEXT NOT NULL
        );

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
        );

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
        );

        CREATE TABLE IF NOT EXISTS api_keys (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            key_prefix TEXT NOT NULL,
            key_hash TEXT UNIQUE NOT NULL,
            calls_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS product_events (
            id TEXT PRIMARY KEY,
            event TEXT NOT NULL,
            page TEXT NOT NULL DEFAULT '/',
            user_id TEXT NOT NULL DEFAULT 'anon',
            meta_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stripe_events (
            id TEXT PRIMARY KEY,
            type TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS custom_feeds (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            query TEXT NOT NULL DEFAULT '',
            categories_json TEXT NOT NULL DEFAULT '[]',
            min_importance INTEGER NOT NULL DEFAULT 50,
            created_at TEXT NOT NULL
        );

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
        );

        CREATE TABLE IF NOT EXISTS kv_state (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )
    cols = {r[1] for r in conn.execute("PRAGMA table_info(alerts)").fetchall()}
    if "image_url" not in cols:
        conn.execute("ALTER TABLE alerts ADD COLUMN image_url TEXT NOT NULL DEFAULT ''")
    user_cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "stripe_customer_id" not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN stripe_customer_id TEXT NOT NULL DEFAULT ''")
    if "subscription_status" not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'free'")
    wh_cols = {r[1] for r in conn.execute("PRAGMA table_info(alert_webhooks)").fetchall()}
    if "event_type" not in wh_cols:
        conn.execute("ALTER TABLE alert_webhooks ADD COLUMN event_type TEXT NOT NULL DEFAULT 'news'")
    conn.commit()
