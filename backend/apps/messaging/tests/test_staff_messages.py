"""Messages page of the admin panel: threads by profile (read only, audited) and support threads with anyone."""

import uuid

import pytest

from apps.accounts.models import StaffProfile, StaffRole, StaffStatus
from apps.audit.models import AuditEvent
from apps.catalog.tests import factories as f
from apps.core.money import dzd
from apps.messaging.models import Conversation, Message
from apps.notifications.models import Notification
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db

ADMIN = "/api/v1/admin/messages"
URL = "/api/v1/conversations"


@pytest.fixture
def staff(admin_user):
    """API client of a super admin."""
    return client_for(admin_user)


@pytest.fixture
def thread(user, user_client):
    """A guest asked a solo host about a villa, with a phone number, and the host answered. ``(id, host user)``."""
    listing = f.published_home(None, title="Villa Tipaza", base_price_minor=dzd(18_500))
    answer = user_client.post(URL, {"listing_id": str(listing.id), "first_message": "Call me on 0555 12 34 56"},
                              format="json")
    host = listing.host_account.user
    client_for(host, listing.host_account).post(f"{URL}/{answer.data['id']}/messages", {"body": "Welcome"}, format="json")
    return answer.data["id"], host


def write(client, person, body="Hello from BLADUS", **extra):
    """An admin writes to a person."""
    return client.post(f"{ADMIN}/contacts/{person.pk}", {"body": body, **extra}, format="json")


@pytest.mark.parametrize("path", ["unread", "profiles", "contacts", f"profiles/{uuid.uuid4()}/conversations",
                                  f"contacts/{uuid.uuid4()}", f"conversations/{uuid.uuid4()}"])
def test_only_staff(api, user_client, path):
    """Signed-out callers and ordinary users never reach these endpoints."""
    assert api.get(f"{ADMIN}/{path}").status_code == 401
    assert user_client.get(f"{ADMIN}/{path}").status_code == 403


def test_plain_admin_may_use_it():
    """A plain admin reads and writes too."""
    admin = make_user(email="plain@bladus.dz", is_staff=True)
    StaffProfile.objects.create(user=admin, role=StaffRole.ADMIN, status=StaffStatus.ACTIVE)
    client = client_for(admin)
    assert client.get(f"{ADMIN}/profiles").status_code == 200
    assert write(client, make_user(email="someone@example.dz")).status_code == 201


def test_profiles_list_both_sides_of_a_thread(staff, user, thread):
    """The guest and the host both appear with one thread; people who never chatted do not."""
    _id, host = thread
    make_user(email="silent@example.dz")
    rows = staff.get(f"{ADMIN}/profiles").data["results"]
    assert {row["id"] for row in rows} == {str(user.pk), str(host.pk)}
    assert all(row["conversation_count"] == 1 for row in rows)
    assert {row["id"]: row["is_host"] for row in rows} == {str(user.pk): False, str(host.pk): True}


def test_threads_of_a_profile_name_the_other_person(staff, user, thread):
    """From the guest the other side is the host, and the other way round."""
    conversation_id, host = thread
    seen = staff.get(f"{ADMIN}/profiles/{user.pk}/conversations").data["results"]
    assert [row["id"] for row in seen] == [conversation_id]
    assert seen[0]["profile_side"] == "guest" and seen[0]["other"]["user_id"] == str(host.pk)
    assert seen[0]["title"] == "Villa Tipaza" and seen[0]["last_message"]["preview"] == "Welcome"
    seen = staff.get(f"{ADMIN}/profiles/{host.pk}/conversations").data["results"]
    assert seen[0]["profile_side"] == "host" and seen[0]["other"]["user_id"] == str(user.pk)


def test_organisation_threads_belong_to_the_active_team(staff, user, thread):
    """A team member of an organisation sees its threads on their profile, a former member does not."""
    from apps.hosts.models import Membership

    conversation_id, _host = thread
    account, owner = f.organization_host("hotel")
    Conversation.objects.filter(pk=conversation_id).update(host_account=account)
    seen = staff.get(f"{ADMIN}/profiles/{owner.pk}/conversations").data["results"]
    assert [row["id"] for row in seen] == [conversation_id]
    other = staff.get(f"{ADMIN}/profiles/{user.pk}/conversations").data["results"][0]["other"]
    assert other["is_organization"] is True and other["user_id"] is None
    Membership.objects.filter(user=owner).update(is_active=False)
    assert staff.get(f"{ADMIN}/profiles/{owner.pk}/conversations").data["results"] == []


def test_reading_a_thread_shows_the_original_and_is_audited(staff, admin_user, thread):
    """The hidden phone number is readable and marked; opening writes one audit row, paging and marking none."""
    conversation_id, _host = thread
    page = staff.get(f"{ADMIN}/conversations/{conversation_id}").data
    assert [row["body"] for row in page["results"]] == ["Welcome", "Call me on 0555 12 34 56"]
    assert [row["hidden_from_other"] for row in page["results"]] == [False, True]
    staff.get(f"{ADMIN}/conversations/{conversation_id}", {"before": page["results"][0]["id"]})
    staff.get(f"{ADMIN}/conversations/{conversation_id}", {"after": page["results"][0]["id"]})
    events = AuditEvent.objects.filter(action="CONVERSATION_VIEW", object_id=conversation_id, actor=admin_user)
    assert events.count() == 1


