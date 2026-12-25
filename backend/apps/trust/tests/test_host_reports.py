"""Tests of host reports: stored, sent to every active admin at once, never to the host."""

import uuid

import pytest

from apps.accounts.models import StaffProfile, StaffRole, StaffStatus
from apps.catalog.tests.factories import individual_host, organization_host
from apps.notifications.models import Notification
from apps.trust.models import HostReport
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db

URL = "/api/v1/host-reports"
BODY = {"reason_code": "scam", "note": "Asked me to pay outside the site."}


def test_report_reaches_every_active_admin(admin_user, admin_client, user_client):
    """One report: one unread notification per active admin, with the reason in their language and a link."""
    second = make_user(email="second@bladus.dz", is_staff=True)
    StaffProfile.objects.create(user=second, role=StaffRole.ADMIN, status=StaffStatus.ACTIVE)
    former = make_user(email="former@bladus.dz", is_staff=True)
    StaffProfile.objects.create(user=former, role=StaffRole.ADMIN, status=StaffStatus.DEACTIVATED)
    _, owner = individual_host()
    assert user_client.post(URL, {**BODY, "user_id": str(owner.pk)}, format="json").status_code == 204
    notes = Notification.objects.filter(kind="host.reported")
    assert set(notes.values_list("user_id", flat=True)) == {admin_user.pk, second.pk}
    page = admin_client.get("/api/v1/me/notifications", HTTP_ACCEPT_LANGUAGE="en").json()
    assert page["unread_count"] == 1
    row = page["results"][0]
    assert owner.display_name in row["title"]
    assert "Scam or fraud" in row["body"] and BODY["note"] in row["body"]
    assert row["link"] == f"/users/{owner.pk}"


def test_report_an_organisation(admin_user, user_client):
    """An organisation page reports its host account; the link opens the host in the panel."""
    account, _ = organization_host("agency")
    assert user_client.post(URL, {**BODY, "host_account_id": str(account.pk)}, format="json").status_code == 204
    assert Notification.objects.get(kind="host.reported").link == f"/hosts/{account.pk}"


def test_second_report_within_a_day_is_refused(admin_user, user_client):
    """409 ``already_reported`` and no second notification."""
    _, owner = individual_host()
    body = {**BODY, "user_id": str(owner.pk)}
    user_client.post(URL, body, format="json")
    again = user_client.post(URL, body, format="json")
    assert again.status_code == 409 and again.data["code"] == "already_reported"
    assert Notification.objects.filter(kind="host.reported").count() == 1


def test_refused_reports(api, user, user_client):
    """Signed out, oneself, not a host, unknown, bad reason, too short, no target."""
    _, owner = individual_host()
    body = {**BODY, "user_id": str(owner.pk)}
    assert api.post(URL, body, format="json").status_code == 401
    assert client_for(owner).post(URL, body, format="json").data["code"] == "cannot_report_self"
    assert user_client.post(URL, {**body, "user_id": str(user.pk)}, format="json").status_code == 404
    assert user_client.post(URL, {**body, "user_id": str(uuid.uuid4())}, format="json").status_code == 404
    assert user_client.post(URL, {**body, "reason_code": "nope"}, format="json").status_code == 422
    assert user_client.post(URL, {**body, "note": "short"}, format="json").status_code == 400
    assert user_client.post(URL, BODY, format="json").status_code == 400
    assert not HostReport.objects.exists()


def test_staff_kind_is_not_a_guest_preference(user_client):
    """Guests get no switch for a kind only admins receive."""
    rows = user_client.get("/api/v1/me/notification-preferences").json()["results"]
    assert "host.reported" not in {row["kind"] for row in rows}
