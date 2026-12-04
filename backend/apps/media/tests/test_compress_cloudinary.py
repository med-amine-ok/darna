"""Compression before storage, every picture format but SVG, and the Cloudinary backend (no network)."""

import io
import os
from datetime import timedelta
from unittest import mock
from urllib.parse import urlparse

import pytest
from django.utils import timezone
from PIL import Image

from apps.catalog.tests.factories import individual_host
from apps.media.compress import compress_pdf
from apps.media.models import MediaAsset, QuarantineFile
from apps.media.storage import CloudinaryStorage, LocalStorage, parse_cloudinary_url
from conftest import client_for

from .test_media import full_upload, request_slot, upload

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _local_media(settings, tmp_path):
    """Local backend in a temporary folder, stub scanner."""
    settings.MEDIA_STORAGE_BACKEND = "local"
    settings.MEDIA_LOCAL_ROOT = str(tmp_path)
    settings.MEDIA_SCANNER = "apps.media.scanning.StubScanner"


def picture(fmt: str, size=(1600, 1200), mode="RGB", noise=False) -> bytes:
    """Bytes of a picture in ``fmt``; ``noise`` makes it large and hard to compress."""
    if noise:
        image = Image.frombytes(mode, size, os.urandom(size[0] * size[1] * len(mode)))
    else:
        image = Image.new(mode, size, (30, 140, 200, 128)[: len(mode)])
    out = io.BytesIO()
    image.save(out, format=fmt)
    return out.getvalue()


def stored(media: dict) -> tuple[MediaAsset, bytes]:
    """The row and the stored bytes of an uploaded file (local backend)."""
    asset = MediaAsset.objects.get(pk=media["id"])
    return asset, LocalStorage().read(asset.bucket, asset.storage_key)


@pytest.mark.parametrize("fmt,mime", [
    ("PNG", "image/png"), ("GIF", "image/gif"), ("BMP", "image/bmp"),
    ("TIFF", "image/tiff"), ("WEBP", "image/webp"), ("AVIF", "image/avif"),
])
def test_every_picture_format_is_accepted_and_stored_as_webp(user_client, fmt, mime):
    """Any common picture format (SVG aside) is accepted and stored as WebP."""
    data = picture(fmt, size=(640, 480))
    media = full_upload(user_client, data, mime=mime, filename=f"p.{fmt.lower()}")
    assert media["status"] == "ready", media
    asset, content = stored(media)
    assert asset.mime_type == "image/webp" and asset.storage_key.endswith(".webp")
    assert Image.open(io.BytesIO(content)).format == "WEBP"


def test_heic_from_phones_is_accepted(user_client):
    """iPhone photos (HEIC) are decoded with pillow-heif and stored as WebP."""
    pillow_heif = pytest.importorskip("pillow_heif")
    pillow_heif.register_heif_opener()
    data = picture("HEIF", size=(640, 480))
    media = full_upload(user_client, data, mime="image/heic", filename="IMG_0001.HEIC")
    assert media["status"] == "ready", media
    assert stored(media)[0].mime_type == "image/webp"


def test_large_photo_is_resized_and_compressed_before_storage(user_client):
    """A 3 MB+ photo (above Django's 2.5 MB body limit) passes, shrinks to 2048 px and far fewer bytes."""
    data = picture("PNG", size=(3000, 1500), noise=True)
    assert len(data) > 3 * 1024 * 1024
    media = full_upload(user_client, data, mime="image/png", filename="big.png")
    asset, content = stored(media)
    assert (asset.width, asset.height) == (2048, 1024)
    assert asset.original_size_bytes == len(data)
    assert asset.size_bytes == len(content) < len(data) / 3


def test_avatar_is_smaller_than_listing_photo(user_client):
    """Profile pictures are capped at 800 px."""
    media = full_upload(user_client, picture("JPEG"), purpose="avatar", filename="me.jpg")
    asset, _ = stored(media)
    assert max(asset.width, asset.height) == 800


