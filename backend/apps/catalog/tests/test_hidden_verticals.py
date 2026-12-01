"""Listing kinds switched off for now (settings.HIDDEN_VERTICALS): hidden from guests, refused at creation."""

import pytest

from apps.catalog.states import ListingStatus
from conftest import client_for

from . import factories as f

pytestmark = pytest.mark.django_db

HIDDEN = ["hotel", "hostel", "vehicle"]


@pytest.fixture
def hidden(settings):
    """Switch hotels, hostels and vehicles off, as in the default settings."""
    settings.HIDDEN_VERTICALS = HIDDEN


def test_hidden_kinds_are_not_shown_to_guests(api, settings):
    """Search, facets, map and the listing page leave out published listings of hidden kinds."""
    individual, _ = f.approved_individual_host()
    home = f.listing(individual, "home", status=ListingStatus.PUBLISHED)
    car = f.listing(individual, "vehicle", status=ListingStatus.PUBLISHED)
    hotel_account, _ = f.approved_hotel()
    hotel = f.listing(hotel_account, "hotel", status=ListingStatus.PUBLISHED)

    settings.HIDDEN_VERTICALS = HIDDEN
    ids = {row["id"] for row in api.get("/api/v1/listings").json()["results"]}
    assert str(home.id) in ids
    assert str(car.id) not in ids and str(hotel.id) not in ids
    assert api.get("/api/v1/listings", {"vertical": "vehicle"}).json()["results"] == []
    assert api.get(f"/api/v1/listings/{car.id}").status_code == 404
    assert api.get(f"/api/v1/listings/{hotel.reference}").status_code == 404
    assert api.get(f"/api/v1/listings/{home.id}").status_code == 200

    # Switching the kinds back on shows the same rows again (nothing was changed in the data).
    settings.HIDDEN_VERTICALS = []
    ids = {row["id"] for row in api.get("/api/v1/listings").json()["results"]}
    assert {str(home.id), str(car.id), str(hotel.id)} <= ids


def test_hidden_kinds_cannot_be_created_or_switched_to(hidden):
    """Creating a vehicle, or turning a home draft into one, is 422 vertical_unavailable."""
    f.reference_data()
    account, user = f.approved_individual_host()
    client = client_for(user, account)
    body = {"vertical": "vehicle", "title": "My car"}
    response = client.post("/api/v1/host/listings", body, format="json")
    assert response.status_code == 422
    assert response.json()["code"] == "vertical_unavailable"

    home = f.listing(account, "home")
    response = client.patch(f"/api/v1/host/listings/{home.id}", {"vertical": "vehicle"}, format="json")
    assert response.status_code == 422
    assert response.json()["code"] == "vertical_unavailable"
