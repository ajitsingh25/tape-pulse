"""Sliding-window rate limiting using the `limits` library for auth and AI endpoints.

`limits` is the canonical Python rate-limiting library (also used by `slowapi`).
It replaces the hand-rolled in-memory deque implementation with a battle-tested
strategy while keeping the same `check(key, limit, window_seconds)` interface.
"""

from __future__ import annotations

import threading

from fastapi import HTTPException, Request
from limits import parse_many
from limits.storage import MemoryStorage
from limits.strategies import MovingWindowRateLimiter

_storage = MemoryStorage()
_storage_lock = threading.Lock()
_limiter = MovingWindowRateLimiter(_storage)


def _rate_string(limit: int, window_seconds: int) -> str:
    """Convert limit + window to a `limits`-compatible rate string.

    `limits` accepts units of second/minute/hour/day, so we normalize arbitrary
    windows to the largest matching unit (all current call sites use 60s).
    """
    for unit, seconds in (("day", 86_400), ("hour", 3_600), ("minute", 60), ("second", 1)):
        if window_seconds % seconds == 0:
            count = limit * (window_seconds // seconds)
            label = unit if count == 1 else f"{unit}s"
            return f"{count} per {label}"
    return f"{limit} per {window_seconds} seconds"


class SlidingWindowLimiter:
    """Thread-safe sliding window rate limiter keyed by client identifier."""

    def check(self, key: str, limit: int, window_seconds: int) -> None:
        rate = parse_many(_rate_string(limit, window_seconds))[0]
        with _storage_lock:
            allowed = _limiter.hit(rate, key)
        if not allowed:
            retry_after = max(1, window_seconds)
            raise HTTPException(
                status_code=429,
                detail=f"Rate limit exceeded. Try again in {retry_after}s.",
                headers={"Retry-After": str(retry_after)},
            )

    def reset(self) -> None:
        # In-memory storage is process-local; kept for interface compatibility.
        return


rate_limiter = SlidingWindowLimiter()


def client_ip(request: Request) -> str:
    """Extract best-effort client IP respecting reverse-proxy headers.

    Uses the right-most X-Forwarded-For entry: trusted proxies append the
    address they saw, while earlier entries are client-supplied and spoofable.
    """
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if parts:
            return parts[-1]
    if request.client and request.client.host:
        return request.client.host
    return "unknown"
