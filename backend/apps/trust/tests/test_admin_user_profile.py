"""
Admin profile of a user (``GET /admin/users/{id}/profile``): one page with
identity, contact, roles, host accounts, documents, listings, bookings on
both sides, reviews, wallets, moderation and activity. Staff only; each
section needing its own permission is ``null`` without it (BR-STF-01).
"""

import pytest

from apps.accounts.models import StaffRolePermission
from apps.audit import services as audit
from apps.bookings import services as booking_services
from apps.catalog.tests import factories as f
from apps.hosts.models import HostDocument
from apps.pricing import services as pricing
from conftest import make_user

pytestmark = pytest.mark.django_db


def url(user_id) -> str:
    """Profile URL of a user."""
    return f"/api/v1/admin/users/{user_id}/profile"


def test_only_admins(user, user_client, api):
    """Anonymous 401, a signed-in guest 403."""
    assert api.get(url(user.id)).status_code == 401
    assert user_client.get(url(user.id)).status_code == 403


def test_unknown_and_staff_answer_404(admin_client, admin_user):
    """Unknown ids and staff accounts are not profiles here."""
    assert admin_client.get(url("00000000-0000-0000-0000-000000000000")).status_code == 404
    assert admin_client.get(url(admin_user.id)).status_code == 404


def test_full_profile_of_a_host_who_also_travels(admin_client, admin_user):
    """A host with a listing, a booking received, a booking made elsewhere, a document and an audit line."""
    account, host_user = f.approved_individual_host()
    listing = f.published_home(account, title="Villa Tipaza")
    HostDocument.objects.create(host_account=account, doc_type="national_id", file_url="private/id.pdf")
    guest = make_user(email="guest2@example.dz")
    quote = pricing.build_quote(listing_id=listing.id, check_in=f.future(10), check_out=f.future(12), guests=2)
    received = booking_services.create_booking(guest=guest, quote_id=quote.id)
    elsewhere = f.published_home(None, title="Riad Ghardaia")
    quote = pricing.build_quote(listing_id=elsewhere.id, check_in=f.future(20), check_out=f.future(22), guests=1)
    made = booking_services.create_booking(guest=host_user, quote_id=quote.id)
    audit.record(actor=admin_user, action="USER_SUSPEND", object_type="user", object_id=str(host_user.id))

    response = admin_client.get(url(host_user.id))
    assert response.status_code == 200, response.data
    body = response.data
    assert body["identity"]["id"] == str(host_user.id)
    assert body["contact"]["email"] == host_user.email and body["contact"]["phone_verified"] is True
    assert body["roles"] == {"guest": True, "host": True, "organization_member": False, "staff": False}
    assert [a["id"] for a in body["host_accounts"]] == [str(account.id)]
    assert body["verification"]["documents"][0]["doc_type"] == "national_id"
    assert body["listings"]["count"] == 1 and body["listings"]["results"][0]["title"] == "Villa Tipaza"
    assert body["bookings"]["as_host"]["results"][0]["reference"] == received.reference
    assert body["bookings"]["as_host"]["results"][0]["counterpart"]["id"] == str(guest.id)
    assert body["bookings"]["as_guest"]["results"][0]["reference"] == made.reference
    assert body["wallets"][0]["host_account_id"] == str(account.id)
    assert body["activity"][0]["action"] == "USER_SUSPEND"
    assert body["account"]["status"] == "active"


def test_organisation_member_role(admin_client):
    """An organisation owner shows as organisation member with the membership role."""
    _account, owner = f.approved_hotel()
    body = admin_client.get(url(owner.id)).data
    assert body["roles"]["organization_member"] is True and body["roles"]["host"] is False
    assert body["host_accounts"][0]["membership"]["role"] == "owner"
    assert body["host_accounts"][0]["organization"]["business_category"] == "hotel"


def test_sections_hidden_without_their_permission(admin_client, user):
    """Without wallets.view, audit.view, bookings.view and hosts.view those sections are null."""
    StaffRolePermission.objects.filter(
        permission_id__in=["wallets.view", "audit.view", "bookings.view", "hosts.view"]).delete()
    body = admin_client.get(url(user.id)).data
    assert body["wallets"] is None and body["activity"] is None
    assert body["bookings"] is None and body["verification"] is None
    assert body["identity"]["id"] == str(user.id)
