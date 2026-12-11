"""
Response time of every API request, with its database share.

- Each answer carries a ``Server-Timing`` header (``app`` total and ``db``
  time with the query count), readable in the browser's network tab and by
  the website's server.
- A request slower than ``SLOW_REQUEST_MS`` (default 500, ``0`` turns the
  log off) is logged as a warning on the ``bladus.timing`` logger with its
  method, path, status, total time, database time and query count, so slow
  pages show up in Render's logs without a tracing service.

The gunicorn access log (``gunicorn.conf.py``) also prints the duration of
every request.
"""

import logging
import time

from django.conf import settings
from django.db import connection

logger = logging.getLogger("bladus.timing")


class _QueryTimer:
    """``connection.execute_wrapper`` hook: adds up the time spent in SQL."""

    def __init__(self):
        self.count = 0
        self.seconds = 0.0

    def __call__(self, execute, sql, params, many, context):
        started = time.perf_counter()
        try:
            return execute(sql, params, many, context)
        finally:
            self.count += 1
            self.seconds += time.perf_counter() - started


class RequestTimingMiddleware:
    """Adds ``Server-Timing`` and logs slow requests (see module docstring)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        started = time.perf_counter()
        queries = _QueryTimer()
        with connection.execute_wrapper(queries):
            response = self.get_response(request)
        total_ms = (time.perf_counter() - started) * 1000
        db_ms = queries.seconds * 1000
        response["Server-Timing"] = (
            f'app;dur={total_ms:.1f}, db;dur={db_ms:.1f};desc="{queries.count} queries"'
        )
        slow_ms = getattr(settings, "SLOW_REQUEST_MS", 500)
        if slow_ms and total_ms >= slow_ms:
            logger.warning(
                "slow request %s %s status=%s total_ms=%.0f db_ms=%.0f queries=%d",
                request.method, request.path, response.status_code, total_ms, db_ms, queries.count,
            )
        return response
