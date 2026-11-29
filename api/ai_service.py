import json
import os
import time
from pathlib import Path
from typing import Any
import httpx
from api.db import get_conn

_BRIEF_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
CACHE_TTL = 300.0
NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
MODEL_NAME = "nvidia/nemotron-3.5-bolt-e4b"
TIMEOUT = 15.0


def _load_nvidia_key() -> str:
    """Load NVIDIA API key from env or workspace .env without printing it."""
    key = os.environ.get("NVIDIA_API_KEY", "").strip()
    if key:
        return key
    env_path = Path("/Users/ajitsingh/stories/.env")
    if env_path.exists():
        try:
            for line in env_path.read_text().splitlines():
                s = line.strip()
                if s.startswith("NVIDIA_API_KEY="):
                    return s.split("=", 1)[1].strip().strip('"').strip("'")
        except Exception:
            pass
    return ""


async def _call_nim_json(prompt: str, system: str) -> dict[str, Any]:
    """Call NVIDIA NIM chat completions and parse JSON response."""
    api_key = _load_nvidia_key()
    if not api_key:
        raise RuntimeError("NVIDIA_API_KEY not configured")
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    payload = {
        "model": MODEL_NAME,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": prompt},
        ],
        "max_tokens": 500,
        "temperature": 0.2,
    }
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        resp = await client.post(NVIDIA_API_URL, headers=headers, json=payload)
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"].strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[1].rsplit("```", 1)[0].strip()
    return json.loads(content)


async def generate_market_brief(category: str = "All", refresh: bool = False) -> dict[str, Any]:
    """Generate a cached executive market brief from the latest headlines."""
    now = time.time()
    cached = _BRIEF_CACHE.get(category)
    if not refresh and cached and (now - cached[0] < CACHE_TTL):
        return cached[1]

    conn = get_conn()
    try:
        if category == "All":
            rows = conn.execute(
                "SELECT source_name, title, category FROM alerts ORDER BY published_at DESC LIMIT 12"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT source_name, title, category FROM alerts WHERE category = ? ORDER BY published_at DESC LIMIT 12",
                (category,),
            ).fetchall()
    finally:
        conn.close()

    if not rows:
        return {"summary": "No recent stories available.", "bullets": [], "tone": "Mixed", "mode": "fallback", "alert_count": 0}

    headlines = [f"- [{r['source_name']}] {r['title']}" for r in rows]
    try:
        parsed = await _call_nim_json(
            prompt=f"Category: {category}\nHeadlines:\n" + "\n".join(headlines),
            system=(
                "You are a senior macro & markets editor. Return ONLY valid JSON with keys: "
                '"summary" (2 concise sentences), "bullets" (array of 3 short driver strings), '
                '"tone" (one of Bullish, Bearish, Mixed, Cautious).'
            ),
        )
        result = {
            "summary": str(parsed.get("summary", "")),
            "bullets": [str(b) for b in (parsed.get("bullets") or [])[:4]],
            "tone": str(parsed.get("tone", "Mixed")),
            "mode": "nvidia-nim",
            "alert_count": len(rows),
        }
        _BRIEF_CACHE[category] = (now, result)
        return result
    except Exception:
        return {
            "summary": f"Top {len(rows)} stories across {category} markets and geopolitics.",
            "bullets": [f"{r['source_name']}: {r['title']}" for r in rows[:3]],
            "tone": "Mixed",
            "mode": "fallback",
            "alert_count": len(rows),
        }


async def analyze_alert(alert_id: str) -> dict[str, Any]:
    """Generate 3 concise takeaways and asset impact note for a single alert."""
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT id, title, summary, source_name, category, country, impact_asset FROM alerts WHERE id = ?",
            (alert_id,),
        ).fetchone()
    finally:
        conn.close()

    if not row:
        return {"alert_id": alert_id, "takeaways": [], "impact_note": "Alert not found.", "mode": "fallback"}

    try:
        parsed = await _call_nim_json(
            prompt=(
                f"Source: {row['source_name']} ({row['category']}, {row['country']})\n"
                f"Title: {row['title']}\nSummary: {row['summary']}"
            ),
            system=(
                "You are a financial news analyst. Return ONLY valid JSON with keys: "
                '"takeaways" (array of 3 concise bullet strings), '
                '"impact_note" (1 short sentence on affected tickers, sectors, or macro assets).'
            ),
        )
        return {
            "alert_id": alert_id,
            "takeaways": [str(t) for t in (parsed.get("takeaways") or [])[:3]],
            "impact_note": str(parsed.get("impact_note", "")),
            "mode": "nvidia-nim",
        }
    except Exception:
        return {
            "alert_id": alert_id,
            "takeaways": [row["summary"] or row["title"]],
            "impact_note": f"Primary asset focus: {row['impact_asset']}",
            "mode": "fallback",
        }
