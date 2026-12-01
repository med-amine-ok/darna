"""
Small HTTP helpers shared by the catalog, inventory and trips views.

They read query parameters safely (bad values give a clean 400 in the
standard error shape) and paginate a list with the project paginator.
"""

import uuid
from datetime import date
from decimal import Decimal, InvalidOperation

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, inline_serializer
from rest_framework import serializers

from apps.core.errors import DomainError
from apps.core.pagination import PageNumberPagination


def paginated(request, items, serializer_class, *, context: dict | None = None):
    """Return the paginated response ``{"count", "page", "page_size", "results"}`` for a queryset or list."""
    paginator = PageNumberPagination()
    page = paginator.paginate_queryset(items, request)
    data = serializer_class(page, many=True, context={"request": request, **(context or {})}).data
    return paginator.get_paginated_response(data)


def page_schema(item_serializer):
    """
    OpenAPI shape of a ``paginated`` answer whose rows use ``item_serializer``.

    For ``@extend_schema(responses=...)`` on plain ``APIView`` methods, which
    Swagger cannot read on its own.
    """
    name = item_serializer.__name__.removesuffix("Serializer")
    return inline_serializer(
        name=f"{name}Page",
        fields={
            "count": serializers.IntegerField(),
            "page": serializers.IntegerField(),
            "page_size": serializers.IntegerField(),
            "results": item_serializer(many=True),
        },
    )


def _bad(name: str, message: str):
    """Build the 400 error raised for an unreadable query parameter."""
    return DomainError("Invalid query parameter.", code="invalid", errors={name: [message]})


def query_int(request, name: str, *, minimum: int | None = None) -> int | None:
    """Read an optional whole number from the query string."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    try:
        value = int(raw)
    except ValueError as exc:
        raise _bad(name, "Must be a whole number.") from exc
    if minimum is not None and value < minimum:
        raise _bad(name, f"Must be at least {minimum}.")
    return value


def query_bool(request, name: str) -> bool | None:
    """Read an optional boolean (``true``/``false``/``1``/``0``) from the query string."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    if raw.lower() in ("1", "true", "yes"):
        return True
    if raw.lower() in ("0", "false", "no"):
        return False
    raise _bad(name, "Must be true or false.")


def query_date(request, name: str) -> date | None:
    """Read an optional ISO date (``2026-07-14``) from the query string."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError as exc:
        raise _bad(name, "Use the format YYYY-MM-DD.") from exc


def query_bbox(request, name: str = "bbox") -> tuple[Decimal, Decimal, Decimal, Decimal] | None:
    """Read ``min_lng,min_lat,max_lng,max_lat`` (map search box) from the query string."""
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        parts = [Decimal(p) for p in raw.split(",")]
    except InvalidOperation as exc:
        raise _bad(name, "Four numbers: min_lng,min_lat,max_lng,max_lat.") from exc
    if len(parts) != 4 or parts[0] > parts[2] or parts[1] > parts[3]:
        raise _bad(name, "Four numbers: min_lng,min_lat,max_lng,max_lat.")
    return parts[0], parts[1], parts[2], parts[3]


def date_pair(request, start_name: str, end_name: str) -> tuple[date | None, date | None]:
    """Read two dates that must come together and be in order (end after start)."""
    start, end = query_date(request, start_name), query_date(request, end_name)
    if (start is None) != (end is None):
        raise _bad(end_name if end is None else start_name, f"Send both {start_name} and {end_name}.")
    if start and end and end <= start:
        raise _bad(end_name, f"Must be after {start_name}.")
    return start, end


# "Near me" search: radius used when only lat/lng are sent, and the widest accepted.
DEFAULT_RADIUS_KM = 50
MAX_RADIUS_KM = 500
# Most separate days one ``dates`` list may hold (experiences, pick any days).
MAX_SEARCH_DAYS = 31


def query_near(request) -> tuple[Decimal, Decimal, Decimal] | None:
    """
    Read ``lat`` + ``lng`` (+ optional ``radius_km``, default 50) as ``(lat, lng, radius_km)``.

    Both coordinates must come together. 400 ``invalid`` on bad values.
    """
    lat = query_decimal(request, "lat", minimum=-90, maximum=90)
    lng = query_decimal(request, "lng", minimum=-180, maximum=180)
    radius = query_decimal(request, "radius_km", minimum=1, maximum=MAX_RADIUS_KM)
    if (lat is None) != (lng is None):
        raise _bad("lng" if lng is None else "lat", "Send both lat and lng.")
    if lat is None:
        return None
    return lat, lng, radius if radius is not None else Decimal(DEFAULT_RADIUS_KM)


def query_dates(request, name: str = "dates") -> list[date] | None:
    """Read a comma list of ISO days (``2026-12-03,2026-12-06``), sorted without repeats."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    try:
        days = sorted({date.fromisoformat(part.strip()) for part in raw.split(",") if part.strip()})
    except ValueError as exc:
        raise _bad(name, "Comma list of days, format YYYY-MM-DD.") from exc
    if not days:
        return None
    if len(days) > MAX_SEARCH_DAYS:
        raise _bad(name, f"At most {MAX_SEARCH_DAYS} days.")
    return days


