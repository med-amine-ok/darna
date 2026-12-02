"""Redis cache that never takes the API down (apps.core.cache_backends) and the cache checks."""

from io import StringIO

import pytest
from django.core.management import call_command

from apps.core.cache_backends import ResilientRedisCache

pytestmark = pytest.mark.django_db

# Nothing listens on port 1: every Redis call fails fast with a connection error.
DEAD_REDIS = "redis://127.0.0.1:1/0"
DEAD_OPTIONS = {"socket_connect_timeout": 0.2, "socket_timeout": 0.2}


def dead_cache() -> ResilientRedisCache:
    return ResilientRedisCache(DEAD_REDIS, {"OPTIONS": DEAD_OPTIONS, "KEY_PREFIX": "test"})


def test_redis_errors_become_cache_misses():
    """Unreachable Redis: reads miss, writes store nothing, nothing raises (incr keeps ValueError)."""
    cache = dead_cache()
    assert cache.get("k") is None
    assert cache.get("k", "fallback") == "fallback"
    assert cache.set("k", 1, 30) is None
    assert cache.add("k", 1, 30) is False
    assert cache.delete("k") is False
    assert cache.get_many(["a", "b"]) == {}
    assert cache.has_key("k") is False
    with pytest.raises(ValueError):
        cache.incr("k")


def test_public_reads_still_answer_when_redis_is_down(api, settings):
    """Search, wilayas and the health check keep answering 200 with Redis unreachable."""
    settings.CACHES = {
        "default": {"BACKEND": "apps.core.cache_backends.ResilientRedisCache", "LOCATION": DEAD_REDIS,
                    "OPTIONS": DEAD_OPTIONS}
    }
    settings.PUBLIC_CACHE_SECONDS = 60
    assert api.get("/api/v1/geo/wilayas").status_code == 200
    assert api.get("/api/v1/listings").status_code == 200
    health = api.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok", "cache": "unavailable"}


def test_health_reports_local_cache_without_redis(api):
    """Without REDIS_URL (tests, local development) the health check says ``local``."""
    assert api.get("/api/v1/health").json() == {"status": "ok", "cache": "local"}


def test_public_profile_is_cached_for_anonymous_reads(api, settings):
    """GET /users/{id} answers MISS then HIT for anonymous visitors."""
    from conftest import make_user

    settings.PUBLIC_CACHE_SECONDS = 60
    user = make_user(email="profile.cache@example.dz")
    first = api.get(f"/api/v1/users/{user.id}")
    second = api.get(f"/api/v1/users/{user.id}")
    assert first.status_code == 200 and first["X-Public-Cache"] == "MISS"
    assert second.status_code == 200 and second["X-Public-Cache"] == "HIT"


def test_check_cache_command_round_trip():
    """``check_cache`` works on the local memory cache and says Redis is not configured."""
    out = StringIO()
    call_command("check_cache", stdout=out)
    text = out.getvalue()
    assert "REDIS_URL is not set" in text
    assert "Write, read and delete OK" in text
