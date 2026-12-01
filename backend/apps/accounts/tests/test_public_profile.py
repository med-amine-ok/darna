"""
Public profile (``GET /users/{id}``): what guests and hosts may see of each other.

Only public fields: name, picture, bio, languages, home wilaya, member
since, verification badges, host rating and organisations. Never the
email, phone, address, family name, birth date or commune.
"""

import pytest

from apps.accounts.models import UserStatus
from apps.catalog.tests import factories as f
from apps.hosts.models import Membership
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db

PRIVATE_KEYS = {"email", "phone_e164", "phone", "address_line", "last_name_latin", "date_of_birth", "home_commune",
                "first_name_latin", "full_name_ar", "status", "is_staff"}


def profile(client, key):
    """``GET /users/{key}``."""
    return client.get(f"/api/v1/users/{key}")


def test_public_fields_only_with_badges_and_wilaya(api):
    """A guest profile shows badges and the wilaya, never the email, phone or address."""
    person = make_user(email="amina@example.dz", first_name_latin="Amina", last_name_latin="Benali",
                       address_line="12 rue Didouche", bio="Hello", spoken_languages=["ar", "fr"])
    person.home_commune = f.commune(31, "Oran")
    person.save(update_fields=["home_commune"])
    body = profile(api, person.id).data
    assert not PRIVATE_KEYS & set(body)
    assert body["phone_verified"] is True and body["email_verified"] in (True, False)
    assert body["wilaya"]["code"] == 31
    flat = str(body)
    assert "amina@example.dz" not in flat and person.phone_e164 not in flat
    assert "Didouche" not in flat and "Benali" not in flat and "Oran" not in flat


def test_host_sees_guest_and_guest_sees_host(user):
    """Both sides of a stay can open the other's profile; the answer is the same public projection."""
    account, host_user = f.approved_individual_host()
    as_guest = profile(client_for(user), host_user.id)
    as_host = profile(client_for(host_user, account), user.id)
    assert as_guest.status_code == 200 and as_guest.data["is_host"] is True
    assert as_guest.data["identity_verified"] is True
    assert as_host.status_code == 200 and as_host.data["is_host"] is False
    assert "email" not in as_host.data and "phone_e164" not in as_host.data


def test_host_facts_rating_and_organisations(api):
    """Rating comes from the host account; only approved organisations are listed, with their category."""
    account, host_user = f.approved_individual_host()
    account.rating_avg, account.review_count = 4.5, 12
    account.save(update_fields=["rating_avg", "review_count"])
    hotel, owner = f.approved_hotel()
    pending, _ = f.organization_host("agency", approved=False)
    Membership.objects.create(organization=pending.organization, user=owner, role="manager")
    body = profile(api, host_user.id).data
    assert body["host_rating_avg"] == 4.5 and body["host_review_count"] == 12
    orgs = profile(api, owner.id).data["organizations"]
    assert orgs == [{"slug": hotel.organization.slug, "display_name": hotel.organization.display_name,
                     "role": "owner", "business_category": "hotel"}]


def test_hidden_accounts_answer_404(api, admin_user):
    """Suspended, staff and unknown accounts are not shown."""
    suspended = make_user(email="s@example.dz", status=UserStatus.SUSPENDED)
    assert profile(api, suspended.id).status_code == 404
    assert profile(api, admin_user.id).status_code == 404
    assert profile(api, "00000000-0000-0000-0000-000000000000").status_code == 404
