"""Admin accounts made by a super admin, and the activity log of what they do (BR-STF-01, BR-STF-02)."""

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import SessionToken, StaffProfile, StaffRole, User
from apps.accounts.tests.conftest import STAFF_PASSWORD, make_staff
from apps.audit.models import AuditEvent
from conftest import client_for

pytestmark = pytest.mark.django_db

STAFF = "/api/v1/admin/staff"
EVENTS = "/api/v1/admin/audit-events"
LOGIN = "/api/v1/admin/auth/login"


@pytest.fixture(autouse=True)
def _staff_mfa_off(settings):
    """The decision in force: username and password open the panel."""
    settings.STAFF_MFA_REQUIRED = False


def create(client, username="yacine", password=STAFF_PASSWORD):
    """Create an admin through the API."""
    return client.post(STAFF, {"username": username, "password": password}, format="json")


def sign_in(username="yacine", password=STAFF_PASSWORD):
    """Sign in with a username; returns the response and a client using its session."""
    res = APIClient().post(LOGIN, {"username": username, "password": password}, format="json")
    client = APIClient()
    if res.status_code == 200:
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['session_token']}")
    return res, client


def test_created_admin_signs_in_and_is_not_super(admin_client):
    """The account works with its username (any case), as a plain admin without the two reserved permissions."""
    res = create(admin_client, "Yacine")
    assert res.status_code == 201, res.data
    assert res.data["username"] == "yacine" and res.data["role"] == "admin" and res.data["email"] is None
    assert "password" not in res.data

    login, client = sign_in("YACINE")
    assert login.status_code == 200 and login.data["status"] == "authenticated"
    session = client.get("/api/v1/admin/auth/session").data
    assert session["user"]["role"] == "admin" and "users.view" in session["permissions"]
    assert not {"team.manage", "audit.view"} & set(session["permissions"])
    assert client.get("/api/v1/admin/users").status_code == 200


def test_role_cannot_be_chosen(admin_client):
    """Asking for a super admin is refused, not silently ignored."""
    body = {"username": "boss", "password": STAFF_PASSWORD, "role": "super_admin"}
    assert admin_client.post(STAFF, body, format="json").status_code == 400
    assert not StaffProfile.objects.filter(username="boss").exists()


@pytest.mark.parametrize("username, password", [("ab", STAFF_PASSWORD), ("a b c", STAFF_PASSWORD),
                                                ("x@y.dz", STAFF_PASSWORD), ("yacine", "short"),
                                                ("yacine", "123456789012")])
def test_bad_username_or_password_is_refused(admin_client, username, password):
    """Usernames never look like an email; weak passwords are refused."""
    assert create(admin_client, username, password).status_code == 400


def test_username_is_unique_whatever_the_case(admin_client):
    """409 username_taken."""
    assert create(admin_client).status_code == 201
    res = create(admin_client, "YACINE")
    assert res.status_code == 409 and res.data["code"] == "username_taken"


def test_plain_admin_cannot_manage_admins_or_read_the_log(admin_client, admin_user):
    """Every team and activity endpoint answers 403 to a plain admin, the audit export too."""
    staff_id = create(admin_client).data["user_id"]
    _, client = sign_in()
    assert client.get(STAFF).status_code == 403
    assert create(client, "other").status_code == 403
    assert client.delete(f"{STAFF}/{admin_user.id}").status_code == 403
    assert client.patch(f"{STAFF}/{staff_id}", {"role": "admin"}).status_code == 403
    assert client.post(f"{STAFF}/{admin_user.id}/password", {"password": "Another-pass-9876"}).status_code == 403
    assert client.get(EVENTS).status_code == 403
    assert client.get(f"{EVENTS}/staff").status_code == 403
    assert client.post("/api/v1/admin/exports", {"dataset": "audit", "filters": {}}, format="json").status_code == 403


def test_removed_admin_is_locked_out_and_the_name_is_free(admin_client):
    """Removal ends the session, blocks sign-in, hides the account and keeps the history."""
    staff_id = create(admin_client).data["user_id"]
    _, client = sign_in()
    assert admin_client.delete(f"{STAFF}/{staff_id}").status_code == 204
    assert client.get("/api/v1/admin/auth/session").status_code == 401
    assert sign_in()[0].status_code == 400
    assert staff_id not in [row["user_id"] for row in admin_client.get(STAFF).data["results"]]
    assert admin_client.delete(f"{STAFF}/{staff_id}").status_code == 404
    assert admin_client.post(f"{STAFF}/{staff_id}/activate").status_code == 404

    rows = {row["user_id"]: row for row in admin_client.get(f"{EVENTS}/staff").data["results"]}
    assert rows[staff_id]["status"] == "removed" and rows[staff_id]["display_name"] == "yacine"
    assert rows[staff_id]["actions"] == 1  # the sign-in
    assert create(admin_client).status_code == 201


