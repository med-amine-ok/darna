"""
Host creation flow of listings: drafts until the host confirms (BR-LST-03, DEC-003),
experiences created by agency members with their meeting point and times.
"""

import pytest

from apps.catalog.models import ExperienceDetail, Listing
from apps.catalog.states import ListingStatus
from apps.catalog.tests import factories as f
from apps.hosts.models import Membership
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db


def experience_body(**extra) -> dict:
    """What the website sends for an agency experience (create mode of the listing wizard)."""
    f.reference_data()
    commune = f.commune()
    return {
        "vertical": "experience", "experience_type": "guided_tour", "title": "Casbah walking tour",
        "description": "Two hours in the old town.", "commune": commune.id, "latitude": "36.785000",
        "longitude": "3.060000", "address_line": "Place des Martyrs", "capacity_guests": 10,
        "base_price_minor": 350_000, "approval_mode": "request", "cancellation_policy": "flexible",
        "experience_detail": {
            "max_group": 10, "languages": ["fr", "ar"], "meeting_point_text": "Ketchaoua mosque stairs",
            "meeting_point_commune": commune.id, "meeting_point_latitude": "36.785400",
            "meeting_point_longitude": "3.060800", "start_time": "09:30", "end_time": "11:30",
        },
        **extra,
    }


def agency_member(role: str = "manager"):
    """An approved agency and a team member with ``role`` acting in it."""
    agency, _owner = f.organization_host("agency", approved=True)
    member = make_user(email=f"{role}-{agency.id.hex[:6]}@example.dz")
    Membership.objects.create(organization=agency.organization, user=member, role=role)
    return agency, member


@pytest.mark.parametrize("approved", [True, False])
def test_agency_member_creates_an_experience_draft(approved):
    """
    Regression: an agency experience used to fail. A manager (not only the
    owner) of an approved or still pending agency gets a draft, with the
    meeting point, commune and times stored and the duration computed.
    """
    agency, member = agency_member("manager")
    if not approved:
        agency.verification_status = "applied"
        agency.save(update_fields=["verification_status"])
    response = client_for(member, agency).post("/api/v1/host/listings", experience_body(), format="json")
    assert response.status_code == 201, response.json()
    body = response.json()
    assert body["status"] == "draft" and body["vertical"] == "experience"
    detail = body["experience_detail"]
    assert detail["meeting_point_text"] == "Ketchaoua mosque stairs"
    assert detail["meeting_point"] == {"lat": 36.7854, "lng": 3.0608}
    assert detail["meeting_point_commune"]["wilaya_code"] == 16
    assert detail["start_time"] == "09:30" and detail["end_time"] == "11:30"
    assert detail["duration_minutes"] == 120
    assert body["submission_problems"] == {}


def test_home_amenities_on_an_experience_get_a_clear_field_error():
    """
    Root cause of the agency experience failure: the wizard sent home amenities
    (wifi, kitchen...). The API answers 400 ``invalid_amenity`` naming the
    amenities, so the website can say which field is wrong.
    """
    agency, member = agency_member("admin")
    response = client_for(member, agency).post(
        "/api/v1/host/listings", experience_body(amenities=["wifi", "kitchen"]), format="json"
    )
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_amenity"
    assert response.json()["errors"] == {"amenities": ["wifi", "kitchen"]}
    ok = client_for(member, agency).post(
        "/api/v1/host/listings", experience_body(amenities=["transport_included"]), format="json"
    )
    assert ok.status_code == 201


def test_agent_role_cannot_create_listings():
    """An agent (bookings and messages only) is refused with a precise code."""
    agency, member = agency_member("agent")
    response = client_for(member, agency).post("/api/v1/host/listings", experience_body(), format="json")
    assert response.status_code == 403 and response.json()["code"] == "host_permission_denied"


def test_meeting_point_and_times_are_validated():
    """Half a map pin, an end before the start or no duration at all: field errors."""
    agency, member = agency_member()
    client = client_for(member, agency)
    cases = [
        ({"meeting_point_latitude": "36.7", "meeting_point_longitude": None}, "meeting_point_latitude"),
        ({"start_time": "11:00", "end_time": "10:00"}, "end_time"),
        ({"start_time": "11:00", "end_time": None}, "duration_minutes"),
        ({"meeting_point_latitude": "123.0"}, "meeting_point_latitude"),
    ]
    for change, field in cases:
        body = experience_body()
        body["experience_detail"] = {**body["experience_detail"], **change}
        response = client.post("/api/v1/host/listings", body, format="json")
        assert response.status_code == 400, (change, response.json())
        assert field in str(response.json()["errors"]), (change, response.json())


