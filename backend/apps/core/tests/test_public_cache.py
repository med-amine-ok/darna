"""Server cache of anonymous public reads (apps.core.public_cache)."""

import pytest
from django.core.cache import cache

from apps.catalog.tests import factories
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db


@pytest.fixture
def public_cache_on(settings):
    """The suite switches the cache off; these tests switch it back on."""
    settings.PUBLIC_CACHE_SECONDS = 60
    cache.clear()


def test_second_anonymous_read_is_served_from_cache(api, public_cache_on):
    listing = factories.published_home()
    url = f"/api/v1/listings/{listing.id}"
    first = api.get(url)
    second = api.get(url)
    assert first.status_code == second.status_code == 200
    assert first["X-Public-Cache"] == "MISS"
    assert second["X-Public-Cache"] == "HIT"
    assert second.json() == first.json()


def test_signed_in_reads_are_never_cached(public_cache_on):
    listing = factories.published_home()
    client = client_for(make_user())
    url = f"/api/v1/listings/{listing.id}"
    client.get(url)
    response = client.get(url)
    assert response.status_code == 200
    assert not response.has_header("X-Public-Cache")


def test_saving_a_listing_makes_cached_pages_fresh(api, public_cache_on):
    listing = factories.published_home(title="Old title")
    url = f"/api/v1/listings/{listing.id}"
    assert api.get(url).json()["title"] == "Old title"
    listing.title = "New title"
    listing.save(update_fields=["title"])
    response = api.get(url)
    assert response["X-Public-Cache"] == "MISS"
    assert response.json()["title"] == "New title"


def test_errors_are_not_cached(api, public_cache_on):
    url = "/api/v1/listings/00000000-0000-7000-8000-000000000000"
    assert api.get(url).status_code == 404
    response = api.get(url)
    assert response.status_code == 404
    assert response["X-Public-Cache"] == "MISS"


def test_language_is_part_of_the_key(api, public_cache_on):
    url = "/api/v1/geo/wilayas"
    api.get(url, HTTP_ACCEPT_LANGUAGE="fr")
    assert api.get(url, HTTP_ACCEPT_LANGUAGE="ar")["X-Public-Cache"] == "MISS"
    assert api.get(url, HTTP_ACCEPT_LANGUAGE="fr")["X-Public-Cache"] == "HIT"


def test_switched_off_with_zero(api, settings):
    settings.PUBLIC_CACHE_SECONDS = 0
    listing = factories.published_home()
    api.get(f"/api/v1/listings/{listing.id}")
    assert not api.get(f"/api/v1/listings/{listing.id}").has_header("X-Public-Cache")
