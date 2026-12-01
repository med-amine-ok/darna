"""
Read-only queries of the trips app.

Public queries only return published, non-deleted trips of approved,
non-deleted host accounts (BR-SRC-01 applied to trips).
"""

import uuid
from datetime import date

from decimal import Decimal

from django.db.models import Exists, OuterRef, Prefetch, Q, QuerySet

from apps.core.errors import NotFoundError
from apps.core.timeutils import business_today
from apps.catalog.states import ListingStatus
from apps.catalog.vertical_filters import apply_trip_filters
from apps.geo import selectors as geo_selectors
from apps.hosts.models import VerificationStatus

from .models import OPEN_DEPARTURE_STATUSES, Trip, TripDeparture, TripItineraryDay


def _csv(value: str | None) -> list[str]:
    """Split a comma-separated query value."""
    return [v.strip() for v in (value or "").split(",") if v.strip()]


# Everything a trip serializer reads beyond the row itself, loaded for a whole page.
_TRIP_JOINS = ("host_account", "host_account__organization", "host_account__user", "start_commune",
               "start_commune__wilaya", "cancellation_policy")


def with_trip_card_extras(qs: QuerySet) -> QuerySet:
    """
    What a trip card reads (TripCardSerializer), for a whole page in a fixed
    number of queries: photos and upcoming open departures (``trip.upcoming``).
    """
    upcoming = TripDeparture.objects.filter(status__in=OPEN_DEPARTURE_STATUSES, starts_on__gte=business_today()).order_by("starts_on")
    return qs.select_related(*_TRIP_JOINS).prefetch_related(
        "photos", Prefetch("departures", queryset=upcoming, to_attr="upcoming"),
    )


def with_trip_extras(qs: QuerySet) -> QuerySet:
    """Card extras plus every departure and the itinerary (trip page, host and admin serializers)."""
    return with_trip_card_extras(qs).prefetch_related("departures", "itinerary")


def public_trips() -> QuerySet:
    """Trips guests may see: published, alive, agency approved and alive."""
    qs = (
        Trip.objects.alive()
        .filter(
            status=ListingStatus.PUBLISHED,
            host_account__verification_status=VerificationStatus.APPROVED,
            host_account__deleted_at__isnull=True,
        )
    )
    return qs.select_related(*_TRIP_JOINS)


def upcoming_departures(trip: Trip):
    """
    Departures of a trip that start today or later and still accept bookings, soonest first.

    Uses the ``upcoming`` prefetch of :func:`with_trip_extras` when present (a list), else queries.
    """
    if hasattr(trip, "upcoming"):
        return trip.upcoming
    return trip.departures.filter(status__in=OPEN_DEPARTURE_STATUSES, starts_on__gte=business_today()).order_by("starts_on")


def _stop_q(commune_filter: Q) -> Q:
    """Trips that start in, or spend a night in, a commune matching ``commune_filter`` (itinerary stops)."""
    stops = TripItineraryDay.objects.filter(commune_filter, trip=OuterRef("pk"))
    return Q(Exists(stops))


def _near_trip_ids(qs: QuerySet, lat, lng, radius_km) -> list:
    """
    Ids of the trips of ``qs`` that pass within ``radius_km`` of a point.

    A trip is near when its meeting point, its start commune or one of its
    overnight communes is inside the circle (points that have coordinates).
    """
    min_lat, max_lat, min_lng, max_lng = geo_selectors.bounding_box(lat, lng, radius_km)
    radius = float(radius_km)

    def inside(p_lat, p_lng) -> bool:
        return p_lat is not None and p_lng is not None and             geo_selectors.distance_km(lat, lng, p_lat, p_lng) <= radius

    found = set()
    rows = qs.order_by().filter(
        Q(meeting_point_latitude__gte=min_lat, meeting_point_latitude__lte=max_lat,
          meeting_point_longitude__gte=min_lng, meeting_point_longitude__lte=max_lng)
        | Q(start_commune__latitude__gte=min_lat, start_commune__latitude__lte=max_lat,
            start_commune__longitude__gte=min_lng, start_commune__longitude__lte=max_lng)
    ).values_list("id", "meeting_point_latitude", "meeting_point_longitude",
                  "start_commune__latitude", "start_commune__longitude")
    for trip_id, m_lat, m_lng, c_lat, c_lng in rows:
        if inside(m_lat, m_lng) or inside(c_lat, c_lng):
            found.add(trip_id)
    stops = TripItineraryDay.objects.filter(
        trip__in=qs.order_by().values("id"),
        overnight_commune__latitude__gte=min_lat, overnight_commune__latitude__lte=max_lat,
        overnight_commune__longitude__gte=min_lng, overnight_commune__longitude__lte=max_lng,
    ).values_list("trip_id", "overnight_commune__latitude", "overnight_commune__longitude")
    for trip_id, c_lat, c_lng in stops:
        if inside(c_lat, c_lng):
            found.add(trip_id)
    return list(found)