def test_logo_keeps_transparency(user_client):
    """A transparent PNG logo stays transparent once stored as WebP."""
    media = full_upload(user_client, picture("PNG", size=(500, 500), mode="RGBA"), purpose="logo",
                        mime="image/png", filename="logo.png")
    _, content = stored(media)
    assert Image.open(io.BytesIO(content)).mode == "RGBA"


def test_identity_document_picture_and_pdf_are_private_and_compressed():
    """A host's identity photo and PDF are private; the photo keeps enough pixels to stay readable."""
    host, owner = individual_host()
    client = client_for(owner, host)
    photo = full_upload(client, picture("JPEG", size=(4000, 3000)), purpose="document", filename="id.jpg")
    asset, _ = stored(photo)
    assert asset.bucket == "private" and max(asset.width, asset.height) == 2400

    pdf_bytes = picture("PDF", size=(1500, 1000), noise=True)
    pdf = full_upload(client, pdf_bytes, purpose="document", mime="application/pdf", filename="id.pdf")
    asset, content = stored(pdf)
    assert pdf["status"] == "ready" and asset.mime_type == "application/pdf"
    assert content.startswith(b"%PDF-") and len(content) <= len(pdf_bytes)


def test_compress_pdf_shrinks_uncompressed_content_and_keeps_damaged_files():
    """Uncompressed page content is deflated; a PDF pypdf cannot read is kept as it is."""
    from pypdf import PdfWriter
    from pypdf.generic import ContentStream, NameObject

    writer = PdfWriter()
    page = writer.add_blank_page(600, 800)
    stream = ContentStream(None, None)
    stream.set_data(b"0 0 m 10 10 l S\n" * 4000)
    page[NameObject("/Contents")] = writer._add_object(stream)
    out = io.BytesIO()
    writer.write(out)
    original = out.getvalue()
    smaller = compress_pdf(original)
    assert smaller.startswith(b"%PDF-") and len(smaller) < len(original) / 5

    damaged = b"%PDF-1.4\nnot really a pdf"
    assert compress_pdf(damaged) == damaged


# ---------------------------------------------------------------------------
# Cloudinary backend (the SDK is mocked: no network)
# ---------------------------------------------------------------------------

CLOUD_URL = "cloudinary://123456:secret-xyz@demo-cloud"


@pytest.fixture
def cloudinary_settings(settings):
    """Cloudinary backend with fake credentials."""
    settings.MEDIA_STORAGE_BACKEND = "cloudinary"
    settings.CLOUDINARY_URL = CLOUD_URL
    settings.MEDIA_CLOUDINARY_FOLDER = "bladus"
    settings.MEDIA_UPLOAD_BASE_URL = "https://api.example.dz"
    return settings


def test_parse_cloudinary_url():
    """The console's API environment variable gives cloud name, key and secret."""
    assert parse_cloudinary_url(CLOUD_URL) == {"cloud_name": "demo-cloud", "api_key": "123456", "api_secret": "secret-xyz"}
    with pytest.raises(ValueError):
        parse_cloudinary_url("https://demo-cloud")


def test_cloudinary_addresses_and_urls(cloudinary_settings):
    """Pictures are image assets, PDFs raw; public files get CDN URLs, private ones expiring links."""
    storage = CloudinaryStorage()
    assert storage.target("public", "listing_photo/abc.webp") == {
        "public_id": "bladus/public/listing_photo/abc", "resource_type": "image", "type": "upload", "format": "webp"}
    assert storage.target("private", "document/abc.pdf") == {
        "public_id": "bladus/private/document/abc.pdf", "resource_type": "raw", "type": "private", "format": ""}

    public = storage.signed_url("public", "listing_photo/abc.webp", expires_at=None)
    assert public.startswith("https://res.cloudinary.com/demo-cloud/image/upload/") and public.endswith("abc.webp")
    thumb = storage.rendition_url("public", "listing_photo/abc.webp", 320)
    assert "c_limit,h_320,w_320" in thumb and "f_auto" in thumb and "q_auto" in thumb
    assert storage.rendition_url("private", "document/abc.webp", 320) is None

    ends = timezone.now() + timedelta(minutes=5)
    private = storage.signed_url("private", "document/abc.pdf", expires_at=ends)
    assert private.startswith("https://api.cloudinary.com/v1_1/demo-cloud/raw/download?")
    assert f"expires_at={int(ends.timestamp())}" in private and "signature=" in private

    ticket = storage.presign_upload("x/photo.jpg", mime_type="image/jpeg", size_bytes=10, expires_at=ends)
    assert ticket["url"].startswith("https://api.example.dz/api/v1/media/_upload/")


