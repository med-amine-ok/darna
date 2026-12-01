"""
Search by place and by separate days: ``commune``, ``wilaya``, ``lat``/``lng``/``radius_km``
(use my location) and ``dates`` (experiences on any of the picked days), for listings and trips.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.catalog.states import ListingStatus
from apps.catalog.tests import factories as f
from apps.geo import selectors as geo_selectors
from apps.inventory.models import ExperienceSlot
from apps.trips import services as trip_services
from apps.trips.models import Trip

pytestmark = pytest.mark.django_db

ALGIERS = ("36.7538", "3.0588")
ORAN = ("35.6971", "-0.6308")


def _ids(api, path: str, query: str) -> set[str]:
    """Result ids of one search."""
    response = api.get(f"{path}?{query}")
    assert response.status_code == 200, response.content
    return {row["id"] for row in response.json()["results"]}


def _slot(listing, day, *, seats: int = 6, booked: int = 0, cancelled: bool = False) -> ExperienceSlot:
    """A two-hour slot at 10:00 (Algeria time) on ``day``."""
    start = timezone.make_aware(datetime.combine(day, time(10, 0)))
    return ExperienceSlot.objects.create(
        listing=listing, starts_at=start, ends_at=start + timedelta(hours=2),
        seats_total=seats, seats_booked=booked, is_cancelled=cancelled,
    )


def _trip(start_commune, *, stops=(), meeting_point=None) -> Trip:
    """A published trip of a new agency starting in ``start_commune``, one itinerary day per stop."""
    f.reference_data()
    agency = f.approved_agency()[0]
    trip = trip_services.create_trip(agency, {
        "trip_type": "desert_expedition", "title": "Circuit", "duration_days": max(1, len(stops)),
        "group_max": 12, "price_per_person_minor": 9_000_000, "start_commune": start_commune,
    })
    days = [{"day_number": i + 1, "title": f"Day {i + 1}", "overnight_commune": c} for i, c in enumerate(stops)]
    trip_services.replace_itinerary(trip, days or [{"day_number": 1, "title": "Day 1"}])
    fields = ["status"]
    trip.status = ListingStatus.PUBLISHED
    if meeting_point:
        trip.meeting_point_latitude, trip.meeting_point_longitude = (Decimal(v) for v in meeting_point)
        fields += ["meeting_point_latitude", "meeting_point_longitude"]
    trip.save(update_fields=fields)
    return trip


# ---------------------------------------------------------------------------
# Geo helpers
# ---------------------------------------------------------------------------
def test_distance_and_box():
    """Algiers to Oran is about 350 km; the box around a point holds the whole circle."""
    assert 340 < geo_selectors.distance_km(*ALGIERS, *ORAN) < 370
    min_lat, max_lat, min_lng, max_lng = geo_selectors.bounding_box(*ALGIERS, 50)
    assert min_lat < Decimal(ALGIERS[0]) < max_lat and min_lng < Decimal(ALGIERS[1]) < max_lng


def test_commune_autocomplete_ignores_accents(api):
    """Reference names are stored without accents: "Béjaïa" typed with accents still finds "Bejaia"."""
    f.commune(6, "Bejaia", "36.75", "5.06")
    names = [row["name_fr"] for row in api.get("/api/v1/geo/communes?q=Béjaïa").json()["results"]]
    assert names == ["Bejaia"]


# ---------------------------------------------------------------------------
# Listings
# ---------------------------------------------------------------------------
def test_listing_search_by_commune_and_wilaya(api):
    """A commune id keeps that commune only; a wilaya code keeps every commune of the wilaya."""
    hydra = f.commune(16, "Hydra", "36.7400", "3.0300")
    centre = f.published_home(commune=f.commune(16, "Alger Centre"))
    in_hydra = f.published_home(commune=hydra)
    in_oran = f.published_home(commune=f.commune(31, "Oran", *ORAN), latitude=Decimal(ORAN[0]),
                               longitude=Decimal(ORAN[1]))
    assert _ids(api, "/api/v1/listings", f"commune={hydra.id}") == {str(in_hydra.id)}
    assert _ids(api, "/api/v1/listings", "wilaya=16") == {str(centre.id), str(in_hydra.id)}
    assert _ids(api, "/api/v1/listings", "wilaya=31") == {str(in_oran.id)}


def test_listing_search_near_a_point(api):
    """lat/lng keep listings within the radius (50 km by default); facets and pins agree."""
    algiers = f.published_home()
    oran = f.published_home(commune=f.commune(31, "Oran", *ORAN), latitude=Decimal(ORAN[0]),
                            longitude=Decimal(ORAN[1]))
    near_algiers = f"lat={ALGIERS[0]}&lng={ALGIERS[1]}"
    assert _ids(api, "/api/v1/listings", near_algiers) == {str(algiers.id)}
    assert _ids(api, "/api/v1/listings", f"{near_algiers}&radius_km=500") == {str(algiers.id), str(oran.id)}
    assert api.get(f"/api/v1/listings/facets?{near_algiers}").json()["total"] == 1
    pins = api.get(f"/api/v1/listings/map?{near_algiers}").json()["pins"]
    assert [p["id"] for p in pins] == [str(algiers.id)]


@pytest.mark.parametrize("query", ["lat=36.7", "lng=3.05", "lat=abc&lng=3", "lat=95&lng=3",
                                   "lat=36&lng=3&radius_km=0", "lat=nan&lng=3", "dates=2026-13-40"])
def test_location_and_days_are_validated(api, query):
    """Half a point, out of range values and bad days answer 400."""
    assert api.get(f"/api/v1/listings?{query}").status_code == 400


def test_experiences_on_any_of_the_picked_days(api):
    """dates=d1,d2 keeps experiences with an open slot (enough seats) on d1 OR d2; homes are not affected."""
    day1, day2, other = f.future(10), f.future(13), f.future(11)
    on_day1 = f.published_experience(title="Casbah walk")
    on_day2 = f.published_experience(title="Desert night")
    elsewhere = f.published_experience(title="Other day")
    full = f.published_experience(title="Full")
    cancelled = f.published_experience(title="Cancelled")
    home = f.published_home()
    _slot(on_day1, day1)
    _slot(on_day2, day2)
    _slot(elsewhere, other)
    _slot(full, day1, seats=2, booked=2)
    _slot(cancelled, day2, cancelled=True)

    dates = f"dates={day1.isoformat()},{day2.isoformat()}"
    assert _ids(api, "/api/v1/listings", f"vertical=experience&{dates}") == {str(on_day1.id), str(on_day2.id)}
    assert _ids(api, "/api/v1/listings", f"vertical=experience&dates={day2.isoformat()}") == {str(on_day2.id)}
    # Seats: the open slots have 6 seats, so 7 guests fit nowhere.
    assert _ids(api, "/api/v1/listings", f"vertical=experience&{dates}&guests=7") == set()
    assert str(home.id) in _ids(api, "/api/v1/listings", dates)
    assert api.get(f"/api/v1/listings/facets?vertical=experience&{dates}").json()["total"] == 2


# ---------------------------------------------------------------------------
# Trips (circuits)
# ---------------------------------------------------------------------------
def test_trip_search_by_commune_wilaya_and_stops(api):
    """A trip matches the commune or wilaya where it starts and where it spends a night."""
    djanet = f.commune(33, "Djanet", "24.5542", "9.4846")
    tamanrasset = f.commune(11, "Tamanrasset", "22.7850", "5.5228")
    ghardaia = f.commune(47, "Ghardaia", "32.4909", "3.6735")
    tassili = _trip(djanet)
    hoggar = _trip(ghardaia, stops=[tamanrasset])

    assert _ids(api, "/api/v1/trips", f"commune={djanet.id}") == {str(tassili.id)}
    assert _ids(api, "/api/v1/trips", f"commune={tamanrasset.id}") == {str(hoggar.id)}
    assert _ids(api, "/api/v1/trips", "wilaya=11") == {str(hoggar.id)}
    assert _ids(api, "/api/v1/trips", "wilaya=47") == {str(hoggar.id)}
    assert _ids(api, "/api/v1/trips", "wilaya=33") == {str(tassili.id)}


def test_trip_search_near_a_point(api):
    """lat/lng keep trips whose meeting point, start commune or a stop is within the radius."""
    djanet = f.commune(33, "Djanet", "24.5542", "9.4846")
    algiers = f.commune(16, "Alger Centre", *ALGIERS)
    no_point = f.commune(47, "Metlili", "32.2700", "3.6300")
    from_djanet = _trip(djanet)
    via_algiers = _trip(no_point, stops=[algiers])
    meets_in_algiers = _trip(djanet, meeting_point=("36.7600", "3.0500"))

    assert _ids(api, "/api/v1/trips", f"lat={ALGIERS[0]}&lng={ALGIERS[1]}") == {
        str(via_algiers.id), str(meets_in_algiers.id),
    }
    assert _ids(api, "/api/v1/trips", "lat=24.55&lng=9.48&radius_km=20") == {
        str(from_djanet.id), str(meets_in_algiers.id),
    }
    assert api.get("/api/v1/trips?lat=24.55").status_code == 400