def test_experience_stays_draft_until_explicit_confirm_and_needs_meeting_info():
    """Saving and editing never submit; submit lists what is missing; confirm sends it to review."""
    agency, member = agency_member()
    client = client_for(member, agency)
    body = experience_body()
    body["experience_detail"] = {"max_group": 8, "duration_minutes": 90}
    created = client.post("/api/v1/host/listings", body, format="json").json()
    assert created["status"] == "draft"
    assert set(created["submission_problems"]) == {"meeting_point", "start_time"}

    edited = client.patch(f"/api/v1/host/listings/{created['id']}", {"title": "Casbah at dawn"}, format="json").json()
    assert edited["status"] == "draft"
    refused = client.post(f"/api/v1/host/listings/{created['id']}/status", {"status": "pending_review"}, format="json")
    assert refused.status_code == 422 and set(refused.json()["errors"]) == {"meeting_point", "start_time"}

    client.patch(f"/api/v1/host/listings/{created['id']}", {"experience_detail": {
        "max_group": 8, "duration_minutes": 90, "meeting_point_text": "Bab Azoun", "start_time": "06:30",
    }}, format="json")
    confirmed = client.post(f"/api/v1/host/listings/{created['id']}/status", {"status": "pending_review"},
                            format="json")
    assert confirmed.status_code == 200 and confirmed.json()["status"] == "pending_review"
    assert confirmed.json()["submission_problems"] == {}


@pytest.mark.parametrize("maker,vertical", [
    (f.approved_individual_host, "home"), (f.approved_hotel, "hotel"), (f.approved_hostel, "hostel"),
])
def test_every_host_type_creates_drafts_only(maker, vertical):
    """Solo hosts, hotels and hostels: create and edit leave the listing in draft (no auto submit)."""
    f.reference_data()
    host, user = maker()
    client = client_for(user, host)
    response = client.post("/api/v1/host/listings", {
        "vertical": vertical, "title": f"New {vertical}", "commune": f.commune().id,
        "latitude": "36.750000", "longitude": "3.050000", "base_price_minor": 900_000,
    }, format="json")
    assert response.status_code == 201, response.json()
    listing_id = response.json()["id"]
    assert response.json()["status"] == "draft"
    client.patch(f"/api/v1/host/listings/{listing_id}", {"description": "Updated"}, format="json")
    if vertical in ("hotel", "hostel"):
        room = client.post(f"/api/v1/host/listings/{listing_id}/room-types", {
            "name": "Double", "unit_count": 2, "capacity_per_unit": 2,
            "base_price": {"amount_minor": 800_000, "currency": "DZD"},
        }, format="json")
        assert room.status_code == 201, room.json()
    assert Listing.objects.get(pk=listing_id).status == ListingStatus.DRAFT
    drafts = client.get("/api/v1/host/listings?status=draft").json()["results"]
    assert [row["id"] for row in drafts] == [listing_id]


def test_public_experience_page_shows_meeting_point_and_time(api):
    """The meeting point (pin, address, commune) and times are on the public experience page."""
    agency, _ = f.approved_agency()
    listing = f.listing(agency, "experience", status=ListingStatus.PUBLISHED)
    ExperienceDetail.objects.create(
        listing=listing, duration_minutes=150, max_group=12, meeting_point_text="Jardin d'Essai gate",
        meeting_point_latitude="36.747000", meeting_point_longitude="3.074000", meeting_point_commune=f.commune(),
        start_time="10:00",
    )
    detail = api.get(f"/api/v1/listings/{listing.id}").json()["experience_detail"]
    assert detail["meeting_point_text"] == "Jardin d'Essai gate"
    assert detail["meeting_point"] == {"lat": 36.747, "lng": 3.074}
    assert detail["start_time"] == "10:00" and detail["end_time"] is None
    assert detail["meeting_point_commune"]["name"]
