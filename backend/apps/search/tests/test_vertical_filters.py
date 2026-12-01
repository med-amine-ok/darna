"""
Filters of the filter bar per vertical (catalog/vertical_filters.py): each one on
``GET /listings`` (same parser as ``/listings/facets`` and ``/listings/map``) or ``GET /trips``.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest

from apps.catalog.models import Amenity, ExperienceDetail, PropertyService, PropertyType, VehicleDetail
from apps.catalog.services import create_room_type
from apps.catalog.tests import factories as f
from apps.core.timeutils import business_tz
from apps.inventory.models import ExperienceSlot
from apps.trips.models import TripDeparture
from apps.trips.tests.test_trips import make_trip

pytestmark = pytest.mark.django_db


def ids(api, query: str, path: str = "/api/v1/listings") -> set[str]:
    """Result ids of a search with this query string (asserts a 200)."""
    response = api.get(f"{path}?{query}&page_size=50")
    assert response.status_code == 200, response.json()
    return {row["id"] for row in response.json()["results"]}


def amenity(listing, slug: str) -> None:
    """Give the listing one amenity of the reference list."""
    listing.amenity_links.create(amenity=Amenity.objects.get(slug=slug))


def vehicle(host=None, *, attributes=None, **detail):
    """A published vehicle with its detail row."""
    host = host or f.approved_individual_host()[0]
    listing = f.listing(host, "vehicle", status="published", attributes=attributes or {})
    values = {"make": "Dacia", "model": "Logan", "year": 2022, "seats": 5, "transmission": "manual", "fuel": "diesel"}
    values.update(detail)
    VehicleDetail.objects.create(listing=listing, **values)
    return listing


def experience(*, attributes=None, minutes=120, languages=("fr",), max_group=10, **fields):
    """A published experience with its detail row."""
    listing = f.published_experience(attributes=attributes or {}, **fields)
    ExperienceDetail.objects.create(listing=listing, duration_minutes=minutes, languages=list(languages), max_group=max_group)
    return listing


def slot_at(listing, hour: int):
    """An open slot in five days at ``hour`` (Algerian time)."""
    start = datetime.combine(f.future(5), time(hour, 0), tzinfo=business_tz())
    return ExperienceSlot.objects.create(listing=listing, starts_at=start, ends_at=start + timedelta(hours=2), seats_total=8)


# ---------------------------------------------------------------------------
# Common
# ---------------------------------------------------------------------------
def test_common_filters_wilayas_features_cancellation_top_host(api):
    """wilayas (any), features (all, amenity or hotel service), free_cancellation, top_host."""
    host, _ = f.approved_individual_host()
    algiers = f.published_home(host)
    oran = f.published_home(host, commune=f.commune(31, "Oran", "35.6971", "-0.6308"))
    amenity(algiers, "wifi")
    amenity(algiers, "pool")
    amenity(oran, "wifi")
    assert ids(api, "wilayas=16,31") == {str(algiers.id), str(oran.id)}
    assert ids(api, "wilayas=31") == {str(oran.id)}
    assert ids(api, "features=wifi,pool") == {str(algiers.id)}

    hotel, _room = f.published_hotel()
    PropertyService.objects.create(listing=hotel, kind="spa", name="Hammam")
    assert ids(api, "features=spa") == {str(hotel.id)}

    from apps.catalog.models import CancellationPolicy
    oran.cancellation_policy = CancellationPolicy.objects.get(code="flexible", is_current=True)
    oran.save(update_fields=["cancellation_policy"])
    assert ids(api, "free_cancellation=true&vertical=home") == {str(oran.id)}

    host.rating_avg, host.review_count = Decimal("4.90"), 12
    host.save(update_fields=["rating_avg", "review_count"])
    assert ids(api, "top_host=true") == {str(algiers.id), str(oran.id)}
    card = next(r for r in api.get("/api/v1/listings?vertical=home").json()["results"] if r["id"] == str(oran.id))
    assert card["search_facts"]["top_host"] is True


def test_bad_vertical_filter_values_answer_400(api):
    """Unknown choices and malformed lists are refused on the three endpoints."""
    for path in ("/api/v1/listings", "/api/v1/listings/facets", "/api/v1/listings/map"):
        assert api.get(f"{path}?board=dinner").status_code == 400
        assert api.get(f"{path}?duration_minutes=abc").status_code == 400
        assert api.get(f"{path}?wilayas=99").status_code == 400
    assert api.get("/api/v1/trips?difficulty=extreme").status_code == 400
    assert api.get("/api/v1/trips?departure_months=13").status_code == 400


# ---------------------------------------------------------------------------
# Home
# ---------------------------------------------------------------------------
def test_home_filters_beds_smoking(api):
    """beds_min and smoking (attributes.smoking_allowed); facets and map follow."""
    host, _ = f.approved_individual_host()
    big = f.published_home(host, beds=4, attributes={"smoking_allowed": True})
    small = f.published_home(host, beds=1)
    assert ids(api, "beds_min=3") == {str(big.id)}
    assert ids(api, "smoking=true") == {str(big.id)}
    assert api.get("/api/v1/listings/facets?beds_min=3").json()["total"] == 1
    assert [p["id"] for p in api.get("/api/v1/listings/map?smoking=true").json()["pins"]] == [str(big.id)]
    assert str(small.id) in ids(api, "vertical=home")


def test_listing_attributes_are_validated_per_vertical():
    """A key of another vertical or an unknown value is refused (400 invalid)."""
    from apps.core.errors import DomainError

    host, _ = f.approved_individual_host()
    with pytest.raises(DomainError):
        f.published_home(host, attributes={"board": "breakfast"})
    with pytest.raises(DomainError):
        f.listing(host, "vehicle", attributes={"vehicle_class": "spaceship"})
    listing = f.listing(host, "vehicle", attributes={"vehicle_class": "suv", "driver": "both", "delivery": True})
    assert listing.attributes == {"vehicle_class": "suv", "driver": "both", "delivery": True}


# ---------------------------------------------------------------------------
# Hotel and hostel
# ---------------------------------------------------------------------------
def test_hotel_filters_stars_room_kind_board_distance(api):
    """star_rating_min, room_kind (private/dorm), board, max_distance_km."""
    hotel_account, _ = f.approved_hotel()
    hotel_account.organization.star_rating = 4
    hotel_account.organization.save(update_fields=["star_rating"])
    hotel, _room = f.published_hotel(hotel_account, attributes={"board": "half_board"})
    hostel_account, _ = f.approved_hostel()
    hostel = f.listing(hostel_account, "hostel", latitude=Decimal("36.800000"), longitude=Decimal("3.058800"))
    create_room_type(hostel, {"name": "Dorm 6", "booking_unit": "bed", "unit_count": 6, "capacity_per_unit": 1,
                              "base_price_minor": 200_000})
    hostel.refresh_from_db()
    hostel.status, hostel.published_at = "published", hotel.published_at
    hostel.save(update_fields=["status", "published_at"])

    assert ids(api, "star_rating_min=4") == {str(hotel.id)}
    assert ids(api, "room_kind=dorm") == {str(hostel.id)}
    assert ids(api, "room_kind=private") == {str(hotel.id)}
    assert ids(api, "board=half_board,full_board") == {str(hotel.id)}
    # The hotel stands on its commune centre (public point within 500 m), the hostel about 5 km north.
    assert ids(api, "max_distance_km=1") == {str(hotel.id)}
    assert ids(api, "max_distance_km=10") == {str(hotel.id), str(hostel.id)}
    cards = {r["id"]: r for r in api.get("/api/v1/listings?vertical=hotel,hostel").json()["results"]}
    assert cards[str(hostel.id)]["search_facts"]["room_kinds"] == ["bed"]
    assert cards[str(hostel.id)]["search_facts"]["distance_center_km"] > 4
    assert cards[str(hotel.id)]["attributes"] == {"board": "half_board"}


# ---------------------------------------------------------------------------
# Experience
# ---------------------------------------------------------------------------
def test_experience_filters(api):
    """duration_minutes ranges, time_of_day (upcoming slot), languages, private, group_size, accessible."""
    agency, _ = f.approved_agency()
    short = experience(host_account=agency, minutes=90, languages=("fr", "ar"), max_group=4,
                       attributes={"private": True, "wheelchair_accessible": True})
    long = experience(host_account=agency, minutes=600, languages=("en",), max_group=20)
    slot_at(short, 9)
    slot_at(long, 19)

    assert ids(api, "duration_minutes=0-240") == {str(short.id)}
    assert ids(api, "duration_minutes=0-60,241-720") == {str(long.id)}
    assert ids(api, "time_of_day=morning") == {str(short.id)}
    assert ids(api, "time_of_day=afternoon,evening") == {str(long.id)}
    assert ids(api, "languages=ar") == {str(short.id)}
    assert ids(api, "languages=en,de") == {str(long.id)}
    assert ids(api, "private=true") == {str(short.id)}
    assert ids(api, "group_size=10") == {str(long.id)}
    assert ids(api, "accessible=true") == {str(short.id)}
    card = next(r for r in api.get("/api/v1/listings?vertical=experience").json()["results"] if r["id"] == str(short.id))
    assert card["search_facts"]["times_of_day"] == ["morning"]


# ---------------------------------------------------------------------------
# Vehicle
# ---------------------------------------------------------------------------
def test_vehicle_filters(api):
    """vehicle_class (attribute or 4x4/van property type), transmission, fuel, seats, driver, mileage, delivery, age, deposit."""
    f.reference_data()
    city = vehicle(attributes={"vehicle_class": "economy", "driver": "without"}, transmission="automatic",
                   fuel="petrol", daily_km_limit=200, driver_min_age=21, security_deposit_minor=2_000_000)
    jeep = vehicle(attributes={"driver": "both", "delivery": True}, seats=7, driver_min_age=25)
    jeep.property_type = PropertyType.objects.get(slug="suv_4x4")
    jeep.save(update_fields=["property_type"])

    assert ids(api, "vehicle_class=economy") == {str(city.id)}
    assert ids(api, "vehicle_class=4x4,luxury") == {str(jeep.id)}
    assert ids(api, "transmission=automatic") == {str(city.id)}
    assert ids(api, "fuel=diesel") == {str(jeep.id)}
    assert ids(api, "seats_min=6") == {str(jeep.id)}
    assert ids(api, "driver=with") == {str(jeep.id)}
    assert ids(api, "driver=without") == {str(city.id), str(jeep.id)}
    assert ids(api, "unlimited_mileage=true") == {str(jeep.id)}
    assert ids(api, "delivery=true") == {str(jeep.id)}
    assert ids(api, "driver_age=23") == {str(city.id)}
    assert ids(api, "max_deposit_minor=1000000") == {str(jeep.id)}
    card = next(r for r in api.get("/api/v1/listings?vertical=vehicle").json()["results"] if r["id"] == str(city.id))
    assert card["search_facts"]["driver_min_age"] == 21
    assert card["search_facts"]["unlimited_mileage"] is False


# ---------------------------------------------------------------------------
# Trip
# ---------------------------------------------------------------------------
def test_trip_filters(api):
    """wilayas, min_price, min_rating, duration_days, departure_months, group_size, difficulty, included, agency."""
    agency, _ = f.approved_agency()
    agency.organization.tourism_licence_number = "LIC-16-0042"
    agency.organization.save(update_fields=["tourism_licence_number"])
    desert = make_trip(agency, duration_days=8, group_max=16, price_per_person_minor=12_000_000,
                       attributes={"transport_included": True, "meals_included": True, "difficulty": "challenging"})
    desert.rating_avg = Decimal("4.70")
    desert.save(update_fields=["rating_avg"])
    weekend = make_trip(duration_days=2, group_max=6, price_per_person_minor=3_000_000,
                        attributes={"accommodation_included": True, "difficulty": "easy"})
    departure = f.future(40)
    TripDeparture.objects.create(trip=desert, starts_on=departure, ends_on=departure + timedelta(days=7), seats_total=16)
    path = "/api/v1/trips"

    assert ids(api, "wilayas=33", path) == {str(desert.id), str(weekend.id)}
    assert ids(api, "wilayas=16", path) == set()
    assert ids(api, "min_price=5000000", path) == {str(desert.id)}
    assert ids(api, "min_rating=4.5", path) == {str(desert.id)}
    assert ids(api, "duration_days=1-3", path) == {str(weekend.id)}
    assert ids(api, "duration_days=4-7,8-14", path) == {str(desert.id)}
    assert ids(api, f"departure_months={departure.month}", path) == {str(desert.id)}
    assert ids(api, "group_size=10", path) == {str(desert.id)}
    assert ids(api, "difficulty=easy,moderate", path) == {str(weekend.id)}
    assert ids(api, "included=transport,meals", path) == {str(desert.id)}
    assert ids(api, "included=accommodation", path) == {str(weekend.id)}
    assert ids(api, "licensed_agency=true", path) == {str(desert.id)}
    assert ids(api, f"agencies={agency.id}", path) == {str(desert.id)}
    card = next(r for r in api.get(path).json()["results"] if r["id"] == str(desert.id))
    assert card["search_facts"] == {"departure_dates": [departure.isoformat()], "licensed_agency": True}
    assert card["attributes"]["difficulty"] == "challenging"
