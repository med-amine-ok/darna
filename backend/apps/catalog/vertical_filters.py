"""
Vertical search filters of ``GET /listings`` (and so of ``/listings/facets`` and
``/listings/map``) and of ``GET /trips``.

The website shows a different filter bar per vertical (home, hotel,
experience, vehicle, trip). The filters that belong to one vertical live
here, apart from the generic ones of ``selectors.search_listings``:

- ``read_listing_filters(request)`` / ``read_trip_filters(request)`` read and
  validate the query string (400 ``invalid`` on bad values);
- ``apply_listing_filters(qs, filters)`` / ``apply_trip_filters(qs, filters)``
  narrow a queryset. A filter of another vertical leaves rows of that other
  vertical out (``seats_min`` only keeps vehicles), which is what the filter
  bar means: it only offers filters of the vertical searched.

Per-vertical facts with no column of their own are read from
``Listing.attributes`` / ``Trip.attributes`` (see ``attributes.py``).
"""

import math
from datetime import timedelta

from django.db.models import Exists, OuterRef, Prefetch, Q, QuerySet
from django.db.models.functions import ExtractHour
from django.utils import timezone

from apps.core.timeutils import business_tz

from .attributes import BOARD_TYPES, DIFFICULTIES, VEHICLE_CLASS_BY_PROPERTY_TYPE, VEHICLE_CLASSES
from .models import BookingUnit, ListingAmenity, PropertyService, RoomType, RoomTypeAmenity

# "Top host": host account rating at least this, over at least this many reviews.
TOP_HOST_MIN_RATING = 4.8
TOP_HOST_MIN_REVIEWS = 5
# Experience time of day, local hours [from, to) of the slot start.
TIME_OF_DAY_HOURS = {"morning": (5, 12), "afternoon": (12, 17), "evening": (17, 24)}
# How far ahead experience slots count for the time of day filter and facts.
SLOT_HORIZON_DAYS = 180
# Feature slugs that a hotel or hostel may give as a service (PropertyService.kind) instead of an amenity.
SERVICE_KIND_BY_FEATURE = {
    "pool": "pool", "spa": "spa", "gym": "gym", "restaurant": "restaurant", "free_parking": "parking",
    "parking": "parking", "airport_transfer": "airport_transfer", "cafe": "cafe",
}
ROOM_KINDS = {"private": BookingUnit.ROOM, "dorm": BookingUnit.BED}
INCLUDED = ("transport", "accommodation", "meals")
TRANSMISSIONS = ("manual", "automatic")


# ---------------------------------------------------------------------------
# Query string
# ---------------------------------------------------------------------------
def _csv(request, name: str) -> list[str]:
    """A comma list from the query string (empty list when missing)."""
    return [v.strip() for v in (request.query_params.get(name) or "").split(",") if v.strip()]


def _choices(request, name: str, allowed) -> list[str]:
    """A comma list whose items must all be in ``allowed``."""
    from .api import _bad

    values = _csv(request, name)
    wrong = [v for v in values if v not in allowed]
    if wrong:
        raise _bad(name, f"Allowed values: {', '.join(allowed)}.")
    return values


def _ints(request, name: str, low: int, high: int) -> list[int]:
    """A comma list of whole numbers between ``low`` and ``high``."""
    from .api import _bad

    try:
        values = [int(v) for v in _csv(request, name)]
    except ValueError as exc:
        raise _bad(name, "Comma list of whole numbers.") from exc
    if any(v < low or v > high for v in values):
        raise _bad(name, f"Each between {low} and {high}.")
    return values


def _ranges(request, name: str) -> list[tuple[int, int | None]]:
    """``0-240,241-720,721-``: ranges of whole numbers, the upper bound optional."""
    from .api import _bad

    out = []
    for part in _csv(request, name):
        low, sep, high = part.partition("-")
        try:
            lo = int(low)
            hi = int(high) if high else None
        except ValueError as exc:
            raise _bad(name, "Comma list of ranges like 1-3 or 15-.") from exc
        if not sep or lo < 0 or (hi is not None and hi < lo):
            raise _bad(name, "Comma list of ranges like 1-3 or 15-.")
        out.append((lo, hi))
    return out


