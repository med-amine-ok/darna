"""
N+1 regression tests: the number of SQL queries of a list endpoint must not
grow with the number of rows it shows.

Each test measures the endpoint with a few rows, adds more rows, and asserts
the count stayed the same. A per-row query added later (a serializer reading a
relation that was not loaded) makes the second count larger and fails here.
"""

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.bookings.tests.test_bookings import book, quote_stay, villa
from apps.catalog.tests import factories as f
from apps.trips.tests.test_trips import make_trip
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db


def count_queries(client, url: str) -> int:
    with CaptureQueriesContext(connection) as ctx:
        response = client.get(url)
    assert response.status_code == 200, response.content[:300]
    return len(ctx.captured_queries)


def owner_client(account):
    from apps.hosts.models import Membership

    if account.user_id:
        return client_for(account.user, account)
    owner = Membership.objects.get(organization=account.organization, role="owner", is_active=True).user
    return client_for(owner, account)


def test_admin_hosts_list_is_flat(admin_client):
    f.reference_data()
    for _ in range(2):
        f.approved_agency()
        f.approved_individual_host()
    few = count_queries(admin_client, "/api/v1/admin/hosts")
    for _ in range(4):
        f.approved_hotel()
        f.approved_individual_host()
    assert count_queries(admin_client, "/api/v1/admin/hosts") == few


def test_host_listings_list_is_flat():
    account = f.approved_hotel()[0]
    f.published_hotel(account)
    client = owner_client(account)
    few = count_queries(client, "/api/v1/host/listings")
    for _ in range(4):
        f.published_hotel(account)
    assert count_queries(client, "/api/v1/host/listings") == few


def test_public_and_admin_trip_lists_are_flat(api, admin_client):
    agency = f.approved_agency()[0]
    make_trip(agency)
    few_public = count_queries(api, "/api/v1/trips")
    few_admin = count_queries(admin_client, "/api/v1/admin/trips")
    few_host = count_queries(owner_client(agency), "/api/v1/host/trips")
    for _ in range(4):
        make_trip(agency)
    assert count_queries(api, "/api/v1/trips") == few_public
    assert count_queries(admin_client, "/api/v1/admin/trips") == few_admin
    assert count_queries(owner_client(agency), "/api/v1/host/trips") == few_host


def test_admin_bookings_list_is_flat(admin_client):
    listing = villa()
    book(client_for(make_user(email="g0@example.dz")), quote_stay(listing, 10, 12))
    few = count_queries(admin_client, "/api/v1/admin/bookings")
    for i in range(4):
        book(client_for(make_user(email=f"g{i + 1}@example.dz")), quote_stay(listing, 20 + 3 * i, 22 + 3 * i))
    assert count_queries(admin_client, "/api/v1/admin/bookings") == few
