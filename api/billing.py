"""Stripe Checkout, Billing Portal, and webhook verification helpers."""

from __future__ import annotations

import hashlib
import hmac
import os
import time
from typing import Any

import httpx

STRIPE_API = "https://api.stripe.com/v1"


def stripe_config() -> dict[str, str]:
    return {
        "secret_key": os.environ.get("STRIPE_SECRET_KEY", "").strip(),
        "webhook_secret": os.environ.get("STRIPE_WEBHOOK_SECRET", "").strip(),
        "price_monthly": os.environ.get("STRIPE_PRICE_ID_MONTHLY", "").strip(),
        "price_yearly": os.environ.get("STRIPE_PRICE_ID_YEARLY", "").strip(),
    }


def is_stripe_configured() -> bool:
    cfg = stripe_config()
    return bool(cfg["secret_key"] and (cfg["price_monthly"] or cfg["price_yearly"]))


def is_dev_mode() -> bool:
    return os.environ.get("TAPE_PULSE_DEV_MODE", "").strip() == "1"


async def create_checkout_session(
    *,
    user_id: str,
    email: str,
    customer_id: str,
    interval: str,
    success_url: str,
    cancel_url: str,
) -> dict[str, Any]:
    cfg = stripe_config()
    price_id = cfg["price_yearly"] if interval == "yearly" and cfg["price_yearly"] else cfg["price_monthly"] or cfg["price_yearly"]
    if not cfg["secret_key"] or not price_id:
        raise RuntimeError("Stripe billing is not configured on the server")

    form: dict[str, str] = {
        "mode": "subscription",
        "line_items[0][price]": price_id,
        "line_items[0][quantity]": "1",
        "success_url": success_url,
        "cancel_url": cancel_url,
        "client_reference_id": user_id,
        "metadata[user_id]": user_id,
    }
    if customer_id:
        form["customer"] = customer_id
    else:
        form["customer_email"] = email

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{STRIPE_API}/checkout/sessions",
            data=form,
            auth=(cfg["secret_key"], ""),
        )
        resp.raise_for_status()
        return resp.json()


async def create_portal_session(*, customer_id: str, return_url: str) -> dict[str, Any]:
    cfg = stripe_config()
    if not cfg["secret_key"] or not customer_id:
        raise RuntimeError("Stripe customer portal is not available")

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{STRIPE_API}/billing_portal/sessions",
            data={"customer": customer_id, "return_url": return_url},
            auth=(cfg["secret_key"], ""),
        )
        resp.raise_for_status()
        return resp.json()


def verify_stripe_signature(payload: bytes, sig_header: str, secret: str, tolerance_seconds: int = 300) -> bool:
    """Verify Stripe-Signature header using HMAC-SHA256."""
    if not sig_header or not secret:
        return False
    parts: dict[str, list[str]] = {}
    for item in sig_header.split(","):
        if "=" in item:
            k, v = item.strip().split("=", 1)
            parts.setdefault(k, []).append(v)
    timestamps = parts.get("t", [])
    signatures = parts.get("v1", [])
    if not timestamps or not signatures:
        return False
    try:
        ts = int(timestamps[0])
    except ValueError:
        return False
    if abs(int(time.time()) - ts) > tolerance_seconds:
        return False

    signed_payload = f"{ts}.".encode() + payload
    expected = hmac.new(secret.encode(), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in signatures)