def test_cloudinary_upload_flow_sends_only_the_compressed_file(cloudinary_settings, user_client):
    """The raw upload waits in the database; Cloudinary receives the small WebP, then quarantine is emptied."""
    data = picture("PNG", size=(2600, 1300), noise=True)
    sent = {}

    def fake_upload(file, **options):
        """Record what would be sent to Cloudinary."""
        sent["bytes"] = file.read()
        sent["options"] = options
        return {"bytes": len(sent["bytes"])}

    with mock.patch("cloudinary.uploader.upload", side_effect=fake_upload):
        slot = request_slot(user_client, data, mime="image/png", filename="big.png").json()
        assert "/api/v1/media/_upload/" in slot["upload"]["url"]
        assert upload(slot, data, "image/png") == 200
        assert QuarantineFile.objects.filter(size_bytes=len(data)).exists()
        done = user_client.post(f"/api/v1/media/{slot['media_id']}/complete").json()

    assert done["status"] == "ready" and done["mime_type"] == "image/webp"
    assert sent["options"]["public_id"] == f"bladus/public/listing_photo/{done['id']}"
    assert sent["options"]["type"] == "upload" and sent["options"]["resource_type"] == "image"
    assert Image.open(io.BytesIO(sent["bytes"])).format == "WEBP"
    assert len(sent["bytes"]) < len(data) / 3
    assert not QuarantineFile.objects.exists()
    assert set(done["renditions"]) == {"thumb", "card", "large"}
    assert all("res.cloudinary.com" in url and "c_limit" in url for url in done["renditions"].values())


def test_cloudinary_private_document_goes_to_private_type(cloudinary_settings):
    """Identity documents are uploaded with type=private (never on the public CDN)."""
    host, owner = individual_host()
    client = client_for(owner, host)
    pdf_bytes = picture("PDF", size=(800, 600))
    with mock.patch("cloudinary.uploader.upload", return_value={}) as cloud_upload:
        media = full_upload(client, pdf_bytes, purpose="document", mime="application/pdf", filename="id.pdf")
    assert media["status"] == "ready" and media["renditions"] == {}
    options = cloud_upload.call_args.kwargs
    assert options["type"] == "private" and options["resource_type"] == "raw"
    url = client.get(f"/api/v1/media/{media['id']}/url").json()["url"]
    assert urlparse(url).netloc == "api.cloudinary.com"


def test_upload_route_closed_for_stores_with_their_own_urls(settings, user_client):
    """With S3 the browser uploads to the store, so our upload route answers 404."""
    data = picture("JPEG", size=(100, 100))
    slot = request_slot(user_client, data).json()
    settings.MEDIA_STORAGE_BACKEND = "s3"
    assert upload(slot, data) == 404


def test_check_storage_command_on_local_backend():
    """``check_storage`` round-trips a test picture in every area."""
    from django.core.management import call_command

    out = io.StringIO()
    call_command("check_storage", stdout=out)
    assert "Storage is ready." in out.getvalue()


def test_clean_quarantine_removes_abandoned_uploads(cloudinary_settings, user_client):
    """A raw upload never completed is removed after a day and its row marked rejected."""
    from django.core.management import call_command

    data = picture("JPEG", size=(100, 100))
    slot = request_slot(user_client, data).json()
    assert upload(slot, data) == 200
    QuarantineFile.objects.update(created_at=timezone.now() - timedelta(hours=25))
    call_command("clean_quarantine", stdout=io.StringIO())
    assert not QuarantineFile.objects.exists()
    asset = MediaAsset.objects.get(pk=slot["media_id"])
    assert asset.status == "rejected" and asset.rejection_code == "upload_abandoned"
