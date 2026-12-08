"""Shared test defaults: deterministic, offline, with demo data seeded."""

import pytest


@pytest.fixture(autouse=True)
def _default_test_env(monkeypatch: pytest.MonkeyPatch) -> None:
    # Individual fixtures may override the DB path; these defaults apply to all.
    monkeypatch.setenv("TAPE_PULSE_DISABLE_BG", "1")
    monkeypatch.setenv("TAPE_PULSE_SEED_DEMO", "1")
