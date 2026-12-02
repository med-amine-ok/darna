"""
``python manage.py check_cache``: is the shared cache (Redis on Render) reachable and working?

Prints the backend in use, a ping time, then writes, reads and deletes a test key.
Exits with code 1 when Redis is configured but unreachable, so it can be used in a
Render shell or a deploy check.
"""

import time
import uuid

from django.conf import settings
from django.core.cache import cache
from django.core.management.base import BaseCommand, CommandError

from apps.core.cache_backends import ping_cache


class Command(BaseCommand):
    help = "Check the shared cache (Redis): ping, then a write, read and delete round trip."

    def handle(self, *args, **options):
        backend = settings.CACHES["default"]["BACKEND"]
        self.stdout.write(f"Cache backend: {backend}")
        state, ms = ping_cache()
        if state == "local":
            self.stdout.write(self.style.WARNING(
                "REDIS_URL is not set: each server process uses its own memory cache."
            ))
        elif state == "unavailable":
            raise CommandError("Redis is configured but unreachable (check REDIS_URL and that the Key Value is running).")
        else:
            self.stdout.write(f"Redis ping: {ms} ms")

        key = f"check-cache:{uuid.uuid4().hex}"
        started = time.perf_counter()
        cache.set(key, "ok", 30)
        value = cache.get(key)
        cache.delete(key)
        elapsed = round((time.perf_counter() - started) * 1000, 1)
        if value != "ok":
            raise CommandError("The cache did not return the value just written.")
        self.stdout.write(self.style.SUCCESS(f"Write, read and delete OK ({elapsed} ms)."))
        self.stdout.write(f"Public read cache: {getattr(settings, 'PUBLIC_CACHE_SECONDS', 0)} s per answer.")
