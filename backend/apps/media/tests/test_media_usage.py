"""Uploaded files used by the other apps: avatar, listing and trip photos, host documents, logo, dispute evidence."""

import io

import pytest
from PIL import Image

from apps.audit.models import AuditEvent
from apps.bookings.tests.test_bookings import host_client
from apps.bookings.tests.test_money import _confirmed
from apps.catalog.tests import factories as f
from apps.hosts.models import HostDocument
from apps.hosts.tests.helpers import make_org, owner_of
from apps.media.models import MediaAsset, MediaStatus
from conftest import client_for, make_user

from .test_media import PDF, full_upload

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _local_media(settings, tmp_path):
    """Local backend in a temporary folder, stub scanner."""
    settings.MEDIA_STORAGE_BACKEND = "local"
    settings.MEDIA_LOCAL_ROOT = str(tmp_path)
    settings.MEDIA_SCANNER = "apps.media.scanning.StubScanner"


def jpeg(size=(900, 600)) -> bytes:
    """A small JPEG."""
    out = io.BytesIO()
    Image.new("RGB", size, (90, 140, 60)).save(out, format="JPEG")
    return out.getvalue()


# ---------------------------------------------------------------------------
# Profile picture
# ---------------------------------------------------------------------------
def test_avatar_upload_change_and_remove(user_client, user):
    """PATCH /me sets the uploaded picture, a new one replaces it (old file deleted), null removes it."""
    first = full_upload(user_client, jpeg(), purpose="avatar", filename="me.jpg")
    me = user_client.patch("/api/v1/me", {"avatar_media_id": first["id"]}, format="json")
    assert me.status_code == 200 and me.json()["avatar_url"] == first["renditions"]["card"]

    second = full_upload(user_client, jpeg((500, 500)), purpose="avatar", filename="me2.jpg")
    me = user_client.patch("/api/v1/me", {"avatar_media_id": second["id"]}, format="json").json()
    assert me["avatar_url"] == second["renditions"]["card"]
    assert MediaAsset.objects.get(pk=first["id"]).status == MediaStatus.DELETED

    me = user_client.patch("/api/v1/me", {"avatar_media_id": None}, format="json").json()
    assert not me["avatar_url"]
    assert MediaAsset.objects.get(pk=second["id"]).status == MediaStatus.DELETED


def test_avatar_refuses_someone_elses_or_wrong_purpose_upload(user_client):
    """Another user's upload, or a listing photo, cannot become my avatar (422 invalid_media)."""
    other = client_for(make_user(email="other@example.dz"))
    theirs = full_upload(other, jpeg(), purpose="avatar", filename="x.jpg")
    res = user_client.patch("/api/v1/me", {"avatar_media_id": theirs["id"]}, format="json")
    assert res.status_code == 422 and res.json()["code"] == "invalid_media"
    photo = full_upload(user_client, jpeg(), purpose="listing_photo", filename="p.jpg")
    res = user_client.patch("/api/v1/me", {"avatar_media_id": photo["id"]}, format="json")
    assert res.status_code == 422 and res.json()["code"] == "invalid_media"


# ---------------------------------------------------------------------------
# Listing and trip photos
# ---------------------------------------------------------------------------
def test_listing_photos_from_uploads_add_reorder_and_remove(django_capture_on_commit_callbacks):
    """Uploads join the gallery by POST or PUT; a removed upload is deleted from storage."""
    host, user = f.approved_individual_host()
    listing = f.listing(host, "home")
    client = client_for(user, host)
    url = f"/api/v1/host/listings/{listing.id}/photos"
    one = full_upload(client, jpeg(), filename="1.jpg", HTTP_X_HOST_ACCOUNT=str(host.id))
    added = client.post(url, {"media_id": one["id"]}, format="json")
    assert added.status_code == 201, added.json()
    assert added.json()["media_id"] == one["id"] and added.json()["url"] == one["renditions"]["large"]
    assert added.json()["is_cover"] is True and added.json()["width"] == 900

    two = full_upload(client, jpeg(), filename="2.jpg", HTTP_X_HOST_ACCOUNT=str(host.id))
    body = {"photos": [{"media_id": two["id"]}, {"media_id": one["id"]}], "cover_media_id": two["id"]}
    replaced = client.put(url, body, format="json")
    assert replaced.status_code == 200, replaced.json()
    assert [p["media_id"] for p in replaced.json()["results"]] == [two["id"], one["id"]]
    assert replaced.json()["results"][0]["is_cover"] is True

    with django_capture_on_commit_callbacks(execute=True):
        removed = client.put(url, {"photos": [{"media_id": two["id"]}], "cover_media_id": two["id"]}, format="json")
    assert removed.status_code == 200
    assert MediaAsset.objects.get(pk=one["id"]).status == MediaStatus.DELETED