def _uuids(request, name: str) -> list[str]:
    """A comma list of UUIDs."""
    import uuid

    from .api import _bad

    values = _csv(request, name)
    try:
        return [str(uuid.UUID(v)) for v in values]
    except ValueError as exc:
        raise _bad(name, "Comma list of UUIDs.") from exc


def read_listing_filters(request) -> dict:
    """The vertical filters of the listing search, only those sent (an empty dict when none)."""
    from .api import _bounded, query_bool, query_decimal, query_int

    raw = {
        "wilayas": _ints(request, "wilayas", 1, 69),
        "features": _csv(request, "features"),
        "free_cancellation": query_bool(request, "free_cancellation"),
        "top_host": query_bool(request, "top_host"),
        # home
        "beds_min": _bounded(request, "beds_min", 1, 50),
        "smoking": query_bool(request, "smoking"),
        # hotel and hostel
        "star_rating_min": _bounded(request, "star_rating_min", 1, 5),
        "room_kind": _choices(request, "room_kind", tuple(ROOM_KINDS)),
        "board": _choices(request, "board", BOARD_TYPES),
        "max_distance_km": query_decimal(request, "max_distance_km", minimum=0, maximum=200),
        # experience
        "duration_minutes": _ranges(request, "duration_minutes"),
        "time_of_day": _choices(request, "time_of_day", tuple(TIME_OF_DAY_HOURS)),
        "languages": [v.lower()[:3] for v in _csv(request, "languages")],
        "private": query_bool(request, "private"),
        "group_size": _bounded(request, "group_size", 1, 500),
        "accessible": query_bool(request, "accessible"),
        # vehicle
        "vehicle_class": _choices(request, "vehicle_class", VEHICLE_CLASSES),
        "transmission": _choices(request, "transmission", TRANSMISSIONS),
        "fuel": _csv(request, "fuel"),
        "seats_min": _bounded(request, "seats_min", 1, 60),
        "driver": _choices(request, "driver", ("with", "without")),
        "unlimited_mileage": query_bool(request, "unlimited_mileage"),
        "delivery": query_bool(request, "delivery"),
        "driver_age": _bounded(request, "driver_age", 18, 99),
        "max_deposit_minor": query_int(request, "max_deposit_minor", minimum=0),
    }
    return {k: v for k, v in raw.items() if v not in (None, [], False)}


def read_trip_filters(request) -> dict:
    """The vertical filters of the trip search, only those sent."""
    from .api import _bounded, query_bool, query_decimal, query_int

    raw = {
        "wilayas": _ints(request, "wilayas", 1, 69),
        "min_price": query_int(request, "min_price", minimum=0),
        "min_rating": query_decimal(request, "min_rating", minimum=1, maximum=5),
        "duration_days": _ranges(request, "duration_days"),
        "departure_months": _ints(request, "departure_months", 1, 12),
        "group_size": _bounded(request, "group_size", 1, 500),
        "difficulty": _choices(request, "difficulty", DIFFICULTIES),
        "included": _choices(request, "included", INCLUDED),
        "licensed_agency": query_bool(request, "licensed_agency"),
        "agencies": _uuids(request, "agencies"),
    }
    return {k: v for k, v in raw.items() if v not in (None, [], False)}


# ---------------------------------------------------------------------------
# Querysets
# ---------------------------------------------------------------------------
def _range_q(field: str, ranges) -> Q:
    """Rows whose ``field`` falls in one of the ``(low, high|None)`` ranges."""
    match = Q()
    for low, high in ranges:
        part = Q(**{f"{field}__gte": low})
        if high is not None:
            part &= Q(**{f"{field}__lte": high})
        match |= part
    return match


def _slot_model():
    """``inventory.ExperienceSlot`` without importing inventory (catalog comes first, layer rule)."""
    from .models import Listing

    return Listing._meta.get_field("slots").related_model


def _feature_q(slug: str) -> Q:
    """The listing has the feature: as an amenity, on an active room type, or as an active hotel service."""
    match = Q(Exists(ListingAmenity.objects.filter(listing=OuterRef("pk"), amenity__slug=slug)))
    match |= Q(Exists(RoomTypeAmenity.objects.filter(
        room_type__listing=OuterRef("pk"), room_type__deleted_at__isnull=True, room_type__is_active=True,
        amenity__slug=slug,
    )))
    if kind := SERVICE_KIND_BY_FEATURE.get(slug):
        match |= Q(Exists(PropertyService.objects.filter(listing=OuterRef("pk"), is_active=True, kind=kind)))
    return match


