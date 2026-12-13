"""Editorial leaning and factuality profiles for verified news domains."""

from __future__ import annotations

_DOMAIN_PROFILES: dict[str, tuple[str, str]] = {
    # Wire & Official
    "reuters.com": ("Center", "Very High"),
    "apnews.com": ("Center", "Very High"),
    "bloomberg.com": ("Center", "Very High"),
    "federalreserve.gov": ("Official", "Very High"),
    "sec.gov": ("Official", "Very High"),
    "bls.gov": ("Official", "Very High"),
    "ecb.europa.eu": ("Official", "Very High"),
    "treasury.gov": ("Official", "Very High"),
    "imf.org": ("Official", "Very High"),
    "worldbank.org": ("Official", "Very High"),
    # Center / Mainstream Business & Global
    "cnbc.com": ("Center", "High"),
    "ft.com": ("Center", "Very High"),
    "bbc.com": ("Center", "High"),
    "bbc.co.uk": ("Center", "High"),
    "marketwatch.com": ("Center", "High"),
    "economist.com": ("Center", "Very High"),
    "abc.net.au": ("Center", "High"),
    "aljazeera.com": ("Center-Left", "High"),
    "france24.com": ("Center", "High"),
    "dw.com": ("Center", "High"),
    "scmp.com": ("Center", "High"),
    "nikkei.com": ("Center", "Very High"),
    "japantimes.co.jp": ("Center", "High"),
    "channelnewsasia.com": ("Center", "High"),
    # Center-Left
    "nytimes.com": ("Center-Left", "High"),
    "washingtonpost.com": ("Center-Left", "High"),
    "theguardian.com": ("Center-Left", "High"),
    "npr.org": ("Center-Left", "Very High"),
    "politico.com": ("Center-Left", "High"),
    "axios.com": ("Center", "High"),
    "vox.com": ("Left", "High"),
    "msnbc.com": ("Left", "Mixed"),
    "cnn.com": ("Center-Left", "High"),
    "techcrunch.com": ("Center", "High"),
    "theverge.com": ("Center-Left", "High"),
    "arstechnica.com": ("Center", "Very High"),
    "wired.com": ("Center-Left", "High"),
    # Center-Right & Right
    "wsj.com": ("Center-Right", "Very High"),
    "barrons.com": ("Center-Right", "High"),
    "seekingalpha.com": ("Center", "High"),
    "forbes.com": ("Center-Right", "High"),
    "fortune.com": ("Center", "High"),
    "foxnews.com": ("Right", "Mixed"),
    "foxbusiness.com": ("Center-Right", "Mixed"),
    "nypost.com": ("Right", "Mixed"),
    "telegraph.co.uk": ("Center-Right", "High"),
    "washingtontimes.com": ("Right", "Mixed"),
    "zerohedge.com": ("Right", "Mixed"),
    # Crypto & Energy & Niche
    "coindesk.com": ("Crypto", "High"),
    "cointelegraph.com": ("Crypto", "High"),
    "theblock.co": ("Crypto", "High"),
    "decrypt.co": ("Crypto", "High"),
    "oilprice.com": ("Center", "High"),
}


def get_source_profile(domain: str, category: str = "") -> tuple[str, str]:
    """Return (bias_label, factuality_label) for a domain."""
    d = (domain or "").strip().lower().removeprefix("www.")
    if d in _DOMAIN_PROFILES:
        return _DOMAIN_PROFILES[d]
    for known, profile in _DOMAIN_PROFILES.items():
        if d.endswith("." + known):
            return profile
    if category.lower() == "crypto":
        return ("Crypto", "High")
    return ("Center", "High")
