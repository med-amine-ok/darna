"""
Solo host application (BR-HST-01, BR-HST-03, BR-HST-04): identity first,
pending until an admin approves, listings only once approved.
"""

from decimal import Decimal

import pytest

from apps.catalog.tests import factories as f
from apps.hosts.models import HostAccount, HostDocument, VerificationStatus
from apps.notifications.models import Notification
from conftest import client_for, make_user

pytestmark = pytest.mark.django_db

URL = "/api/v1/host/individual/application"


def identity(**extra) -> dict:
    """A complete identity body."""
    return {
        "full_name": "Amina Benali", "birth_date": "1990-04-12", "id_document_type": "national_id",
        "id_document_number": "1099 1234 5678", "id_document_url": "https://files.example.dz/id-amina.jpg",
        "commune": f.commune().id, "address_line": "12 rue Didouche Mourad", **extra,
    }


def listing_body() -> dict:
    """A small home listing body for ``POST /host/listings``."""
    f.reference_data()
    return {"vertical": "home", "title": "Flat in Hydra", "commune": f.commune().id, "latitude": "36.750000",
            "longitude": "3.050000", "base_price_minor": 1_500_000}


def test_save_without_submit_keeps_the_application_applied():
    """A partial save creates the solo host account in ``applied`` with what was given."""
    user = make_user(email="amina@example.dz")
    client = client_for(user)
    assert client.get(URL).status_code == 404
    response = client.put(URL, {"full_name": "Amina"}, format="json")
    assert response.status_code == 200, response.json()
    body = response.json()
    assert body["verification_status"] == "applied" and body["identity"]["full_name"] == "Amina"
    assert body["identity"]["phone_e164"] == user.phone_e164
    assert client.get(URL).json()["identity"]["full_name"] == "Amina"


def test_submit_needs_every_identity_field():
    """``submit`` with missing fields: 422 ``application_incomplete`` with the field ids."""
    client = client_for(make_user(email="partial@example.dz"))
    response = client.put(URL, {"full_name": "Amina Benali", "submit": True}, format="json")
    assert response.status_code == 422
    assert response.json()["code"] == "application_incomplete"
    assert {"id_document_type", "id_document_number", "commune", "address_line"} <= set(response.json()["errors"])


def test_identity_values_are_validated():
    """A minor or a malformed ID number is refused with field errors."""
    client = client_for(make_user(email="young@example.dz"))
    response = client.put(URL, identity(birth_date="2015-01-01", id_document_number="12<script>"), format="json")
    assert response.status_code == 400
    assert {"birth_date", "id_document_number"} <= set(response.json()["errors"])


def test_unverified_phone_cannot_apply():
    """The solo host account needs a verified phone first (DEC-012)."""
    client = client_for(make_user(email="nophone@example.dz", verified=False))
    response = client.put(URL, identity(), format="json")
    assert response.status_code == 403 and response.json()["code"] == "phone_not_verified"


def test_submitted_application_is_pending_and_cannot_create_listings():
    """After submit the account is under review: the listings API refuses with ``host_not_approved``."""
    user = make_user(email="pending@example.dz")
    client = client_for(user)
    response = client.put(URL, {**identity(), "submit": True}, format="json")
    assert response.status_code == 200, response.json()
    body = response.json()
    assert body["verification_status"] == "under_review"
    assert body["id_document"]["doc_type"] == "national_id" and body["id_document"]["status"] == "pending"
    account = HostAccount.objects.get(user=user)
    assert account.submitted_at is not None

    host_client = client_for(user, account)
    created = host_client.post("/api/v1/host/listings", listing_body(), format="json")
    assert created.status_code == 403 and created.json()["code"] == "host_not_approved"
    assert host_client.get("/api/v1/host/account").json()["verification_status"] == "under_review"