def distance_km(lat1, lng1, lat2, lng2) -> float:
    """Great-circle distance in km between two points (haversine)."""
    p1, p2 = math.radians(float(lat1)), math.radians(float(lat2))
    dp, dl = p2 - p1, math.radians(float(lng2) - float(lng1))
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def center_distance_km(listing) -> float | None:
    """Distance from the listing's PUBLIC point to the centre of its commune, else None."""
    commune = listing.commune if listing.commune_id else None
    if (listing.public_latitude is None or listing.public_longitude is None or commune is None
            or commune.latitude is None or commune.longitude is None):
        return None
    return round(distance_km(listing.public_latitude, listing.public_longitude, commune.latitude, commune.longitude), 1)


def time_of_day_of(starts_at) -> str:
    """morning, afternoon or evening for a slot start (Algerian time)."""
    hour = starts_at.astimezone(business_tz()).hour
    for name, (low, high) in TIME_OF_DAY_HOURS.items():
        if low <= hour < high:
            return name
    return "evening"


def search_prefetches(qs: QuerySet) -> QuerySet:
    """What ``ListingCardSerializer.get_search_facts`` reads, for a whole page in a fixed number of queries."""
    now = timezone.now()
    slots = _slot_model().objects.filter(
        is_cancelled=False, starts_at__gte=now, starts_at__lte=now + timedelta(days=SLOT_HORIZON_DAYS)
    ).only("id", "listing_id", "starts_at")
    rooms = RoomType.objects.alive().filter(is_active=True).prefetch_related("amenity_links__amenity")
    return qs.prefetch_related(
        Prefetch("room_types", queryset=rooms, to_attr="search_rooms"),
        Prefetch("services", queryset=PropertyService.objects.filter(is_active=True), to_attr="search_services"),
        Prefetch("slots", queryset=slots, to_attr="search_slots"),
    )