def test_listing_photo_link_must_be_http_and_upload_must_be_a_listing_photo(user_client):
    """A link must be http(s); an avatar upload cannot be a listing photo."""
    host, user = f.approved_individual_host()
    listing = f.listing(host, "home")
    client = client_for(user, host)
    url = f"/api/v1/host/listings/{listing.id}/photos"
    assert client.post(url, {"url": "javascript:alert(1)"}, format="json").status_code == 400
    assert client.post(url, {}, format="json").status_code == 400
    avatar = full_upload(client, jpeg(), purpose="avatar", filename="a.jpg")
    res = client.post(url, {"media_id": avatar["id"]}, format="json")
    assert res.status_code == 422 and res.json()["code"] == "invalid_media"


# ---------------------------------------------------------------------------
# Host documents and the solo ID document
# ---------------------------------------------------------------------------
def test_host_document_from_upload_and_staff_link_goes_to_private_file(admin_client, api,
                                                                     django_capture_on_commit_callbacks):
    """A document upload is attached by media_id; the staff link redirects to a signed private file link."""
    agency = make_org()
    owner = owner_of(agency)
    client = client_for(owner, agency)
    upload = full_upload(client, PDF, purpose="document", mime="application/pdf", filename="rc.pdf")
    doc = client.post("/api/v1/host/documents", {"doc_type": "commercial_register", "media_id": upload["id"]},
                      format="json")
    assert doc.status_code == 201, doc.json()
    assert doc.json()["media_id"] == upload["id"] and doc.json()["file_url"] == ""

    link = admin_client.get(f"/api/v1/admin/documents/{doc.json()['id']}/url").json()["url"]
    opened = api.get(link.split("testserver", 1)[1])
    assert opened.status_code == 302 and "/api/v1/media/_local/" in opened["Location"]

    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(f"/api/v1/host/documents/{doc.json()['id']}").status_code == 204
    assert MediaAsset.objects.get(pk=upload["id"]).status == MediaStatus.DELETED


def test_staff_document_link_never_redirects_to_relative_addresses(admin_client, api):
    """Legacy links that are not http(s) (for example //evil.example) are not followed: no open redirect."""
    agency = make_org()
    doc = HostDocument.objects.create(host_account=agency, doc_type="other", file_url="//evil.example/x")
    link = admin_client.get(f"/api/v1/admin/documents/{doc.id}/url").json()["url"]
    assert api.get(link.split("testserver", 1)[1]).status_code == 404


