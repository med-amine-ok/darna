"""
Redis cache that never takes the API down (Render Key Value in production).

Django's ``RedisCache`` raises when Redis is unreachable or slow, so a Redis
restart would turn every cached page, rate limit and login check into a 500.
:class:`ResilientRedisCache` keeps Redis for speed but treats it as optional:

- a Redis error is logged (at most once a minute per process) and the call
  behaves as a cache miss: ``get`` returns the default, ``add`` / ``set`` /
  ``delete`` report nothing stored, ``get_many`` returns ``{}``;
- ``incr`` / ``decr`` keep Django's ``ValueError`` for a missing key (callers
  rely on it) and raise it too when Redis is down, so callers fall back the same way;
- reads and writes time out after ``socket_timeout`` seconds (settings ``OPTIONS``),
  so a slow Redis costs a request a fraction of a second, not a hang.

Rate limits and login lockouts therefore fail open while Redis is down, which
is the usual trade-off: the site keeps working and the counters resume when
Redis is back.
"""

import logging
import time

from django.core.cache.backends.redis import RedisCache
from redis.exceptions import RedisError

logger = logging.getLogger("bladus.cache")

_LOG_EVERY_SECONDS = 60
_last_logged = {"at": 0.0}


def _log(operation: str, exc: Exception) -> None:
    now = time.monotonic()
    if now - _last_logged["at"] >= _LOG_EVERY_SECONDS:
        _last_logged["at"] = now
        logger.warning("Redis cache unavailable (%s): %s. Serving without cache.", operation, exc)


class ResilientRedisCache(RedisCache):
    """``RedisCache`` whose Redis errors become cache misses (see the module docstring)."""

    def get(self, key, default=None, version=None):
        try:
            return super().get(key, default, version)
        except RedisError as exc:
            _log("get", exc)
            return default

    def set(self, key, value, timeout=..., version=None):
        try:
            return super().set(key, value, timeout, version)
        except RedisError as exc:
            _log("set", exc)
            return None

    def add(self, key, value, timeout=..., version=None):
        try:
            return super().add(key, value, timeout, version)
        except RedisError as exc:
            _log("add", exc)
            return False

    def touch(self, key, timeout=..., version=None):
        try:
            return super().touch(key, timeout, version)
        except RedisError as exc:
            _log("touch", exc)
            return False

    def delete(self, key, version=None):
        try:
            return super().delete(key, version)
        except RedisError as exc:
            _log("delete", exc)
            return False

    def has_key(self, key, version=None):
        try:
            return super().has_key(key, version)
        except RedisError as exc:
            _log("has_key", exc)
            return False

    def get_many(self, keys, version=None):
        try:
            return super().get_many(keys, version)
        except RedisError as exc:
            _log("get_many", exc)
            return {}

    def set_many(self, data, timeout=..., version=None):
        try:
            return super().set_many(data, timeout, version)
        except RedisError as exc:
            _log("set_many", exc)
            return list(data)

    def delete_many(self, keys, version=None):
        try:
            return super().delete_many(keys, version)
        except RedisError as exc:
            _log("delete_many", exc)
            return None

    def incr(self, key, delta=1, version=None):
        try:
            return super().incr(key, delta, version)
        except RedisError as exc:
            _log("incr", exc)
            raise ValueError(f"Cache unavailable, key '{key}' not incremented.") from exc

    def clear(self):
        try:
            return super().clear()
        except RedisError as exc:
            _log("clear", exc)
            return False


def ping_cache() -> tuple[str, float | None]:
    """
    ``(state, milliseconds)`` of the default cache: ``("redis", 1.8)``, ``("local", None)``
    or ``("unavailable", None)``. Used by the health check and ``check_cache``.
    """
    from django.core.cache import caches

    cache = caches["default"]  # the real backend (django.core.cache.cache is a proxy)
    if not isinstance(cache, RedisCache):
        return "local", None
    started = time.perf_counter()
    try:
        client = cache._cache.get_client(write=True)  # noqa: SLF001 (Django exposes no public ping)
        client.ping()
    except RedisError:
        return "unavailable", None
    return "redis", round((time.perf_counter() - started) * 1000, 1)