def apply_listing_filters(qs: QuerySet, filters: dict | None) -> QuerySet:
    """Narrow a listing queryset with the filters of :func:`read_listing_filters`."""
    f = filters or {}
    if wilayas := f.get("wilayas"):
        qs = qs.filter(commune__wilaya_id__in=wilayas)
    for slug in f.get("features", []):
        qs = qs.filter(_feature_q(slug))
    if f.get("free_cancellation"):
        qs = qs.filter(cancellation_policy__code="flexible")
    if f.get("top_host"):
        qs = qs.filter(host_account__rating_avg__gte=TOP_HOST_MIN_RATING,
                       host_account__review_count__gte=TOP_HOST_MIN_REVIEWS)
    # home
    if beds := f.get("beds_min"):
        qs = qs.filter(beds__gte=beds)
    if f.get("smoking"):
        qs = qs.filter(attributes__smoking_allowed=True)
    # hotel and hostel
    if stars := f.get("star_rating_min"):
        qs = qs.filter(host_account__organization__star_rating__gte=stars)
    if kinds := f.get("room_kind"):
        qs = qs.filter(Exists(RoomType.objects.filter(
            listing=OuterRef("pk"), deleted_at__isnull=True, is_active=True,
            booking_unit__in=[ROOM_KINDS[k] for k in kinds],
        )))
    if boards := f.get("board"):
        qs = qs.filter(attributes__board__in=boards)
    if (max_km := f.get("max_distance_km")) is not None:
        rows = qs.order_by().filter(
            public_latitude__isnull=False, public_longitude__isnull=False,
            commune__latitude__isnull=False, commune__longitude__isnull=False,
        ).values_list("id", "public_latitude", "public_longitude", "commune__latitude", "commune__longitude")
        qs = qs.filter(id__in=[row[0] for row in rows if distance_km(*row[1:]) <= float(max_km)])
    # experience
    if ranges := f.get("duration_minutes"):
        qs = qs.filter(_range_q("experience_detail__duration_minutes", ranges))
    if times := f.get("time_of_day"):
        now = timezone.now()
        slots = _slot_model().objects.annotate(local_hour=ExtractHour("starts_at", tzinfo=business_tz())).filter(
            listing=OuterRef("pk"), is_cancelled=False, starts_at__gte=now,
            starts_at__lte=now + timedelta(days=SLOT_HORIZON_DAYS),
        )
        hours = Q()
        for name in times:
            low, high = TIME_OF_DAY_HOURS[name]
            hours |= Q(local_hour__gte=low, local_hour__lt=high)
        qs = qs.filter(Exists(slots.filter(hours)))
    if languages := f.get("languages"):
        spoken = Q()
        for code in languages:
            # JSON list of codes (["fr", "ar"]): match the quoted code in its text, on SQLite and PostgreSQL.
            spoken |= Q(experience_detail__languages__icontains=f'"{code}"')
        qs = qs.filter(spoken)
    if f.get("private"):
        qs = qs.filter(attributes__private=True)
    if group := f.get("group_size"):
        qs = qs.filter(experience_detail__max_group__gte=group)
    if f.get("accessible"):
        qs = qs.filter(attributes__wheelchair_accessible=True)
    # vehicle
    if classes := f.get("vehicle_class"):
        by_type = [slug for slug, cls in VEHICLE_CLASS_BY_PROPERTY_TYPE.items() if cls in classes]
        qs = qs.filter(
            Q(vertical="vehicle")
            & (Q(attributes__vehicle_class__in=classes)
               | (Q(property_type__slug__in=by_type) & ~Q(attributes__has_key="vehicle_class")))
        )
    if gearboxes := f.get("transmission"):
        qs = qs.filter(vehicle_detail__transmission__in=gearboxes)
    if fuels := f.get("fuel"):
        qs = qs.filter(vehicle_detail__fuel__in=fuels)
    if seats := f.get("seats_min"):
        qs = qs.filter(vehicle_detail__seats__gte=seats)
    if drivers := f.get("driver"):
        qs = qs.filter(vertical="vehicle", attributes__driver__in=[*drivers, "both"])
    if f.get("unlimited_mileage"):
        qs = qs.filter(vehicle_detail__isnull=False, vehicle_detail__daily_km_limit__isnull=True)
    if f.get("delivery"):
        qs = qs.filter(attributes__delivery=True)
    if age := f.get("driver_age"):
        qs = qs.filter(vehicle_detail__driver_min_age__lte=age)
    if (deposit := f.get("max_deposit_minor")) is not None:
        qs = qs.filter(vehicle_detail__isnull=False).filter(
            Q(vehicle_detail__security_deposit_minor__isnull=True)
            | Q(vehicle_detail__security_deposit_minor__lte=deposit)
        )
    return search_prefetches(qs)


def apply_trip_filters(qs: QuerySet, filters: dict | None) -> QuerySet:
    """Narrow a trip queryset with the filters of :func:`read_trip_filters`."""
    from apps.core.timeutils import business_today
    from apps.trips.models import OPEN_DEPARTURE_STATUSES, TripDeparture

    f = filters or {}
    if wilayas := f.get("wilayas"):
        qs = qs.filter(start_commune__wilaya_id__in=wilayas)
    if (low := f.get("min_price")) is not None:
        qs = qs.filter(price_per_person_minor__gte=low)
    if (rating := f.get("min_rating")) is not None:
        qs = qs.filter(rating_avg__gte=rating)
    if ranges := f.get("duration_days"):
        qs = qs.filter(_range_q("duration_days", ranges))
    if months := f.get("departure_months"):
        qs = qs.filter(Exists(TripDeparture.objects.filter(
            trip=OuterRef("pk"), status__in=OPEN_DEPARTURE_STATUSES, starts_on__gte=business_today(),
            starts_on__month__in=months,
        )))
    if group := f.get("group_size"):
        qs = qs.filter(group_max__gte=group)
    if levels := f.get("difficulty"):
        qs = qs.filter(attributes__difficulty__in=levels)
    for item in f.get("included", []):
        qs = qs.filter(**{f"attributes__{item}_included": True})
    if f.get("licensed_agency"):
        qs = qs.exclude(host_account__organization__tourism_licence_number="").filter(
            host_account__organization__isnull=False
        )
    if agencies := f.get("agencies"):
        qs = qs.filter(host_account_id__in=agencies)
    return qs