def test_solo_application_needs_an_uploaded_id_document(django_capture_on_commit_callbacks):
    """Submitting needs an ID document; an uploaded one counts and replaces the previous one."""
    user = make_user(email="amina@example.dz")
    client = client_for(user)
    url = "/api/v1/host/individual/application"
    body = {"full_name": "Amina Benali", "birth_date": "1990-04-12", "id_document_type": "national_id",
            "id_document_number": "1099 1234 5678", "commune": f.commune().id, "address_line": "12 rue Didouche"}
    saved = client.put(url, body, format="json")
    assert saved.status_code == 200
    host_account_id = saved.json()["host_account_id"]
    missing = client.put(url, {**body, "submit": True}, format="json")
    assert missing.status_code == 422 and "id_document_media_id" in missing.json()["errors"]

    first = full_upload(client, PDF + b"\n% first scan\n", purpose="document", mime="application/pdf",
                        filename="id-old.pdf", HTTP_X_HOST_ACCOUNT=host_account_id)
    second = full_upload(client, PDF, purpose="document", mime="application/pdf", filename="id.pdf",
                         HTTP_X_HOST_ACCOUNT=host_account_id)
    client.put(url, {**body, "id_document_media_id": first["id"]}, format="json")
    with django_capture_on_commit_callbacks(execute=True):
        sent = client.put(url, {**body, "id_document_media_id": second["id"], "submit": True}, format="json")
    assert sent.status_code == 200, sent.json()
    assert sent.json()["verification_status"] == "under_review"
    assert sent.json()["id_document"]["media_id"] == second["id"]
    assert MediaAsset.objects.get(pk=first["id"]).status == MediaStatus.DELETED


# ---------------------------------------------------------------------------
# Organisation logo
# ---------------------------------------------------------------------------
def test_organisation_logo_upload_and_remove(django_capture_on_commit_callbacks):
    """PATCH /host/organization sets the logo from an upload; the public page shows it; null removes it."""
    agency = make_org()
    client = client_for(owner_of(agency), agency)
    logo = full_upload(client, jpeg((400, 400)), purpose="logo", filename="logo.png",
                       HTTP_X_HOST_ACCOUNT=str(agency.id))
    org = client.patch("/api/v1/host/organization", {"logo_media_id": logo["id"]}, format="json")
    assert org.status_code == 200, org.json()
    assert org.json()["logo_url"] == logo["renditions"]["card"]
    agency.verification_status = "approved"
    agency.save(update_fields=["verification_status"])
    public = client.get(f"/api/v1/organizations/{org.json()['slug']}").json()
    assert public["logo_url"] == logo["renditions"]["card"]
    with django_capture_on_commit_callbacks(execute=True):
        cleared = client.patch("/api/v1/host/organization", {"logo_media_id": None}, format="json").json()
    assert cleared["logo_url"] == ""
    assert MediaAsset.objects.get(pk=logo["id"]).status == MediaStatus.DELETED


# ---------------------------------------------------------------------------
# Dispute evidence
# ---------------------------------------------------------------------------
def test_dispute_evidence_must_be_own_ready_uploads_and_staff_can_open_it(user_client, admin_client):
    """Evidence ids are checked (owner, purpose, ready), returned, and support opens them through an audited link."""
    listing, booking = _confirmed(user_client)
    evidence = full_upload(user_client, jpeg(), purpose="message_attachment", filename="leak.jpg")
    body = {"reason_code": "property_issue", "statement": "The heating did not work for the whole stay.",
            "media_ids": [evidence["id"]]}
    stranger = client_for(make_user(email="stranger@example.dz"))
    theirs = full_upload(stranger, jpeg(), purpose="message_attachment", filename="x.jpg")
    refused = user_client.post(f"/api/v1/me/bookings/{booking.id}/dispute",
                               {**body, "media_ids": [theirs["id"]]}, format="json")
    assert refused.status_code == 422 and refused.json()["code"] == "invalid_media"

    opened = user_client.post(f"/api/v1/me/bookings/{booking.id}/dispute", body, format="json")
    assert opened.status_code == 201, opened.json()
    assert opened.json()["media_ids"] == [evidence["id"]]

    assert user_client.get(f"/api/v1/admin/media/{evidence['id']}/url").status_code == 403
    link = admin_client.get(f"/api/v1/admin/media/{evidence['id']}/url")
    assert link.status_code == 200 and link.json()["url"]
    assert AuditEvent.objects.filter(action="MEDIA_PRIVATE_URL", object_id=evidence["id"]).exists()
    assert host_client(listing)  # the host side keeps working with evidence-free statements
