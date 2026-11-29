from datetime import datetime, timedelta, timezone
from typing import Any
from api.db import get_conn


def compute_osint_stress_index(macro_tickers: list[dict[str, Any]], geo_polymarket: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute 0-100 OSINT Geopolitical & Market Stress Index from live market + wire + Polymarket signals."""
    vix = next((t.get("price") for t in macro_tickers if t.get("symbol") == "VIX"), None)
    gold_chg = float(next((t.get("change_pct", 0.0) for t in macro_tickers if t.get("symbol") == "GOLD"), 0.0) or 0.0)
    oil_chg = float(next((t.get("change_pct", 0.0) for t in macro_tickers if t.get("symbol") == "WTI OIL"), 0.0) or 0.0)

    cutoff_iso = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    conn = get_conn()
    try:
        geo_count = conn.execute(
            "SELECT COUNT(*) FROM alerts WHERE published_at >= ? AND category IN ('Politics', 'Energy') AND importance_overall >= 70",
            (cutoff_iso,),
        ).fetchone()[0]
    finally:
        conn.close()

    vol_score = min(25, max(0, round((float(vix) - 12.0) * 1.2))) if vix else 10
    haven_score = min(25, max(0, round((abs(gold_chg) + abs(oil_chg)) * 3.5)))
    wire_score = min(25, round(geo_count * 1.5))

    avg_yes = 0.0
    if geo_polymarket:
        top3 = geo_polymarket[:3]
        avg_yes = sum(float(m.get("yes_pct", 0.0) or 0.0) for m in top3) / len(top3)
    poly_score = min(25, round(avg_yes * 0.25)) if geo_polymarket else 8

    total = vol_score + haven_score + wire_score + poly_score
    tier = "Critical" if total >= 75 else "High" if total >= 55 else "Elevated" if total >= 35 else "Low"

    return {
        "score": total,
        "tier": tier,
        "factors": [
            {"name": "Volatility (VIX)", "detail": f"VIX {vix}" if vix else "VIX N/A", "score": vol_score},
            {"name": "Safe-Haven & Energy", "detail": f"Gold {gold_chg:+.2f}%, Oil {oil_chg:+.2f}%", "score": haven_score},
            {"name": "Geo/Energy Wire (24h)", "detail": f"{geo_count} high-signal alerts", "score": wire_score},
            {"name": "Polymarket Geo Tension", "detail": f"Top-3 avg {avg_yes:.1f}%", "score": poly_score},
        ],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