def search_trips(*, trip_type: str | None = None, wilaya: int | None = None, commune: int | None = None,
                 near: tuple[Decimal, Decimal, Decimal] | None = None, max_price: int | None = None,
                 date_from: date | None = None, date_to: date | None = None, sort: str | None = None,
                 host_account=None, vertical_filters: dict | None = None) -> QuerySet:
    """
    Public trip search (``GET /trips``).

    Filters: ``trip_type`` (comma list), ``wilaya`` (code) or ``commune`` (id):
    the trip starts there or spends a night there (itinerary stop),
    ``near``: ``(lat, lng, radius_km)``, the trip passes within the radius,
    ``max_price`` (centimes per person, on the trip price), ``from``/``to``:
    the trip must have an open future departure overlapping that period;
    ``host_account``: only the trips of one agency (its public page).
    Sort: ``price``, ``-price``, ``rating``, ``newest`` (default).
    """
    qs = with_trip_card_extras(public_trips())
    if types := _csv(trip_type):
        qs = qs.filter(trip_type__in=types)
    if wilaya:
        qs = qs.filter(Q(start_commune__wilaya_id=wilaya) | _stop_q(Q(overnight_commune__wilaya_id=wilaya)))
    if commune:
        qs = qs.filter(Q(start_commune_id=commune) | _stop_q(Q(overnight_commune_id=commune)))
    if near:
        qs = qs.filter(id__in=_near_trip_ids(qs, *near))
    if host_account:
        qs = qs.filter(host_account_id=host_account)
    if max_price is not None:
        qs = qs.filter(price_per_person_minor__lte=max_price)
    if date_from or date_to:
        departures = TripDeparture.objects.filter(
            trip=OuterRef("pk"), status__in=OPEN_DEPARTURE_STATUSES, starts_on__gte=business_today()
        )
        if date_from:
            departures = departures.filter(ends_on__gte=date_from)
        if date_to:
            departures = departures.filter(starts_on__lte=date_to)
        qs = qs.filter(Exists(departures))
    # Trip filter bar (duration, months, included, difficulty...), see catalog/vertical_filters.py.
    qs = apply_trip_filters(qs, vertical_filters)
    order = {
        "price": ["price_per_person_minor"], "-price": ["-price_per_person_minor"],
        "rating": ["-rating_avg", "-review_count"], "newest": ["-published_at"],
    }.get(sort or "newest", ["-published_at"])
    return qs.order_by(*order, "-created_at")


def get_public_trip(key: str, *, full: bool = False) -> Trip:
    """
    One public trip by id or slug, else 404 (the website links trips by slug).

    ``full=True`` also loads what TripDetailSerializer reads (the trip page).
    """
    qs = with_trip_extras(public_trips()) if full else public_trips()
    try:
        trip = qs.filter(id=uuid.UUID(str(key))).first()
    except ValueError:
        trip = qs.filter(slug=key).first()
    if trip is None:
        raise NotFoundError("Trip not found.")
    return trip


def host_trips(host_account) -> QuerySet:
    """
    Every non-deleted trip of a host account. Always scope host queries with this.

    Light (writes use it); wrap it in :func:`with_trip_extras` before serializing.
    """
    return Trip.objects.alive().filter(host_account=host_account).select_related(*_TRIP_JOINS)


def get_host_trip(host_account, trip_id, *, full: bool = False) -> Trip:
    """One trip of this host account, else 404. ``full=True`` for the trip page."""
    qs = host_trips(host_account)
    trip = (with_trip_extras(qs) if full else qs).filter(id=trip_id).first()
    if trip is None:
        raise NotFoundError("Trip not found.")
    return trip


def admin_trips(*, status: str | None = None, trip_type: str | None = None, host: str | None = None,
                deleted: bool = False) -> QuerySet:
    """Trips for the admin queue, oldest submission first (BR-MOD-01)."""
    qs = Trip.objects.dead() if deleted else Trip.objects.alive()
    if statuses := _csv(status):
        qs = qs.filter(status__in=statuses)
    if types := _csv(trip_type):
        qs = qs.filter(trip_type__in=types)
    if host:
        qs = qs.filter(host_account_id=host)
    return qs.select_related(*_TRIP_JOINS).order_by("submitted_at", "created_at")


def get_admin_trip(trip_id, *, full: bool = False) -> Trip:
    """Any trip, deleted or not, for an admin; 404 when unknown. ``full=True`` for the detail page."""
    qs = Trip.objects.all()
    trip = (with_trip_extras(qs) if full else qs).filter(id=trip_id).first()
    if trip is None:
        raise NotFoundError("Trip not found.")
    return trip
