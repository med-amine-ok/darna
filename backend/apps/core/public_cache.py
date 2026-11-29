"""
Short server-side cache of anonymous public reads (search, map, listing and trip pages...).

Why: every visitor browsing the catalogue made the same queries again, which
kept the database busy and, on Neon, awake (compute hours are what it bills).
With this cache a repeated anonymous read is served from Redis (or the local
memory cache) without touching the database.

Rules:
- Only ``GET`` requests **without** an ``Authorization`` header are cached:
  signed-in users always get a fresh answer, and public views never depend on
  who asks (they only read the path, the query and ``Accept-Language``).
- Only ``200`` answers are stored, for ``PUBLIC_CACHE_SECONDS`` (default 60,
  ``0`` switches the cache off, as the tests do).
- Any change to what public pages show (listings, trips, availability,
  bookings, reviews, hosts, settings...) bumps a version number that is part
  of every key, so the next read is fresh at once (see :func:`connect_invalidation`).
  Bulk ``QuerySet.update()`` calls send no signal; the short lifetime bounds
  how long such a change can stay invisible.

Responses carry ``X-Public-Cache: HIT`` or ``MISS`` for debugging.
"""

import hashlib

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models.signals import post_delete, post_save
from django.http import HttpResponse

VERSION_KEY = "public-cache:version"
_KEPT_HEADERS = ("Cache-Control", "ETag", "Vary", "Content-Language")


def _seconds() -> int:
    return int(getattr(settings, "PUBLIC_CACHE_SECONDS", 60) or 0)


def _version() -> int:
    version = cache.get(VERSION_KEY)
    if version is None:
        cache.add(VERSION_KEY, 1, None)
        version = cache.get(VERSION_KEY) or 1
    return version


def bump_version(**_kwargs) -> None:
    """Make every cached public answer obsolete (called after relevant writes)."""
    try:
        cache.incr(VERSION_KEY)
    except ValueError:
        cache.set(VERSION_KEY, 2, None)


def _bump_now_and_after_commit(**kwargs) -> None:
    # Now, so a read later in the same transaction is fresh; and after commit, so
    # an answer cached by a concurrent reader before the commit is dropped too.
    bump_version()
    transaction.on_commit(bump_version)


def _key(request) -> str:
    raw = "|".join((
        request.get_full_path(),
        request.META.get("HTTP_ACCEPT_LANGUAGE", ""),
        request.META.get("HTTP_ACCEPT", ""),
    ))
    return f"public-cache:{_version()}:{hashlib.sha256(raw.encode()).hexdigest()}"


class PublicCacheMixin:
    """
    Add to a public DRF ``APIView`` to cache its anonymous ``GET`` answers.

    Set ``public_cache_seconds`` on the view to override the global lifetime.
    """

    public_cache_seconds: int | None = None

    def dispatch(self, request, *args, **kwargs):
        seconds = self.public_cache_seconds if self.public_cache_seconds is not None else _seconds()
        cacheable = seconds > 0 and request.method == "GET" and not request.META.get("HTTP_AUTHORIZATION")
        if not cacheable:
            return super().dispatch(request, *args, **kwargs)
        key = _key(request)
        hit = cache.get(key)
        if hit is not None:
            response = HttpResponse(hit["body"], status=hit["status"], content_type=hit["content_type"])
            for name, value in hit["headers"].items():
                response[name] = value
            response["X-Public-Cache"] = "HIT"
            return response
        response = super().dispatch(request, *args, **kwargs)
        if response.status_code == 200 and not getattr(response, "streaming", False):
            if hasattr(response, "render") and not getattr(response, "is_rendered", True):
                response.render()
            cache.set(key, {
                "body": response.content,
                "status": response.status_code,
                "content_type": response.get("Content-Type", "application/json"),
                "headers": {name: response[name] for name in _KEPT_HEADERS if response.has_header(name)},
            }, seconds)
        response["X-Public-Cache"] = "MISS"
        return response


# Models whose changes can alter a public answer. Labels, so no app import cycle.
INVALIDATING_MODELS = (
    "catalog.Listing", "catalog.RoomType", "catalog.ListingPhoto", "catalog.ListingAmenity",
    "catalog.PropertyService", "catalog.VehicleDetail", "catalog.ExperienceDetail", "catalog.FeaturedPlacement",
    "catalog.Category", "catalog.Amenity", "catalog.PropertyType", "catalog.CancellationPolicy",
    "inventory.ListingDay", "inventory.RoomTypeNight", "inventory.ExperienceSlot",
    "trips.Trip", "trips.TripDeparture", "trips.TripPhoto", "trips.TripItineraryDay",
    "bookings.Booking", "reviews.Review", "reviews.ReviewReply",
    "hosts.HostAccount", "hosts.Organization", "config.PlatformSettings", "config.OnboardingFlowVersion",
)
# accounts.User is left out on purpose: users are saved at every sign-in (last_login), which would
# empty the cache all the time; a renamed host shows within PUBLIC_CACHE_SECONDS.


def connect_invalidation() -> None:
    """Connect the version bump to saves and deletes of :data:`INVALIDATING_MODELS` (CoreConfig.ready)."""
    from django.apps import apps

    for label in INVALIDATING_MODELS:
        model = apps.get_model(label)
        post_save.connect(_bump_now_and_after_commit, sender=model, dispatch_uid=f"public-cache-save-{label}")
        post_delete.connect(_bump_now_and_after_commit, sender=model, dispatch_uid=f"public-cache-delete-{label}")
