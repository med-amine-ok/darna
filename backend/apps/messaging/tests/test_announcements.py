"""Notifications sent by an admin: who receives them, once, and what is recorded."""

import uuid

import pytest

from apps.accounts.models import StaffProfile, StaffRole, StaffStatus, UserStatus
from apps.audit.models import AuditEvent
from apps.catalog.tests import factories as f
from apps.core.models import OutboxMessage
from apps.hosts.models import Membership
from apps.notifications.models import Notification
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db

URL = "/api/v1/admin/messages/notifications"


@pytest.fixture
def staff(admin_user):
    """API client of a super admin."""
    return client_for(admin_user)


def send(client, audience="all_users", **extra):
    """An admin sends a notification."""
    return client.post(URL, {"id": str(uuid.uuid4()), "audience": audience, "title": "Maintenance {x}",
                             "body": "Tonight at 22:00", **extra}, format="json")


def receivers():
    """Ids of the people who got one."""
    return set(Notification.objects.filter(kind="announcement").values_list("user_id", flat=True))


def test_only_staff(api, user_client):
    """Signed-out callers and ordinary users can neither send nor read."""
    for path in (URL, f"{URL}/audiences"):
        assert api.get(path).status_code == 401
        assert user_client.get(path).status_code == 403
    assert send(user_client).status_code == 403
    assert not receivers()


def test_everyone_sees_it_in_their_account(staff, admin_user, user, user_client):
    """Guests and the admin read the text as typed, unread, in any language; no email is queued."""
    queued = OutboxMessage.objects.count()
    answer = send(staff)
    assert answer.status_code == 201 and answer.data["recipients"] == 2
    for client in (user_client, staff):
        page = client.get("/api/v1/me/notifications", HTTP_ACCEPT_LANGUAGE="ar").data
        assert page["unread_count"] == 1
        assert (page["results"][0]["title"], page["results"][0]["body"]) == ("Maintenance {x}", "Tonight at 22:00")
    assert OutboxMessage.objects.count() == queued


def test_reading_my_own_is_not_an_activity(staff):
    """Marking notifications as read stays out of the activity log; sending one is in it."""
    send(staff, "me")
    assert staff.post("/api/v1/me/notifications/read-all").status_code == 204
    assert staff.get("/api/v1/me/notifications").data["unread_count"] == 0
    assert list(AuditEvent.objects.filter(action__in=["ADMIN_REQUEST", "NOTIFICATION_SEND"])
                .values_list("action", flat=True)) == ["NOTIFICATION_SEND"]


def test_closed_accounts_are_left_out(staff, admin_user, user):
    """Suspended people and deactivated admins get nothing."""
    make_user(email="suspended@example.dz", status=UserStatus.SUSPENDED)
    old = make_user(email="old@bladus.dz", is_staff=True)
    StaffProfile.objects.create(user=old, role=StaffRole.ADMIN, status=StaffStatus.DEACTIVATED)
    send(staff)
    assert receivers() == {admin_user.pk, user.pk}


def test_groups_of_hosts(staff, user):
    """Each group reaches the right approved hosts and teams, and the counts agree."""
    home = f.published_home().host_account.user
    solo = f.approved_individual_host()[0].user
    f.individual_host(approved=False)
    hotel, agency = f.organization_host("hotel")[0], f.organization_host("agency")[0]

    def team(account):
        return set(Membership.objects.filter(organization=account.organization).values_list("user_id", flat=True))

    member = make_user(email="gone@example.dz")
    Membership.objects.create(organization=agency.organization, user=member, role="agent", is_active=False)
    expected = {
        "all_providers": {home.pk, solo.pk} | team(hotel) | team(agency) - {member.pk},
        "home_hosts": {home.pk} | team(hotel),
        "agencies": team(agency) - {member.pk},
    }
    counts = staff.get(f"{URL}/audiences").data
    for audience, people in expected.items():
        Notification.objects.all().delete()
        assert send(staff, audience).status_code == 201
        assert receivers() == people, audience
        assert counts[audience] == len(people)


def test_one_person_or_myself(staff, admin_user, user):
    """The other accounts get nothing; the sent list names the person."""
    make_user(email="other@example.dz")
    assert send(staff, "person").status_code == 400
    assert send(staff, "person", user_id=str(uuid.uuid4())).status_code == 404
    assert send(staff, "person", user_id=str(user.pk)).data["person_name"]
    assert receivers() == {user.pk}
    send(staff, "me")
    assert receivers() == {user.pk, admin_user.pk}


def test_empty_group_and_empty_text(staff):
    """Nothing is recorded when nobody would get it or the text is missing."""
    assert send(staff, "agencies").data["code"] == "no_recipients"
    assert send(staff, title="  ").status_code == 400
    assert not AuditEvent.objects.filter(action="NOTIFICATION_SEND").exists()


def test_a_retry_sends_once(staff, user):
    """The same id twice notifies people once and shows one row in the sent list."""
    key = str(uuid.uuid4())
    first, second = send(staff, id=key), send(staff, id=key)
    assert first.data == second.data
    assert Notification.objects.filter(user=user).count() == 1
    rows = staff.get(URL).data
    assert rows["count"] == 1 and rows["results"][0]["id"] == key and rows["results"][0]["sent_by"]
