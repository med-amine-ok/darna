"""
Per-request memo for values that many rows of one response read again.

Example: the platform settings row. A list of 50 hosts used to load it 50
times. Inside an HTTP request :func:`memo` keeps the first answer until the
request ends; outside a request (cron commands, the shell, tests that call a
service directly) nothing is kept and every call reads the database, exactly
as before.

The memo lives in a ``ContextVar`` set by :class:`RequestCacheMiddleware`, so
it is never shared between requests, threads or server processes and cannot
serve a stale value to another visitor. Code that changes a memoised value
calls :func:`forget`.
"""

from contextvars import ContextVar

_store: ContextVar[dict | None] = ContextVar("bladus_request_cache", default=None)

_MISSING = object()


def memo(key: str, compute):
    """``compute()`` once per request for ``key``; outside a request, simply ``compute()``."""
    store = _store.get()
    if store is None:
        return compute()
    value = store.get(key, _MISSING)
    if value is _MISSING:
        value = compute()
        store[key] = value
    return value


def forget(key: str) -> None:
    """Drop ``key`` from the current request's memo (after the value changed)."""
    store = _store.get()
    if store is not None:
        store.pop(key, None)


class RequestCacheMiddleware:
    """Gives every request a fresh, empty memo and removes it afterwards."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        token = _store.set({})
        try:
            return self.get_response(request)
        finally:
            _store.reset(token)
