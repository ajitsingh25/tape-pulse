"""Seed data and deterministic generators for TapePulse Terminal."""

from __future__ import annotations

import json
import random
import sqlite3
from datetime import datetime, timedelta, timezone

EXCHANGES = [
    "Binance",
    "Bybit",
    "OKX",
    "Hyperliquid",
    "Gate",
    "Bitget",
    "HTX",
    "Aster",
    "Kraken Futures",
    "Deribit",
    "Lighter",
    "Bitfinex",
]

ASSETS = [
    ("BTC", 59263.74),
    ("ETH", 2684.40),
    ("SOL", 148.20),
    ("WLFI", 0.082),
    ("PORTAL", 0.44),
    ("ZEC", 38.10),
    ("XRP", 1.42),
    ("HYPE", 19.65),
    ("DOGE", 0.241),
    ("SUI", 2.18),
    ("AVAX", 28.90),
    ("LINK", 15.70),
    ("ARB", 0.79),
    ("PAXG", 2740.00),
]


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def seed_all(conn: sqlite3.Connection) -> None:
    now = datetime.now(timezone.utc)

    # 1. Seed default anon settings
    conn.execute(
        """
        INSERT OR IGNORE INTO user_settings (
            user_id, uppercase_headlines, compact_view, grouped_alerts,
            clock_times, show_share, highlight_threshold, theme, pro_preview
        ) VALUES ('anon', 0, 0, 1, 0, 1, 88, 'dark', 0)
        """
    )

    # 2. Seed alerts if empty (including <5m breaking alerts to showcase 5m delay vs Pro live)
    count = conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
    if count == 0:
        sample_alerts = [
            ("RT01brk", "FEDERAL RESERVE GOVERNOR SIGNALS DATA-DEPENDENT PAUSE BEFORE DECEMBER RATE VOTE", "Finance", "RTRS", "reuters.com", 2, "Fed officials emphasize incoming payroll and CPI prints before committing to another 25 bps move.", "USD", "up", 91, 93, 88, 64, 92, 18, ["DXY", "SPY", "TLT"], ["Central Banks", "Rates"], "United States", 2, 1),
            ("RT02cry", "BITCOIN SPOT ETFS RECORD $640 MILLION IN SINGLE-DAY NET INFLOWS LED BY IBIT", "Crypto", "BLOCK", "theblock.co", 1, "Institutional demand accelerates as spot Bitcoin ETFs post their strongest inflow session of the month.", "BTC", "up", 89, 90, 84, 95, 76, 34, ["BTC", "IBIT", "FBTC"], ["Crypto", "ETFs"], "United States", 4, 1),
            ("NB1Ohes", "WORLD LIBERTY FINANCIAL, BACKED BY TRUMP, BLAMES BINANCE FOR TOKEN'S MORE THAN 50% DROP", "Crypto", "CNBC", "cnbc.com", 0, "Trump-backed World Liberty Financial blames Binance after crypto token falls more than 50%.", "Crypto", "down", 52, 76, 57, 52, 42, 3, ["WLFI", "BNB", "BTC"], ["Crypto", "Business"], "United States", 53, 0),
            ("WG01mus", "ELON MUSK ACCUSES USAID OF USING TAXPAYER MONEY TO BUY INFLUENCE OVER THOUSANDS OF JOURNALISTS", "Politics", "X", "x.com", 0, "Social posts spark renewed congressional debate over federal media grants and agency oversight.", "Market", "neutral", 76, 82, 91, 14, 48, 0, ["TSLA"], ["Politics", "Media"], "United States", 50, 0),
            ("WG02kus", "JARED KUSHNER REPORTEDLY LEFT $32 MILLION STAKE IN US DEFENSE FIRM BENEFITING FROM CONFLICTS HE MEDIATED", "Politics", "X", "x.com", 0, "Disclosure filings trigger ethics scrutiny across Senate oversight committees.", "Defense", "down", 74, 78, 82, 8, 55, 0, ["LMT", "RTX"], ["Politics", "Defense"], "United States", 62, 0),
            ("WG03wpo", "IRAN USED ELON MUSK'S STARLINK TO AID ATTACKS ON US", "Politics", "WAPO", "washingtonpost.com", 1, "Intelligence report examines unauthorized satellite terminals routed through third-party resellers.", "Tech", "down", 79, 81, 85, 10, 62, 0, ["TSLA"], ["Politics", "Tech"], "United States", 68, 0),
            ("WG04blk", "WLFI HITS RECORD LOW AS TRUMP-BACKED PROJECT PROPS UP LOAN ON PROTOCOL ITS CTO CO-FOUNDED", "Crypto", "BLOCK", "theblock.co", 0, "On-chain data shows collateral top-ups following steep intraday drawdown.", "Crypto", "down", 72, 77, 74, 84, 45, 11, ["WLFI", "ETH"], ["Crypto", "DeFi"], "United States", 75, 0),
            ("WG05cbs", "COLLEGE BOARD SAYS CYBERATTACK HITS DURING COLLEGE APPLICATION SEASON", "Tech", "CBS IND", "cbsnews.com", 0, "Portals remain operational while security teams investigate unauthorized API access.", "Tech", "down", 68, 76, 70, 5, 64, 0, ["CRWD", "PANW"], ["Tech", "Cybersecurity"], "United States", 82, 0),
            ("WG06nvd", "JENSEN HUANG FACES CONGRESS; NVIDIA GAVE $25 MILLION TO WHITE HOUSE EXPANSION FUND", "Stocks", "FORTUNE", "fortune.com", 0, "Lawmakers question export controls, AI compute demand, and corporate lobbying disclosures.", "NVDA", "down", 77, 80, 79, 12, 86, 0, ["NVDA", "AMD", "SMCI"], ["Stocks", "AI", "Politics"], "United States", 89, 0),
            ("WG07sky", "NETANYAHU OFFERS TO RESIGN IF COALITION BACKS EMERGENCY SECURITY PACT", "Politics", "SKY NYP", "news.sky.com", 1, "Regional markets react as coalition leaders hold emergency late-night talks.", "Oil", "up", 83, 85, 88, 22, 60, 4, ["USO", "GLD"], ["Politics", "Geopolitics"], "Israel", 115, 0),
            ("WG08fed", "TREASURY YIELDS CLIMB ABOVE 4.42% AFTER STRONG DURABLE GOODS REVISION", "Finance", "BBG", "bloomberg.com", 2, "10-year Treasury yield jumps 7 bps as bond traders pare back Q1 easing bets.", "Bonds", "down", 88, 89, 76, 48, 90, 9, ["TLT", "DXY", "BTC"], ["Finance", "Bonds"], "United States", 130, 0),
            ("WG09eth", "ETHEREUM FOUNDATION PUBLISHES PECTRA CLIENT INTEROP TIMELINE FOR TESTNETS", "Crypto", "COINDESK", "coindesk.com", 1, "Core devs confirm EIP-7702 and blob throughput increases ahead of mainnet shadow fork.", "ETH", "up", 75, 79, 68, 88, 35, 12, ["ETH", "ARB", "OP"], ["Crypto", "Ethereum"], "Global", 145, 0),
            ("WG10apl", "APPLE EXPANDS ON-DEVICE GEMINI & SILICON AI STACK FOR NEXT-GEN MACBOOK PRO LINEUP", "Tech", "CNBC", "cnbc.com", 1, "Supply chain checks point to higher neural engine bandwidth and unified memory tiers.", "AAPL", "up", 84, 86, 81, 15, 84, 0, ["AAPL", "TSM"], ["Tech", "Stocks"], "United States", 160, 0),
            ("WG11sol", "SOLANA DEX VOLUME SURPASSES $4.8 BILLION IN 24 HOURS AMID MEMECOIN ROTATION", "Crypto", "DEFILLAMA", "defillama.com", 0, "Raydium and Orca capture 72% of spot decentralized exchange activity.", "SOL", "up", 71, 76, 73, 86, 30, 14, ["SOL", "JUP"], ["Crypto", "DeFi"], "Global", 180, 0),
            ("WG12oil", "SAUDI ARAMCO SIGNALS TIGHTER DECEMBER ASIAN CRUDE ALLOCATIONS AHEAD OF OPEC+ TALKS", "Finance", "RTRS", "reuters.com", 1, "Brent crude firms 1.8% on expectations of extended voluntary supply discipline.", "Oil", "up", 80, 82, 69, 18, 83, 2, ["USO", "XOM"], ["Finance", "Energy"], "Saudi Arabia", 210, 0),
            ("WG13msf", "MICROSOFT COMMITS $14 BILLION TO EUROPEAN SOVEREIGN AI DATA CENTERS", "Stocks", "FT", "ft.com", 1, "Cloud division targets regulated financial and public-sector workloads across Germany and France.", "MSFT", "up", 79, 81, 72, 10, 88, 0, ["MSFT", "NVDA"], ["Stocks", "Tech"], "European Union", 240, 0),
            ("WG14sec", "SEC APPROVES STREAMLINED CUSTODY GUIDANCE FOR REGISTERED BROKER-DEALERS HOLDING TOKENIZED TREASURIES", "Crypto", "WSJ", "wsj.com", 2, "Milestone rule opens balance-sheet distribution for tokenized money market funds.", "Crypto", "up", 92, 94, 89, 96, 91, 29, ["BTC", "ETH", "ONDO"], ["Crypto", "Regulation", "Finance"], "United States", 275, 1),
            ("WG15tsl", "TESLA AUTONOMOUS FLEET LOGS 40 MILLION PAID MILES IN TEXAS PILOT EXPANSION", "Stocks", "CNBC", "cnbc.com", 0, "Shares climb 3.4% pre-market following regulatory safety filing.", "TSLA", "up", 82, 84, 87, 16, 85, 0, ["TSLA"], ["Stocks", "Tech"], "United States", 310, 0),
            ("WG16boj", "BANK OF JAPAN GOVERNOR UEDA WARNS WAGE MOMENTUM SUPPORTS FURTHER POLICY NORMALIZATION", "Finance", "NIKKEI", "asia.nikkei.com", 1, "USD/JPY slides 0.9% as JGB 10-year yields test multi-year highs.", "JPY", "up", 86, 87, 74, 42, 88, 8, ["USDJPY", "EWJ"], ["Central Banks", "Finance"], "Japan", 345, 0),
            ("WG17hyp", "HYPERLIQUID OPEN INTEREST HITS NEW ALL-TIME HIGH OF $3.9 BILLION", "Crypto", "BLOCK", "theblock.co", 0, "Perpetual futures traders shift volume on-chain following high-volatility BTC swings.", "HYPE", "up", 70, 76, 75, 84, 38, 10, ["HYPE", "BTC"], ["Crypto", "Derivatives"], "Global", 390, 0),
            ("WG18amd", "AMD UNVEILS MI400 RACK-SCALE ACCELERATOR BENCHMARKS FOR 2027 HYPERSCALER DEPLOYMENTS", "Tech", "VERGE", "theverge.com", 0, "New HBM4 memory subsystem narrows inference latency gap in frontier models.", "AMD", "up", 78, 80, 77, 11, 82, 0, ["AMD", "NVDA"], ["Tech", "Stocks"], "United States", 430, 0),
            ("WG19gold", "CENTRAL BANKS ADDED 94 TONNES OF GOLD RESERVES IN OCTOBER, WGC DATA SHOWS", "Finance", "BBG", "bloomberg.com", 0, "Emerging market reserve diversification pushes sovereign buying streak to 17 months.", "Gold", "up", 77, 79, 66, 35, 80, 5, ["GLD", "BTC"], ["Finance", "Commodities"], "Global", 480, 0),
            ("WG20eu", "EU PARLIAMENT ADVANCES FAST-TRACK SEMICONDUCTOR SUBSIDY PACKAGE FOR SUB-2NM FABS", "Politics", "POLITICO", "politico.eu", 0, "Funding stream targets ASML lithography supply chain partners.", "ASML", "up", 69, 75, 62, 8, 74, 0, ["ASML"], ["Politics", "Tech"], "European Union", 540, 0),
            ("WG21str", "MICROSTRATEGY PRICING $1.75B CONVERTIBLE NOTES AT 0% COUPON TO ACQUIRE MORE BITCOIN", "Crypto", "BBG", "bloomberg.com", 2, "Upsized offering reflects strong institutional appetite for BTC-linked volatility.", "BTC", "up", 90, 91, 90, 95, 87, 31, ["MSTR", "BTC"], ["Crypto", "Stocks"], "United States", 610, 1),
            ("WG22g20", "G20 FINANCE MINISTERS AGREE ON CROSS-BORDER STABLECOIN SETTLEMENT REPORTING STANDARDS", "Finance", "FT", "ft.com", 1, "Framework sets reserve attestation rules for dollar-backed payment tokens by mid-2027.", "Crypto", "neutral", 81, 83, 71, 80, 82, 12, ["USDC", "USDT"], ["Finance", "Crypto", "Politics"], "Global", 690, 0),
            ("WG23wlf", "TRUMP-LINKED WLFI CRYPTO TOKEN HITS RECORD LOWS AFTER 50% PLUNGE", "Crypto", "FORBES", "forbes.com", 3, "Sharp selloff sparks liquidity concerns across thinly traded decentralized pools.", "WLFI", "down", 65, 76, 78, 76, 48, 6, ["WLFI"], ["Crypto"], "United States", 720, 0),
            ("WG24usd", "TRUMP FAMILY'S WORLD LIBERTY FINANCIAL USD1 STABLECOIN LOSES DOLLAR PEG, FALLS TO $0.9790", "Crypto", "X", "x.com", 0, "Arbitrageurs step in across major pools as redemption queues clear.", "WLFI", "down", 73, 78, 82, 85, 44, 9, ["WLFI", "USD1"], ["Crypto"], "United States", 840, 0),
            ("WG25drop", "TRUMP FAMILY'S WORLD LIBERTY FINANCIAL TOKEN WLFI DROPS MORE THAN 35% IN 15 MINUTES", "Crypto", "X", "x.com", 0, "Liquidation cascade wipes out leveraged long positions across centralized and DEX venues.", "WLFI", "down", 71, 77, 80, 82, 41, 8, ["WLFI"], ["Crypto"], "United States", 960, 0),
        ]
        for row in sample_alerts:
            (
                aid, title, cat, src_name, src_dom, extra_cnt, summary,
                imp_asset, imp_dir, imp_all, imp_feed, eng, cry, biz, mov,
                tickers, topics, country, mins_ago, is_brk
            ) = row
            pub_at = _iso(now - timedelta(minutes=mins_ago))
            conn.execute(
                """
                INSERT INTO alerts (
                    id, title, category, source_name, source_domain, source_url,
                    extra_sources_count, summary, impact_asset, impact_direction,
                    importance_overall, importance_feed, engagement_score,
                    crypto_score, business_score, moves_crypto, tickers_json,
                    topics_json, country, published_at, is_breaking
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    aid, title, cat, src_name, src_dom, f"https://{src_dom}/news/{aid}",
                    extra_cnt, summary, imp_asset, imp_dir, imp_all, imp_feed, eng,
                    cry, biz, mov, json.dumps(tickers), json.dumps(topics), country, pub_at, is_brk
                ),
            )

    # 3. Seed economic calendar
    if conn.execute("SELECT COUNT(*) FROM economic_events").fetchone()[0] == 0:
        today = now.date()

        def _next_weekday(start, weekday: int, min_days: int = 7):
            """First date >= start+min_days falling on weekday (Mon=0)."""
            d = start + timedelta(days=min_days)
            while d.weekday() != weekday:
                d += timedelta(days=1)
            return d

        # FOMC decisions land on Wednesdays; a seeded Sunday decision reads as fake.
        fed_day = _next_weekday(today, 2)
        cal_events = [
            ("cal1", "OPEC+ voluntary-cut producers' meeting", "Economy", "SA", today + timedelta(days=1), "TBA", 65, "", "", "", 0, "upcoming"),
            ("cal2", "OPEC+ ministerial meeting", "Economy", "GLOBAL", today + timedelta(days=1), "14:00", 72, "", "", "", 0, "upcoming"),
            ("cal3", "US ISM manufacturing PMI November 2026", "Economy", "US", today + timedelta(days=3), "16:00", 78, "55.2", "55.5", "", 0, "upcoming"),
            ("cal4", "US ISM services PMI November 2026", "Economy", "US", today + timedelta(days=5), "16:00", 74, "54.8", "54.5", "", 0, "upcoming"),
            ("cal5", "US employment report November 2026", "Economy", "US", today + timedelta(days=6), "14:30", 92, "90K", "165K", "", 1, "upcoming"),
            ("cal6", "US initial jobless claims", "Economy", "US", today + timedelta(days=5), "14:30", 70, "218K", "215K", "", 1, "upcoming"),
            ("cal7", "Fed policy decision", "Central banks", "US", fed_day, "20:00", 98, "4.25%", "4.50%", "", 1, "upcoming"),
            ("cal8", "Fed press conference", "Central banks", "US", fed_day, "20:30", 95, "", "", "", 0, "upcoming"),
            ("cal9", "US CPI November 2026", "Economy", "US", today + timedelta(days=12), "14:30", 96, "2.6%", "2.5%", "", 1, "upcoming"),
            ("cal10", "China trade balance", "Economy", "CN", today + timedelta(days=9), "04:00", 71, "$88.4B", "$95.7B", "", 1, "upcoming"),
            ("cal11", "ECB monetary policy statement", "Central banks", "EU", today + timedelta(days=14), "14:15", 89, "2.75%", "3.00%", "", 1, "upcoming"),
            ("cal12", "Bitcoin monthly options expiry ($4.2B notional)", "Crypto", "GLOBAL", today + timedelta(days=2), "08:00", 68, "", "", "", 0, "upcoming"),
            ("cal13", "SEC digital asset roundtable", "Crypto", "US", today + timedelta(days=4), "17:00", 66, "", "", "", 0, "upcoming"),
            ("cal14", "US PPI final demand MoM", "Economy", "US", today + timedelta(days=13), "14:30", 81, "0.2%", "0.3%", "", 1, "upcoming"),
            ("cal15", "Broadcom Q4 earnings call", "Stocks", "US", today + timedelta(days=7), "22:00", 73, "$1.42", "$1.24", "", 0, "upcoming"),
        ]
        for eid, title, cat, ctry, d, tm, imp, fcst, prev, act, live_rel, st in cal_events:
            conn.execute(
                """
                INSERT INTO economic_events (
                    id, title, category, country, event_date, event_time,
                    importance, forecast, previous, actual, is_live_release, status
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (eid, title, cat, ctry, d.isoformat(), tm, imp, fcst, prev, act, live_rel, st),
            )

    # 4. Seed live releases
    if conn.execute("SELECT COUNT(*) FROM live_releases").fetchone()[0] == 0:
        releases = [
            ("rel1", "US Initial Jobless Claims", "US", "Economy", _iso(now - timedelta(days=2, hours=4)), "215K", "220K", "219K", "-5K beat", "positive", "released"),
            ("rel2", "US Core PCE Price Index YoY", "US", "Economy", _iso(now - timedelta(days=1, hours=6)), "2.7%", "2.7%", "2.6%", "In line", "neutral", "released"),
            ("rel3", "US Q3 GDP Second Estimate", "US", "Economy", _iso(now - timedelta(days=1, hours=8)), "2.9%", "2.8%", "2.8%", "+0.1% beat", "positive", "released"),
            ("rel4", "EU Harmonized CPI YoY Flash", "EU", "Economy", _iso(now - timedelta(hours=12)), "2.3%", "2.2%", "2.0%", "+0.1% hot", "negative", "released"),
            ("rel5", "US Employment Report (NFP)", "US", "Economy", _iso(now + timedelta(days=6)), "", "90K", "165K", "Scheduled", "neutral", "upcoming"),
            ("rel6", "Fed Policy Decision (FOMC)", "US", "Central banks", _iso(datetime.combine(fed_day, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=20)), "", "4.25%", "4.50%", "Scheduled", "neutral", "upcoming"),
            ("rel7", "US CPI YoY", "US", "Economy", _iso(now + timedelta(days=12)), "", "2.6%", "2.5%", "Scheduled", "neutral", "upcoming"),
            ("rel8", "China Trade Balance", "CN", "Economy", _iso(now + timedelta(days=9)), "", "$88.4B", "$95.7B", "Scheduled", "neutral", "upcoming"),
        ]
        conn.executemany(
            """
            INSERT INTO live_releases (
                id, indicator, country, category, release_at, actual,
                forecast, previous, delta_text, impact, status
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
            """,
            releases,
        )

    # 5. Seed liquidations (24h rich distribution across 12 exchanges & top tokens)
    if conn.execute("SELECT COUNT(*) FROM liquidations").fetchone()[0] == 0:
        rng = random.Random(20261128)
        weights = [0.35, 0.18, 0.13, 0.05, 0.03, 0.025, 0.02, 0.025, 0.02, 0.015, 0.015, 0.012, 0.01, 0.01]
        ex_weights = [0.24, 0.21, 0.16, 0.12, 0.07, 0.06, 0.04, 0.03, 0.025, 0.02, 0.015, 0.01]
        rows = []
        for idx in range(360):
            sym, px = rng.choices(ASSETS, weights=weights, k=1)[0]
            ex = rng.choices(EXCHANGES, weights=ex_weights, k=1)[0]
            side = "Long" if rng.random() < 0.74 else "Short"
            # Realistic cluster sizes so total 24h scales naturally
            base_usd = rng.paretovariate(1.35) * 4200.0
            if sym == "BTC":
                base_usd *= 4.5
            elif sym == "ETH":
                base_usd *= 2.8
            elif sym == "WLFI":
                base_usd *= 2.2
            usd_val = round(min(base_usd, 1_850_000.0), 2)
            exec_px = round(px * rng.uniform(0.985, 1.015), 5 if px < 1 else 2)
            qty = round(usd_val / max(exec_px, 1e-6), 4)
            mins_ago = rng.uniform(1.0, 1435.0)
            occ = _iso(now - timedelta(minutes=mins_ago))
            rows.append((f"liq_{idx:04d}", sym, ex, side, qty, exec_px, usd_val, occ))
        conn.executemany(
            """
            INSERT INTO liquidations (id, symbol, exchange, side, quantity, price, usd_value, occurred_at)
            VALUES (?,?,?,?,?,?,?,?)
            """,
            rows,
        )

    # 6. Seed Bitcoin blocks
    if conn.execute("SELECT COUNT(*) FROM btc_blocks").fetchone()[0] == 0:
        base_height = 972348
        blocks = []
        for i in range(18):
            h = base_height - i
            btime = 560 + ((i * 73) % 210) - 90
            mined = _iso(now - timedelta(minutes=i * 9 + 2))
            tx_cnt = 2600 + ((i * 419) % 1400)
            sz = 1_450_000 + ((i * 81913) % 450_000)
            fake_hash = f"0000000000000000000{(0x94a1f + i * 7919):05x}c7e8d{i:02d}a41b8f"
            blocks.append((h, fake_hash, tx_cnt, sz, 3.125, btime, mined))
        conn.executemany(
            """
            INSERT INTO btc_blocks (height, hash, tx_count, size_bytes, reward_btc, block_time_s, mined_at)
            VALUES (?,?,?,?,?,?,?)
            """,
            blocks,
        )

    # 7. Seed Treasury debt reports
    if conn.execute("SELECT COUNT(*) FROM treasury_reports").fetchone()[0] == 0:
        reports = [
            ("2026-11-27", None, 40.822, 51.23, "Pending"),
            ("2026-11-25", 40.771, 40.773, -22.59, "Published"),
            ("2026-11-24", 40.793, 40.794, 65.95, "Published"),
            ("2026-11-23", 40.727, 40.722, 16.94, "Published"),
            ("2026-11-20", 40.710, 40.714, 0.636, "Published"),
            ("2026-11-19", 40.710, 40.714, 19.01, "Published"),
            ("2026-11-18", 40.691, 40.695, -24.18, "Published"),
            ("2026-11-17", 40.715, 40.715, 52.53, "Published"),
            ("2026-11-16", 40.662, 40.655, 45.74, "Published"),
            ("2026-11-13", 40.617, 40.610, 8.17, "Published"),
        ]
        conn.executemany(
            """
            INSERT INTO treasury_reports (report_date, reported_debt_t, estimate_debt_t, daily_change_b, status)
            VALUES (?,?,?,?,?)
            """,
            reports,
        )

    conn.commit()
