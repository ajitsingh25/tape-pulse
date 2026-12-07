"""SSRF guard for URLs controlled by users or external feeds.

Resolution failures are rejected (fail closed), and every resolved address
must be globally routable - ``is_private`` alone misses ranges such as CGNAT
100.64.0.0/10 or 192.0.0.0/24.
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse


def _ensure_global_ip(address: str) -> None:
    ip = ipaddress.ip_address(address)
    if not ip.is_global:
        raise ValueError("URL host resolves to a non-public IP address")


def validate_public_url(url: str) -> str:
    """Return the URL when it targets a public host, else raise ValueError."""
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in {"https", "http"}:
        raise ValueError("URL must use http or https")
    if not parsed.hostname:
        raise ValueError("URL is missing a hostname")
    host = parsed.hostname.lower()
    if host in {"localhost", "0.0.0.0", "::1"} or host.endswith(".local"):
        raise ValueError("Private or localhost URLs are not allowed")

    try:
        _ensure_global_ip(host)
        return url.strip()
    except ValueError as exc:
        if "non-public" in str(exc):
            raise

    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as exc:
        raise ValueError("URL hostname could not be resolved") from exc
    if not infos:
        raise ValueError("URL hostname could not be resolved")
    for info in infos:
        _ensure_global_ip(str(info[4][0]))
    return url.strip()
