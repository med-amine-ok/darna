"""
Guest and host find each other after a booking (product fix, 2026-12).

- creating a booking opens its thread at once and posts the guest's note;
- an organisation booking reaches every team member who may reply (BR-ORG-01);
- ``other_party.profile`` links each side to the other's public profile, never contact details;
- the guest booking names the host with its public profile link.
"""

import pytest

from apps.catalog.tests import factories as f
from apps.hosts.models import Membership
from apps.messaging.models import Conversation, Message
from apps.pricing import services as pricing
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db

URL = "/api/v1/conversations"
BOOK_URL = "/api/v1/me/bookings"


def book(client, quote, note: str | None = None):
    """``POST /me/bookings`` with an optional note to the host."""
    body = {"quote_id": str(quote.id)}
    if note is not None:
        body["guest_message"] = note
    return client.post(BOOK_URL, body, format="json")


def home_quote(listing):
    """A quote for two nights in ten days."""
    return pricing.build_quote(listing_id=listing.id, check_in=f.future(10), check_out=f.future(12), guests=2)


def test_booking_opens_thread_with_guest_note(user, user_client):
    """The booking creates its thread; the request note is the guest's first message and the host sees it."""
    listing = f.published_home(None, title="Villa Tipaza", approval_mode="request")
    response = book(user_client, home_quote(listing), note="We arrive late, around 22h.")
    assert response.status_code == 201, response.data
    conversation = Conversation.objects.get(booking_id=response.data["id"])
    assert conversation.kind == "booking" and conversation.guest_id == user.id
    assert conversation.host_account_id == listing.host_account_id
    message = Message.objects.get(conversation=conversation)
    assert message.sender_id == user.id and message.body == "We arrive late, around 22h."

    host = client_for(listing.host_account.user, listing.host_account)
    inbox = host.get(URL, {"as": "host"}).data["results"]
    assert [row["id"] for row in inbox] == [str(conversation.id)]

    # "Message host" from the booking finds the same thread (no duplicate).
    found = user_client.post(URL, {"booking_id": response.data["id"]}, format="json")
    assert found.status_code == 200 and found.data["id"] == str(conversation.id)


def test_booking_without_note_opens_empty_thread(user, user_client):
    """No note: the thread exists with no message, so either side can write first."""
    listing = f.published_home(None, approval_mode="instant")
    response = book(user_client, home_quote(listing))
    assert response.status_code == 201, response.data
    conversation = Conversation.objects.get(booking_id=response.data["id"])
    assert not Message.objects.filter(conversation=conversation).exists()


def test_guest_sees_host_profile_link_and_host_sees_guest_profile(user, user_client):
    """Solo host: ``profile`` is the person; host side: ``profile`` is the guest. No email or phone anywhere."""
    listing = f.published_home(None, approval_mode="request")
    booking_id = book(user_client, home_quote(listing)).data["id"]
    mine = user_client.post(URL, {"booking_id": booking_id}, format="json").data
    host_user = listing.host_account.user
    assert mine["other_party"]["profile"] == {
        "kind": "user", "user_id": str(host_user.id), "handle": host_user.handle or None,
        "organization_slug": None, "business_category": None,
    }
    host = client_for(host_user, listing.host_account)
    theirs = host.post(URL, {"booking_id": booking_id}, format="json").data
    assert theirs["other_party"]["id"] == str(user.id)
    assert theirs["other_party"]["profile"]["user_id"] == str(user.id)
    flat = str(mine) + str(theirs)
    assert user.email not in flat and host_user.email not in flat
    assert user.phone_e164 not in flat


def test_guest_booking_names_host_profile(user, user_client):
    """``GET /me/bookings/{id}`` gives the host's public profile link (solo host: user id)."""
    listing = f.published_home(None, approval_mode="request")
    booking_id = book(user_client, home_quote(listing)).data["id"]
    host = user_client.get(f"{BOOK_URL}/{booking_id}").data["host"]
    assert host["user_id"] == str(listing.host_account.user_id)
    assert host["organization_slug"] is None


def test_org_booking_thread_reaches_team_members(user, user_client):
    """Hotel booking: the guest sees the organisation page as the profile; a team manager answers in the thread."""
    account, owner = f.approved_hotel()
    hotel, room = f.published_hotel(account)
    quote = pricing.build_quote(listing_id=hotel.id, room_type_id=room.id, check_in=f.future(10),
                                check_out=f.future(12), guests=2)
    response = book(user_client, quote, note="Is breakfast included?")
    assert response.status_code == 201, response.data
    booking_id = response.data["id"]
    assert response.data["host"]["organization_slug"] == account.organization.slug
    assert response.data["host"]["business_category"] == "hotel"

    mine = user_client.post(URL, {"booking_id": booking_id}, format="json").data
    assert mine["other_party"]["profile"]["kind"] == "organization"
    assert mine["other_party"]["profile"]["organization_slug"] == account.organization.slug

    manager = make_user(email="manager@example.dz")
    Membership.objects.create(organization=account.organization, user=manager, role="manager")
    for person in (owner, manager):
        client = client_for(person, account)
        inbox = client.get(URL, {"as": "host"}).data["results"]
        assert [row["id"] for row in inbox] == [mine["id"]], person.email
    reply = client_for(manager, account).post(f"{URL}/{mine['id']}/messages", {"body": "Yes, from 7h."}, format="json")
    assert reply.status_code == 201, reply.data


def test_stranger_cannot_open_booking_thread(user, user_client):
    """Someone else asking for the booking thread gets 404 (OWASP API1)."""
    listing = f.published_home(None, approval_mode="request")
    booking_id = book(user_client, home_quote(listing)).data["id"]
    stranger = client_for(make_user(email="stranger@example.dz"))
    assert stranger.post(URL, {"booking_id": booking_id}, format="json").status_code == 404
