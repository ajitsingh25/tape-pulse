"""SQLite schema, connection helpers, and default settings for TapePulse Terminal."""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Bump when default theme definitions change so existing databases re-seed.
THEME_SEED_VERSION = 1


def get_db_path() -> Path:
    env_path = os.environ.get("TAPE_PULSE_DB_PATH")
    if env_path:
        path = Path(env_path)
        # A missing parent almost always means the persistent disk is not
        # mounted; failing loudly beats silently writing to ephemeral storage.
        if not path.parent.exists():
            raise RuntimeError(
                f"TAPE_PULSE_DB_PATH={env_path} but {path.parent} does not exist. "
                "Is the Render disk mounted at that path?"
            )
        return path
    return ROOT / "tape-pulse.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_path(), check_same_thread=False, timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON;")
    # Wait for a writer instead of failing instantly; NORMAL is durable under WAL.
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    return conn


def init_db(conn: sqlite3.Connection) -> None:
    # journal_mode is persistent in the DB header: set it once, not per connection.
    conn.execute("PRAGMA journal_mode=WAL;")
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

        CREATE TABLE IF NOT EXISTS theme_definitions (
            theme_key TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            news_keywords TEXT NOT NULL DEFAULT '[]',
            polymarket_keywords TEXT NOT NULL DEFAULT '[]',
            ticker_keywords TEXT NOT NULL DEFAULT '[]',
            polarity_map TEXT NOT NULL DEFAULT '{}',
            price_sign_map TEXT NOT NULL DEFAULT '{}',
            weight_news REAL NOT NULL DEFAULT 0.25,
            weight_polymarket REAL NOT NULL DEFAULT 0.25,
            weight_price REAL NOT NULL DEFAULT 0.25,
            weight_liquidation REAL NOT NULL DEFAULT 0.25,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS theme_snapshots (
            theme_key TEXT PRIMARY KEY,
            conviction_score INTEGER NOT NULL,
            direction TEXT NOT NULL,
            confidence TEXT NOT NULL,
            components_json TEXT NOT NULL,
            divergences_json TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT NOT NULL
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

        CREATE TABLE IF NOT EXISTS stock_images (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            url TEXT NOT NULL,
            thumb_url TEXT NOT NULL DEFAULT '',
            alt TEXT NOT NULL DEFAULT '',
            photographer TEXT NOT NULL DEFAULT '',
            photographer_url TEXT NOT NULL DEFAULT '',
            avg_color TEXT NOT NULL DEFAULT '',
            fetched_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_stock_images_category ON stock_images(category);

        CREATE TABLE IF NOT EXISTS short_summaries (
            alert_id TEXT PRIMARY KEY,
            summary TEXT NOT NULL,
            mode TEXT NOT NULL DEFAULT 'fallback',
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_alerts_published_at ON alerts(published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_alerts_image_url ON alerts(image_url);
        CREATE INDEX IF NOT EXISTS idx_liquidations_occurred_at ON liquidations(occurred_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_alerts_top ON alerts(importance_feed DESC, importance_overall DESC, published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_alerts_image_pub ON alerts(image_url, published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_alerts_importance ON alerts(importance_overall, published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_product_events_created ON product_events(created_at);
        CREATE INDEX IF NOT EXISTS idx_econ_events_date ON economic_events(event_date, event_time);
        CREATE INDEX IF NOT EXISTS idx_webhooks_user_event ON alert_webhooks(user_id, event_type, enabled);
        CREATE INDEX IF NOT EXISTS idx_users_stripe_customer ON users(stripe_customer_id);
        CREATE INDEX IF NOT EXISTS idx_custom_feeds_user ON custom_feeds(user_id);
        CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
        CREATE INDEX IF NOT EXISTS idx_alerts_country ON alerts(country);
        CREATE INDEX IF NOT EXISTS idx_alerts_category_importance ON alerts(category, importance_overall DESC);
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

    # Housekeeping: keep the tables bounded (only recent rows are ever queried).
    now_utc = datetime.now(timezone.utc)
    conn.execute("DELETE FROM liquidations WHERE occurred_at < ?", ((now_utc - timedelta(days=7)).isoformat(),))
    conn.execute("DELETE FROM sessions WHERE created_at < ?", ((now_utc - timedelta(days=30)).isoformat(),))
    conn.execute("DELETE FROM product_events WHERE created_at < ?", ((now_utc - timedelta(days=90)).isoformat(),))
    conn.execute("DELETE FROM stripe_events WHERE created_at < ?", ((now_utc - timedelta(days=90)).isoformat(),))
    conn.execute("DELETE FROM short_summaries WHERE alert_id NOT IN (SELECT id FROM alerts)")

    # Seed default theme definitions (computed at query time; no theme_key column on alerts)
    existing_themes = {
        r["theme_key"] for r in conn.execute("SELECT theme_key FROM theme_definitions").fetchall()
    }
    default_themes = [
        {
            "theme_key": "fed_rates",
            "display_name": "Fed & Rates",
            "news_keywords": json.dumps(["fed", "fomc", "powell", "cpi", "inflation", "treasury", "yield", "rate"]),
            "polymarket_keywords": json.dumps(["fed", "fomc", "rate", "recession", "inflation", "powell"]),
            "ticker_keywords": json.dumps(["US10Y", "DXY", "NASDAQ"]),
            "polarity_map": json.dumps({"Will Federal Reserve cut rates?": -1, "Will Fed cut rates?": -1}),
            "price_sign_map": json.dumps({"US10Y": -1, "DXY": -1, "NASDAQ": 1}),
            "weight_news": 0.25,
            "weight_polymarket": 0.25,
            "weight_price": 0.25,
            "weight_liquidation": 0.25,
        },
        {
            "theme_key": "btc_crypto",
            "display_name": "Bitcoin & Crypto",
            "news_keywords": json.dumps(["bitcoin", "btc", "ethereum", "etf", "crypto", "spot etf"]),
            "polymarket_keywords": json.dumps(["bitcoin", "btc", "ethereum", "crypto"]),
            "ticker_keywords": json.dumps(["BTC", "ETH"]),
            "polarity_map": json.dumps({}),
            "price_sign_map": json.dumps({"BTC": 1, "ETH": 1}),
            "weight_news": 0.25,
            "weight_polymarket": 0.25,
            "weight_price": 0.25,
            "weight_liquidation": 0.25,
        },
        {
            "theme_key": "geopolitics",
            "display_name": "Geopolitics",
            "news_keywords": json.dumps(["ukraine", "gaza", "iran", "china", "taiwan", "nato", "sanctions", "war"]),
            "polymarket_keywords": json.dumps(["ukraine", "gaza", "iran", "israel", "taiwan", "russia", "china", "war"]),
            "ticker_keywords": json.dumps(["GOLD", "WTI OIL"]),
            "polarity_map": json.dumps({}),
            "price_sign_map": json.dumps({"GOLD": 1, "WTI OIL": 1}),
            "weight_news": 0.25,
            "weight_polymarket": 0.25,
            "weight_price": 0.25,
            "weight_liquidation": 0.25,
        },
        {
            "theme_key": "ai_tech",
            "display_name": "AI & Tech",
            "news_keywords": json.dumps(["nvidia", "chip", "ai", "openai", "semiconductor", "tech"]),
            "polymarket_keywords": json.dumps(["nvidia", "ai", "openai", "chip", "semiconductor"]),
            "ticker_keywords": json.dumps(["NVDA"]),
            "polarity_map": json.dumps({}),
            "price_sign_map": json.dumps({"NVDA": 1}),
            "weight_news": 0.25,
            "weight_polymarket": 0.25,
            "weight_price": 0.25,
            "weight_liquidation": 0.25,
        },
        {
            "theme_key": "energy",
            "display_name": "Energy",
            "news_keywords": json.dumps(["oil", "opec", "lng", "crude", "natural gas", "petroleum"]),
            "polymarket_keywords": json.dumps(["oil", "opec", "crude", "gas"]),
            "ticker_keywords": json.dumps(["WTI OIL"]),
            "polarity_map": json.dumps({}),
            "price_sign_map": json.dumps({"WTI OIL": 1}),
            "weight_news": 0.25,
            "weight_polymarket": 0.25,
            "weight_price": 0.25,
            "weight_liquidation": 0.25,
        },
    ]
    now_iso = datetime.now(timezone.utc).isoformat()
    version_row = conn.execute(
        "SELECT value_json FROM kv_state WHERE key = 'theme_seed_version'"
    ).fetchone()
    try:
        stored_version = int(json.loads(version_row["value_json"])) if version_row else 0
    except (TypeError, ValueError):
        stored_version = 0
    # A version bump intentionally re-applies defaults to existing databases.
    reseed = stored_version < THEME_SEED_VERSION
    for theme in default_themes:
        if reseed or theme["theme_key"] not in existing_themes:
            conn.execute(
                """
                INSERT OR REPLACE INTO theme_definitions (
                    theme_key, display_name, news_keywords, polymarket_keywords,
                    ticker_keywords, polarity_map, price_sign_map,
                    weight_news, weight_polymarket, weight_price, weight_liquidation,
                    created_at
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    theme["theme_key"], theme["display_name"], theme["news_keywords"],
                    theme["polymarket_keywords"], theme["ticker_keywords"],
                    theme["polarity_map"], theme["price_sign_map"],
                    theme["weight_news"], theme["weight_polymarket"],
                    theme["weight_price"], theme["weight_liquidation"],
                    now_iso,
                ),
            )
    if reseed:
        conn.execute(
            "INSERT OR REPLACE INTO kv_state (key, value_json, updated_at) VALUES ('theme_seed_version', ?, ?)",
            (json.dumps(THEME_SEED_VERSION), now_iso),
        )
    conn.commit()