def test_admin_rejects_with_reason_then_host_resubmits_and_is_approved(admin_client, django_capture_on_commit_callbacks):
    """Reject keeps the reason for the host and tells them; a resubmit goes back to review; approve unlocks listings."""
    user = make_user(email="resubmit@example.dz")
    client = client_for(user)
    client.put(URL, {**identity(), "submit": True}, format="json")
    account = HostAccount.objects.get(user=user)

    short = admin_client.post(f"/api/v1/admin/hosts/{account.id}/reject", {"reason": "no"}, format="json")
    assert short.status_code == 422
    reason = "The ID photo is blurry, please send a sharper one."
    with django_capture_on_commit_callbacks(execute=True):
        with_reason = admin_client.post(f"/api/v1/admin/hosts/{account.id}/reject", {"reason": reason}, format="json")
    assert with_reason.status_code == 200, with_reason.json()
    assert with_reason.json()["verification_note"] == reason
    assert with_reason.json()["identity"]["full_name"] == "Amina Benali"
    rejected = client.get(URL).json()
    assert rejected["verification_status"] == "rejected" and rejected["verification_note"] == reason
    assert Notification.objects.filter(user=user, kind="verification.rejected").exists()

    resubmit = client.put(URL, {**identity(id_document_url="https://files.example.dz/id-amina-2.jpg"), "submit": True},
                          format="json")
    assert resubmit.status_code == 200
    assert resubmit.json()["verification_status"] == "under_review" and resubmit.json()["verification_note"] == ""
    # The new scan replaces the old pending one.
    alive = HostDocument.objects.alive().filter(host_account=account)
    assert [d.file_url for d in alive] == ["https://files.example.dz/id-amina-2.jpg"]

    with django_capture_on_commit_callbacks(execute=True):
        approved = admin_client.post(f"/api/v1/admin/hosts/{account.id}/approve", format="json")
    assert approved.status_code == 200 and approved.json()["verification_status"] == "approved"
    assert Notification.objects.filter(user=user, kind="verification.approved").exists()
    locked = client.put(URL, identity(full_name="Someone Else"), format="json")
    assert locked.status_code == 409 and locked.json()["code"] == "application_locked"

    account.refresh_from_db()
    created = client_for(user, account).post("/api/v1/host/listings", listing_body(), format="json")
    assert created.status_code == 201 and created.json()["status"] == "draft"


def test_request_changes_note_is_shown_and_agency_decisions_notify_the_owner(
    admin_client, django_capture_on_commit_callbacks
):
    """Changes requested keeps the note on the account; organisation decisions notify the owner."""
    user = make_user(email="changes@example.dz")
    client = client_for(user)
    client.put(URL, {**identity(), "submit": True}, format="json")
    account = HostAccount.objects.get(user=user)
    note = "Please add your full street address with the number."
    admin_client.post(f"/api/v1/admin/hosts/{account.id}/request-changes", {"reason": note}, format="json")
    account.refresh_from_db()
    assert account.verification_status == VerificationStatus.CHANGES_REQUESTED
    assert client_for(user, account).get("/api/v1/host/account").json()["verification_note"] == note
    assert client.put(URL, {"submit": True}, format="json").json()["verification_status"] == "under_review"

    agency, owner = f.organization_host("agency", approved=False)
    with django_capture_on_commit_callbacks(execute=True):
        admin_client.post(f"/api/v1/admin/hosts/{agency.id}/approve", format="json")
    assert Notification.objects.filter(user=owner, kind="verification.approved").exists()


def test_unapproved_solo_host_cannot_submit_an_existing_draft():
    """A draft left from before (or made by staff) cannot be sent to review while the host is not approved."""
    host, user = f.individual_host(approved=False)
    listing = f.listing(host, "home", latitude=Decimal("36.75"), longitude=Decimal("3.05"))
    response = client_for(user, host).post(f"/api/v1/host/listings/{listing.id}/status",
                                           {"status": "pending_review"}, format="json")
    assert response.status_code == 403 and response.json()["code"] == "host_not_approved"