def test_super_admins_are_protected(admin_client, admin_user, second_admin):
    """No self-removal, two super admins stay, and nobody sets a super admin's password."""
    assert admin_client.delete(f"{STAFF}/{admin_user.id}").data["code"] == "cannot_remove_self"
    assert admin_client.delete(f"{STAFF}/{second_admin.id}").data["code"] == "last_admin"
    res = admin_client.post(f"{STAFF}/{second_admin.id}/password", {"password": "Another-pass-9876"})
    assert res.status_code == 403 and res.data["code"] == "super_admin_protected"
    make_staff("third-super@bladus.dz", mfa=False, role=StaffRole.SUPER_ADMIN)
    assert admin_client.delete(f"{STAFF}/{second_admin.id}").status_code == 204


def test_new_password_signs_the_admin_out(admin_client):
    """The old password and the open sessions stop working."""
    staff_id = create(admin_client).data["user_id"]
    _, client = sign_in()
    assert admin_client.post(f"{STAFF}/{staff_id}/password", {"password": "Another-pass-9876"}).status_code == 204
    assert client.get("/api/v1/admin/auth/session").status_code == 401
    assert sign_in()[0].status_code == 400
    assert sign_in(password="Another-pass-9876")[0].status_code == 200


def test_activity_of_one_profile_and_overall(admin_client, admin_user, user):
    """Sign-in, a change and the sign-out are listed under the admin; the overall list holds everybody's."""
    staff_id = create(admin_client).data["user_id"]
    _, client = sign_in()
    client.post(f"/api/v1/admin/users/{user.id}/suspend", {"reason": "Spam messages to hosts"}, format="json")
    client.delete("/api/v1/admin/auth/session")

    mine = admin_client.get(EVENTS, {"actor": staff_id}).data["results"]
    assert [row["action"] for row in mine] == ["STAFF_LOGOUT", "USER_SUSPEND", "STAFF_LOGIN"]
    assert {row["actor"]["role"] for row in mine} == {"admin"}
    overall = admin_client.get(EVENTS, {"actor_kind": "admin"}).data["results"]
    assert {row["actor"]["id"] for row in overall} == {staff_id, str(admin_user.id)}
    both = admin_client.get(EVENTS, {"actor": staff_id, "object_type": "staff_session,user"}).data
    assert both["count"] == 3
    export = admin_client.post("/api/v1/admin/exports", {"dataset": "audit", "filters": {
        "actor": staff_id, "actor_kind": "admin", "object_type": "staff_session,user"}}, format="json")
    assert export.status_code == 201 and export.data["row_count"] == 3
    assert STAFF_PASSWORD not in str(list(AuditEvent.objects.values_list("before", "after", "note")))


def test_a_change_no_service_audited_is_still_recorded(admin_client, admin_user, monkeypatch):
    """The safety net adds one ADMIN_REQUEST row; reads, refusals and audited changes add none."""
    create(admin_client)
    admin_client.get(STAFF)
    create(admin_client)  # refused: name taken
    assert not AuditEvent.objects.filter(action="ADMIN_REQUEST").exists()

    monkeypatch.setattr("apps.accounts.services.audit.record", lambda **kwargs: None)
    monkeypatch.setattr("apps.audit.middleware.services", _RealServices())
    assert create(admin_client, "forgotten").status_code == 201
    row = AuditEvent.objects.get(action="ADMIN_REQUEST")
    assert row.actor == admin_user and row.note == f"POST {STAFF}" and row.actor_kind == "admin"


class _RealServices:
    """The audit services as they were at import, untouched by the monkeypatch above."""

    def __init__(self):
        """Keep the original functions."""
        self.request_events, self.record = _EVENTS, _RECORD


from apps.audit import services as _services  # noqa: E402  (originals for _RealServices)

_EVENTS, _RECORD = _services.request_events, _services.record


def test_website_change_is_not_staff_activity(user_client):
    """A guest's own change never lands in the staff activity."""
    user_client.patch("/api/v1/me", {"first_name_latin": "Yacine"})
    assert not AuditEvent.objects.filter(action="ADMIN_REQUEST").exists()


def test_migration_promotes_active_staff_and_reserves_two_permissions(db):
    """0013: active staff become super admins, a deactivated one does not; the reverse merges the roles."""
    import importlib

    from django.apps import apps as registry

    migration = importlib.import_module("apps.accounts.migrations.0013_super_admin_role")
    active, _ = make_staff("a@bladus.dz", mfa=False)
    gone, _ = make_staff("b@bladus.dz", mfa=False, status="deactivated")
    migration.split(registry, None)
    assert StaffProfile.objects.get(user=active).role == "super_admin"
    assert StaffProfile.objects.get(user=gone).role == "admin"
    migration.merge(registry, None)
    assert StaffProfile.objects.get(user=active).role == "admin"


def test_only_staff_may_have_neither_email_nor_phone():
    """The relaxed rule stays closed for guests."""
    with pytest.raises(ValueError):
        User.objects.create_user(password=STAFF_PASSWORD)


def test_session_of_deactivated_admin_ends(admin_client):
    """A plain admin can be paused even when there is a single super admin."""
    staff_id = create(admin_client).data["user_id"]
    sign_in()
    assert admin_client.post(f"{STAFF}/{staff_id}/deactivate").status_code == 200
    assert not SessionToken.objects.filter(user_id=staff_id, revoked_at__isnull=True).exists()
    assert client_for(User.objects.get(pk=staff_id)).get("/api/v1/admin/auth/session").status_code in (401, 403)