def query_decimal(request, name: str, *, minimum=None, maximum=None) -> Decimal | None:
    """Read an optional decimal number (for example ``min_rating=4.5``) from the query string."""
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    try:
        value = Decimal(raw)
    except InvalidOperation as exc:
        raise _bad(name, "Must be a number.") from exc
    if not value.is_finite():
        raise _bad(name, "Must be a number.")
    if (minimum is not None and value < minimum) or (maximum is not None and value > maximum):
        raise _bad(name, f"Between {minimum} and {maximum}.")
    return value


def _bounded(request, name: str, low: int, high: int, *aliases: str) -> int | None:
    """Optional whole number between ``low`` and ``high``; the first of ``name`` and ``aliases`` that is sent wins."""
    for key in (name, *aliases):
        value = query_int(request, key, minimum=low)
        if value is not None:
            if value > high:
                raise _bad(key, f"At most {high}.")
            return value
    return None


def _first(request, *names: str) -> str | None:
    """The value of the first query parameter of ``names`` that is sent."""
    for name in names:
        value = request.query_params.get(name)
        if value not in (None, ""):
            return value
    return None


# Longest stay a search accepts, in nights (openapi: check_out "max 90 nights").
MAX_SEARCH_NIGHTS = 90
# Longest free text accepted by the search endpoints (openapi: q maxLength 120).
MAX_QUERY_CHARS = 120


def search_filters(request) -> dict:
    """
    Read the listing search filters from the query string, as keyword
    arguments of ``catalog.selectors.search_listings``.

    One parser for ``GET /listings``, ``GET /listings/facets`` and
    ``GET /listings/map`` so the three always apply the same filters
    (BR-SRC-01). Names follow docs/backend/openapi.yaml (``min_price_minor``,
    ``experience_type``...); the older names ``min_price``, ``max_price``
    and ``exp_type`` are still read. Bad values answer 400 ``invalid``.
    """
    from .vertical_filters import read_listing_filters

    check_in, check_out = date_pair(request, "check_in", "check_out")
    if check_in and (check_out - check_in).days > MAX_SEARCH_NIGHTS:
        raise _bad("check_out", f"At most {MAX_SEARCH_NIGHTS} nights after check_in.")
    q = request.query_params.get("q")
    if q and len(q) > MAX_QUERY_CHARS:
        raise _bad("q", f"At most {MAX_QUERY_CHARS} characters.")
    host_account = request.query_params.get("host_account") or None
    if host_account:
        try:
            uuid.UUID(host_account)
        except ValueError as exc:
            raise _bad("host_account", "Must be a UUID.") from exc
    host_user = request.query_params.get("host_user") or None
    if host_user:
        try:
            uuid.UUID(host_user)
        except ValueError as exc:
            raise _bad("host_user", "Must be a UUID.") from exc
    return {
        "q": q,
        "vertical": request.query_params.get("vertical"),
        "wilaya": _bounded(request, "wilaya", 1, 69),
        "commune": query_int(request, "commune", minimum=1),
        "guests": _bounded(request, "guests", 1, 50),
        "pets": _bounded(request, "pets", 1, 10),
        "rooms": _bounded(request, "rooms", 1, 20),
        "min_price": _bounded(request, "min_price_minor", 0, 10**12, "min_price"),
        "max_price": _bounded(request, "max_price_minor", 0, 10**12, "max_price"),
        "property_type": request.query_params.get("property_type"),
        "category": request.query_params.get("category") or None,
        "amenities": request.query_params.get("amenities"),
        "experience_type": _first(request, "experience_type", "exp_type"),
        "host_type": request.query_params.get("host_type"),
        "host_account": host_account,
        "host_user": host_user,
        "bedrooms_min": query_int(request, "bedrooms_min", minimum=0),
        "bathrooms_min": query_int(request, "bathrooms_min", minimum=0),
        "min_rating": query_decimal(request, "min_rating", minimum=1, maximum=5),
        "instant": query_bool(request, "instant"),
        "featured": query_bool(request, "featured"),
        "check_in": check_in,
        "check_out": check_out,
        "dates": query_dates(request),
        "near": query_near(request),
        "bbox": query_bbox(request),
        # Filters of one vertical (filter bar per vertical), see catalog/vertical_filters.py.
        "vertical_filters": read_listing_filters(request),
    }


