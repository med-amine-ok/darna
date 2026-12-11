"""
The visitor's real IP address when the request comes through the website or admin server (BR-SYS-07).

Browsers never call Django directly: the Next.js servers (website and admin,
on Vercel) call it for them. Without help, every visitor would look like the
Vercel server, so the per IP limits (one-time codes, sign-in lockouts, request
rates) would be shared by the whole site.

The Next.js servers therefore send two headers: ``X-Bladus-Client-IP`` (the
visitor's address, as Vercel saw it) and ``X-Bladus-Proxy-Secret`` (the shared
secret ``BFF_PROXY_SECRET``). The address is believed only when the secret
matches, so nobody can fake an address to dodge the limits. Both headers are
removed before any view runs.
"""

import hmac
import ipaddress

from django.conf import settings

IP_HEADER = "HTTP_X_BLADUS_CLIENT_IP"
SECRET_HEADER = "HTTP_X_BLADUS_PROXY_SECRET"
# Two-letter country of the visitor as Vercel saw it (security alerts on admin sign-ins).
COUNTRY_HEADER = "HTTP_X_BLADUS_CLIENT_COUNTRY"
# Where views read it: only ever set by this middleware, from a vouched request.
COUNTRY_META = "BLADUS_CLIENT_COUNTRY"


def _vouched(meta: dict) -> bool:
    """True when the request carries the shared BFF_PROXY_SECRET."""
    secret = getattr(settings, "BFF_PROXY_SECRET", "")
    given = meta.get(SECRET_HEADER, "")
    return bool(secret and given and hmac.compare_digest(given.encode(), secret.encode()))


def trusted_client_country(meta: dict) -> str:
    """The forwarded two-letter country when the secret matches, else ``""``."""
    value = meta.get(COUNTRY_HEADER, "").strip().upper()
    return value if _vouched(meta) and len(value) == 2 and value.isalpha() else ""


def client_country(request) -> str:
    """Country of the caller set by :class:`TrustedClientIpMiddleware`, or ``""`` when unknown."""
    return request.META.get(COUNTRY_META, "")


def trusted_client_ip(meta: dict) -> str | None:
    """The forwarded visitor address when the secret matches and the address is valid, else ``None``."""
    if not _vouched(meta):
        return None
    candidate = meta.get(IP_HEADER, "").strip()
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def _valid_ip(value: str) -> str | None:
    """``value`` as a normalised IP address, or ``None`` when it is not one."""
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        return None


def proxied_client_ip(meta: dict) -> str:
    """
    The caller's address for a request nobody vouched for.

    ``X-Forwarded-For`` can be written by anyone. Only the entries appended by
    the proxies we run (``TRUSTED_PROXY_HOPS``, for example Render's front
    proxy) are believed: the client is the entry that many places from the
    right. Anything further left came from the caller and is ignored. With 0
    hops, or a header that is too short or not an address, the socket address counts.
    """
    remote = meta.get("REMOTE_ADDR", "")
    hops = getattr(settings, "TRUSTED_PROXY_HOPS", 0)
    forwarded = meta.get("HTTP_X_FORWARDED_FOR", "")
    if hops > 0 and forwarded:
        parts = [part.strip() for part in forwarded.split(",") if part.strip()]
        if len(parts) >= hops:
            return _valid_ip(parts[-hops]) or remote
    return remote


class TrustedClientIpMiddleware:
    """
    Put one trusted visitor address where every limit reads it (``REMOTE_ADDR``
    and ``X-Forwarded-For``), on every request.

    The address is the one a trusted Next.js server vouches for, else the one
    our own proxies saw (``proxied_client_ip``). Replacing ``X-Forwarded-For``
    by that single address matters: Django REST framework's throttles would
    otherwise key on the whole header, which the caller writes, so changing it
    on each request would dodge every per IP rate limit (security audit 2026-12-11).
    ``apps.accounts.views.client_ip`` and the throttles then see the same visitor.
    Must run first (top of MIDDLEWARE).
    """

    def __init__(self, get_response):
        """Standard Django middleware constructor."""
        self.get_response = get_response

    def __call__(self, request):
        """Settle the caller's address once; always drop the two private headers."""
        ip = trusted_client_ip(request.META) or proxied_client_ip(request.META)
        country = trusted_client_country(request.META)
        request.META.pop(IP_HEADER, None)
        request.META.pop(SECRET_HEADER, None)
        request.META.pop(COUNTRY_HEADER, None)
        request.META.pop(COUNTRY_META, None)
        if country:
            request.META[COUNTRY_META] = country
        if ip:
            request.META["REMOTE_ADDR"] = ip
            request.META["HTTP_X_FORWARDED_FOR"] = ip
        else:
            request.META.pop("HTTP_X_FORWARDED_FOR", None)
        return self.get_response(request)