def test_a_private_thread_cannot_be_written_to(staff, thread):
    """Staff only read the threads between two people."""
    assert staff.post(f"{ADMIN}/conversations/{thread[0]}", {"body": "hi"}, format="json").status_code == 405
    assert Message.objects.count() == 2


def test_contacts_lists_everyone_but_staff_and_deleted(staff, admin_user, user):
    """Every guest and host is listed, also without any message; running support threads come first."""
    from django.utils import timezone

    first = make_user(email="first@example.dz")
    gone = make_user(email="gone@example.dz")
    gone.deleted_at = timezone.now()
    gone.save(update_fields=["deleted_at"])
    write(staff, user)
    rows = staff.get(f"{ADMIN}/contacts").data["results"]
    assert [row["id"] for row in rows] == [str(user.pk), str(first.pk)]
    assert rows[0]["last_message"] == "Hello from BLADUS" and rows[1]["last_message"] is None
    refused = write(staff, gone)
    assert refused.status_code == 422 and refused.data["code"] == "user_deleted"
    assert write(staff, admin_user).status_code == 404


def test_search_matches_a_full_name(staff):
    """First and last name together, or the email."""
    karim = make_user(email="k@example.dz", first_name_latin="Karim", last_name_latin="Mansouri")
    make_user(email="z@example.dz", first_name_latin="Karim", last_name_latin="Ziani")
    for q in ("karim mansouri", "k@example.dz"):
        assert [row["id"] for row in staff.get(f"{ADMIN}/contacts", {"q": q}).data["results"]] == [str(karim.pk)]


def test_support_thread_both_ways(staff, admin_user, user, user_client):
    """The person gets it in their inbox from "BLADUS", answers, and the badge counts it until an admin reads it."""
    sent = write(staff, user, "Write to us at help@bladus.dz")
    assert sent.status_code == 201
    inbox = user_client.get(URL).data
    assert inbox["unread_total"] == 1
    row = inbox["results"][0]
    assert row["kind"] == "support" and row["other_party"]["display_name"] == "BLADUS"
    received = user_client.get(f"{URL}/{row['id']}/messages").data["results"][0]
    assert received["body"] == "Write to us at help@bladus.dz" and received["is_masked"] is False
    assert received["sender"] == {"id": None, "display_name": "BLADUS", "avatar_url": None}
    note = Notification.objects.get(user=user, kind="message.support")
    assert note.link == f"/messages/{row['id']}"

    assert staff.get(f"{ADMIN}/unread").data == {"unread": 0}
    assert user_client.post(f"{URL}/{row['id']}/messages", {"body": "Thank you"}, format="json").status_code == 201
    assert staff.get(f"{ADMIN}/unread").data == {"unread": 1}
    assert staff.get(f"{ADMIN}/contacts").data["results"][0]["unread"] == 1
    page = staff.get(f"{ADMIN}/contacts/{user.pk}").data
    assert [(m["side"], m["body"]) for m in page["results"]] == [
        ("guest", "Thank you"), ("staff", "Write to us at help@bladus.dz")]
    assert staff.get(f"{ADMIN}/unread").data == {"unread": 0}


def test_read_by_one_admin_is_read_for_all(staff, user, user_client):
    """A second admin sees no unread badge for what a colleague opened."""
    write(staff, user)
    conversation = Conversation.objects.get()
    user_client.post(f"{URL}/{conversation.pk}/messages", {"body": "Question"}, format="json")
    colleague = make_user(email="colleague@bladus.dz", is_staff=True)
    StaffProfile.objects.create(user=colleague, role=StaffRole.ADMIN, status=StaffStatus.ACTIVE)
    client_for(colleague).get(f"{ADMIN}/contacts/{user.pk}")
    assert staff.get(f"{ADMIN}/unread").data == {"unread": 0}


def test_one_thread_per_person_and_safe_retry(staff, user):
    """Several messages share one thread; the same client id is stored once and audited once."""
    first = write(staff, user, "One", client_message_id="a1")
    again = write(staff, user, "One", client_message_id="a1")
    assert first.data["id"] == again.data["id"]
    write(staff, user, "Two")
    assert Conversation.objects.count() == 1 and Message.objects.count() == 2
    events = AuditEvent.objects.filter(action="SUPPORT_MESSAGE_SEND", object_id=str(user.pk))
    assert events.count() == 2 and "One" not in str(events.values_list("after", "note"))


def test_support_threads_stay_out_of_the_private_part(staff, user):
    """A thread with BLADUS is not one of the profile's chats with other users."""
    write(staff, user)
    assert staff.get(f"{ADMIN}/profiles").data["results"] == []
    assert staff.get(f"{ADMIN}/conversations/{Conversation.objects.get().pk}").status_code == 404


def test_list_query_count_does_not_grow(staff, django_assert_max_num_queries):
    """No query per row."""
    for i in range(12):
        write(staff, make_user(email=f"p{i}@example.dz"))
    with django_assert_max_num_queries(15):
        assert len(staff.get(f"{ADMIN}/contacts").data["results"]) == 12
