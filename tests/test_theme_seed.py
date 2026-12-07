"""Theme definition seeding: defaults apply once, and re-apply on a version bump."""

from __future__ import annotations

from pathlib import Path

import pytest

from api import db
from api.db import get_conn, init_db


@pytest.fixture()
def temp_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TAPE_PULSE_DB_PATH", str(tmp_path / "test-seed.db"))


def _theme_name(theme_key: str) -> str:
    conn = get_conn()
    try:
        return conn.execute(
            "SELECT display_name FROM theme_definitions WHERE theme_key = ?", (theme_key,)
        ).fetchone()[0]
    finally:
        conn.close()


def test_theme_seed_only_reseeds_on_version_bump(temp_db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    conn = get_conn()
    init_db(conn)
    conn.close()

    conn = get_conn()
    conn.execute("UPDATE theme_definitions SET display_name = 'Custom Name' WHERE theme_key = 'fed_rates'")
    conn.commit()
    conn.close()

    # Same version: the customized row is preserved.
    conn = get_conn()
    init_db(conn)
    conn.close()
    assert _theme_name("fed_rates") == "Custom Name"

    # Version bump: defaults win again.
    monkeypatch.setattr(db, "THEME_SEED_VERSION", db.THEME_SEED_VERSION + 1)
    conn = get_conn()
    init_db(conn)
    conn.close()
    assert _theme_name("fed_rates") == "Fed & Rates"
