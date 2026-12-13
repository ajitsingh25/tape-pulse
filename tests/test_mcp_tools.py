"""MCP tool response shape tests."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.mcp_server import MCP_TOOLS, execute_mcp_tool


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-mcp.db"))
    from api.main import app

    with TestClient(app) as tc:
        yield tc


def test_tool_catalog_lists_all_tools() -> None:
    names = {t["name"] for t in MCP_TOOLS}
    assert names == {
        "get_realtime_wire",
        "get_liquidation_heatmap",
        "get_osint_risk_signals",
        "get_macro_calendar",
        "get_ai_market_brief",
        "get_market_playbook",
        "get_macro_conviction",
    }


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("name", "args", "expected_key"),
    [
        ("get_realtime_wire", {"limit": 3}, "items"),
        ("get_liquidation_heatmap", {"window": "24h"}, "total_usd"),
        ("get_osint_risk_signals", {}, "polymarket"),
        ("get_macro_calendar", {"limit": 3}, "items"),
        ("get_ai_market_brief", {}, "summary"),
        ("get_market_playbook", {}, "regime"),
        ("get_macro_conviction", {}, "themes"),
    ],
)
async def test_tool_shapes(client: TestClient, name: str, args: dict, expected_key: str) -> None:
    result = await execute_mcp_tool(name, args)
    assert isinstance(result, dict)
    assert expected_key in result