# OpenAPI only: the filters read by :func:`search_filters`, shared by the search, facets and map endpoints.
SEARCH_PARAMETERS = [
    OpenApiParameter("vertical", str, description="Comma list: home, hotel, hostel, experience, vehicle."),
    OpenApiParameter("q", str, description="Free text on title and place names (trigram, accent tolerant)."),
    OpenApiParameter("wilaya", int, description="Wilaya code, 1 to 69."),
    OpenApiParameter("commune", int, description="Commune id."),
    OpenApiParameter("check_in", OpenApiTypes.DATE, description="First night (with check_out)."),
    OpenApiParameter("check_out", OpenApiTypes.DATE, description="Day of departure, at most 90 nights later."),
    OpenApiParameter("guests", int, description="Total guests, 1 to 50."),
    OpenApiParameter("pets", int, description="Pets coming, 1 to 10: listings that accept at least this many."),
    OpenApiParameter("rooms", int, description="Hotels and hostels: rooms or beds needed, 1 to 20."),
    OpenApiParameter("min_price_minor", int, description="Minimum price per unit, centimes."),
    OpenApiParameter("max_price_minor", int, description="Maximum price per unit, centimes."),
    OpenApiParameter("property_type", str, description="Comma list of property type slugs."),
    OpenApiParameter("category", str, description="Category slug."),
    OpenApiParameter("amenities", str, description="Comma list of amenity slugs; a listing must have all."),
    OpenApiParameter("experience_type", str, description="Comma list of experience types."),
    OpenApiParameter("host_type", str, description="Comma list: individual, agency, hotel, hostel."),
    OpenApiParameter("host_account", OpenApiTypes.UUID, description="Only listings of one host account."),
    OpenApiParameter("host_user", OpenApiTypes.UUID, description="Only listings of one individual host (user id)."),
    OpenApiParameter("bedrooms_min", int, description="Minimum bedrooms."),
    OpenApiParameter("bathrooms_min", int, description="Minimum bathrooms."),
    OpenApiParameter("min_rating", float, description="Minimum average rating, 1 to 5."),
    OpenApiParameter("instant", bool, description="Only listings that resolve to instant booking."),
    OpenApiParameter("featured", bool, description="Only featured listings."),
    OpenApiParameter("bbox", str, description="Map box: min_lng,min_lat,max_lng,max_lat (public points)."),
    OpenApiParameter("lat", float, description="Near a point: latitude (with lng)."),
    OpenApiParameter("lng", float, description="Near a point: longitude (with lat)."),
    OpenApiParameter("radius_km", float, description="Near a point: radius in km, 1 to 500, default 50."),
    OpenApiParameter(
        "dates", str,
        description="Experiences: comma list of days (YYYY-MM-DD, at most 31); an open slot on any of them.",
    ),
]

# OpenAPI only: the filters of one vertical (catalog/vertical_filters.py).
SEARCH_PARAMETERS += [
    OpenApiParameter("wilayas", str, description="Comma list of wilaya codes."),
    OpenApiParameter("features", str, description="Comma list of amenity slugs; amenity, room amenity or hotel service."),
    OpenApiParameter("free_cancellation", bool, description="Only flexible cancellation policies."),
    OpenApiParameter("top_host", bool, description="Host rated 4.8 or more over 5 reviews or more."),
    OpenApiParameter("beds_min", int, description="Homes: minimum beds."),
    OpenApiParameter("smoking", bool, description="Homes: smoking allowed."),
    OpenApiParameter("star_rating_min", int, description="Hotels: minimum stars, 1 to 5."),
    OpenApiParameter("room_kind", str, description="Hotels and hostels: private, dorm (comma list)."),
    OpenApiParameter("board", str, description="Hotels: room_only, breakfast, half_board, full_board, all_inclusive."),
    OpenApiParameter("max_distance_km", float, description="Hotels: public point at most this far from the commune centre."),
    OpenApiParameter("duration_minutes", str, description="Experiences: comma list of ranges, e.g. 0-240,721-."),
    OpenApiParameter("time_of_day", str, description="Experiences: morning, afternoon, evening (an upcoming slot)."),
    OpenApiParameter("languages", str, description="Experiences: comma list of language codes, any of them."),
    OpenApiParameter("private", bool, description="Experiences: private sessions."),
    OpenApiParameter("group_size", int, description="Experiences: group of at least this many people."),
    OpenApiParameter("accessible", bool, description="Experiences: wheelchair accessible."),
    OpenApiParameter("vehicle_class", str, description="Vehicles: economy, compact, sedan, suv, 4x4, van, minibus, luxury."),
    OpenApiParameter("transmission", str, description="Vehicles: manual, automatic."),
    OpenApiParameter("fuel", str, description="Vehicles: comma list of fuels."),
    OpenApiParameter("seats_min", int, description="Vehicles: minimum seats."),
    OpenApiParameter("driver", str, description="Vehicles: with or without a driver."),
    OpenApiParameter("unlimited_mileage", bool, description="Vehicles: no daily km limit."),
    OpenApiParameter("delivery", bool, description="Vehicles: delivered to the renter."),
    OpenApiParameter("driver_age", int, description="Vehicles: age of the driver (minimum age at most this)."),
    OpenApiParameter("max_deposit_minor", int, description="Vehicles: security deposit at most this, centimes."),
]
