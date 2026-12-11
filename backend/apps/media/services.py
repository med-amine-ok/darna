"""
Upload services: slot, completion and checks, signed URLs (BR-MED-01, BR-MED-02).

Flow (06-api-design section 3.10):

1. :func:`create_upload` checks purpose, type and size, creates a
   ``quarantined`` row and returns a presigned upload URL valid 10 minutes.
2. The client sends the file straight to storage (quarantine area).
3. :func:`complete_upload` checks the stored file: size, SHA-256, real type
   (magic bytes), virus scan, then compresses it (:mod:`apps.media.compress`):
   pictures become WebP without metadata (GPS removed), measured, with a
   perceptual hash; PDFs are recompressed. Only the compressed file is
   stored in the public or private area and the row becomes ``ready``, or
   ``rejected`` with a ``rejection_code``.
4. :func:`private_url` hands out a 5-minute signed URL to the owner and
   announces it through :data:`apps.media.hooks.private_url_issued` so it is
   audited (BR-MED-02).

The checks run inline today (fast with the stub scanner); the plan moves
them to the ``media`` Celery queue later without changing this API.
"""

import hashlib
import re
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.core.errors import ConflictError, DomainError, ForbiddenError, NotFoundError

from . import hooks
from .compress import ImageProfile, InvalidImage, InvalidPdf, compress_image, compress_pdf, encode_webp
from .models import MediaAsset, MediaBucket, MediaPurpose, MediaStatus
from .scanning import CLEAN, get_scanner, sniff_mime
from .storage import QUARANTINE, get_storage

MB = 1024 * 1024
# Every common picture format, SVG included: an SVG is cleaned and rendered to
# pixels (apps.media.svg), never stored or served as SVG. All of them are
# stored as WebP after compression (apps.media.compress).
IMAGE_TYPES = {
    "image/jpeg", "image/png", "image/webp", "image/heic", "image/avif",
    "image/gif", "image/bmp", "image/tiff", "image/svg+xml",
}
# BR-MED-01: photos up to 15 MB as sent (much smaller once stored).
PHOTO_TYPES = IMAGE_TYPES
PHOTO_MAX_BYTES = 15 * MB
# BR-MED-02: documents (identity papers, host documents) as PDF only, up to 10 MB, private.
DOCUMENT_TYPES = {"application/pdf"}
DOCUMENT_MAX_BYTES = 10 * MB
# Evidence and message attachments: pictures or PDF, up to 10 MB, private.
ATTACHMENT_TYPES = IMAGE_TYPES | {"application/pdf"}

# purpose -> (allowed MIME types, max size, bucket)
PURPOSE_RULES: dict[str, tuple[set[str], int, str]] = {
    MediaPurpose.LISTING_PHOTO: (PHOTO_TYPES, PHOTO_MAX_BYTES, MediaBucket.PUBLIC),
    MediaPurpose.AVATAR: (PHOTO_TYPES, PHOTO_MAX_BYTES, MediaBucket.PUBLIC),
    MediaPurpose.LOGO: (PHOTO_TYPES, PHOTO_MAX_BYTES, MediaBucket.PUBLIC),
    MediaPurpose.DOCUMENT: (DOCUMENT_TYPES, DOCUMENT_MAX_BYTES, MediaBucket.PRIVATE),
    MediaPurpose.MESSAGE_ATTACHMENT: (ATTACHMENT_TYPES, DOCUMENT_MAX_BYTES, MediaBucket.PRIVATE),
}
# Longest side (px) and WebP quality of each kind of picture. Quality 90 looks
# the same as the original; graphics are stored losslessly (apps.media.compress).
IMAGE_PROFILES = {
    MediaPurpose.LISTING_PHOTO: ImageProfile(max_side=2560, quality=90),
    MediaPurpose.AVATAR: ImageProfile(max_side=1024, quality=90),
    MediaPurpose.LOGO: ImageProfile(max_side=1024, quality=92),
    MediaPurpose.DOCUMENT: ImageProfile(max_side=3000, quality=90),
    MediaPurpose.MESSAGE_ATTACHMENT: ImageProfile(max_side=2048, quality=90),
}
# Spellings some clients send for the same type.
MIME_ALIASES = {
    "image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg", "image/x-png": "image/png",
    "image/heif": "image/heic", "image/heic-sequence": "image/heic", "image/heif-sequence": "image/heic",
    "image/x-ms-bmp": "image/bmp", "image/x-bmp": "image/bmp", "image/tif": "image/tiff",
    "image/svg": "image/svg+xml", "text/svg+xml": "image/svg+xml",
}
# HEIC and AVIF share a container and some phones label one as the other: accept either.
SAME_CONTAINER = {"image/heic", "image/avif"}
EXTENSIONS = {"image/webp": "webp", "application/pdf": "pdf"}  # stored formats after compression

# 06-api-design 3.10: the presigned upload URL is valid 10 minutes.
UPLOAD_SLOT_MINUTES = 10
# BR-MED-02: signed URL of a private file valid 5 minutes.
PRIVATE_URL_MINUTES = 5
# Longest side of each rendition of a public photo, in pixels.
RENDITIONS = {"thumb": 320, "card": 800, "large": 1600}


def _safe_filename(filename: str) -> str:
    """File name reduced to safe characters for a storage key."""
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", filename).strip("-.")
    return (name or "file")[:80]


def normalize_mime(mime_type: str) -> str:
    """Lower-case MIME type with aliases folded (``image/jpg`` is ``image/jpeg``)."""
    mime = (mime_type or "").split(";")[0].strip().lower()
    return MIME_ALIASES.get(mime, mime)


def check_upload(purpose: str, mime_type: str, size_bytes: int) -> str:
    """
    Check type and size for a purpose and return the bucket (BR-MED-01, BR-MED-02).

    Raises 422 ``file_type_not_allowed`` or ``file_too_large``.
    """
    allowed, max_bytes, bucket = PURPOSE_RULES[purpose]
    if normalize_mime(mime_type) not in allowed:
        raise DomainError(
            "This file type is not allowed here.", code="file_type_not_allowed", status_code=422,
            errors={"mime_type": [f"Allowed: {', '.join(sorted(allowed))}."]},
        )
    if size_bytes > max_bytes:
        raise DomainError(
            "This file is too large.", code="file_too_large", status_code=422,
            errors={"size_bytes": [f"At most {max_bytes // MB} MB."]},
        )
    return bucket


@transaction.atomic
def create_upload(user, *, purpose: str, filename: str, mime_type: str, size_bytes: int, sha256: str,
                  host_account_id=None) -> tuple[MediaAsset, dict]:
    """
    Open an upload slot: a ``quarantined`` row and a presigned URL valid 10 minutes.

    Documents need a host workspace (``host_account_id``), else 403
    ``host_workspace_required``. Returns ``(asset, upload)`` where ``upload``
    is the ``UploadTicket.upload`` object of the API.
    """
    if purpose == MediaPurpose.DOCUMENT and host_account_id is None:
        raise ForbiddenError("Documents are uploaded from a host workspace.", code="host_workspace_required")
    bucket = check_upload(purpose, mime_type, size_bytes)
    asset = MediaAsset(
        owner_user=user, host_account_id=host_account_id, purpose=purpose, bucket=bucket,
        original_filename=filename[:200], mime_type=normalize_mime(mime_type), size_bytes=size_bytes,
        sha256=sha256.lower(), upload_expires_at=timezone.now() + timedelta(minutes=UPLOAD_SLOT_MINUTES),
    )
    asset.storage_key = f"{asset.id}/{_safe_filename(filename)}"
    asset.save()
    upload = get_storage().presign_upload(
        asset.storage_key, mime_type=asset.mime_type, size_bytes=size_bytes, expires_at=asset.upload_expires_at
    )
    return asset, upload


def get_owned(user, media_id, *, allow_admin: bool = False) -> MediaAsset:
    """
    A media row of ``user`` (or any row for an admin when ``allow_admin``), else 404.

    Someone else's file answers 404, not 403, so ids cannot be probed (BR-ORG-01 practice).
    """
    asset = MediaAsset.objects.alive().filter(pk=media_id).first()
    if asset is None or (asset.owner_user_id != user.id and not (allow_admin and getattr(user, "is_admin", False))):
        raise NotFoundError("Unknown file.", code="media_not_found")
    return asset


def _reject(asset: MediaAsset, code: str, storage) -> None:
    """Mark the upload rejected and remove the quarantined file."""
    asset.status = MediaStatus.REJECTED
    asset.rejection_code = code
    storage.delete(QUARANTINE, asset.storage_key)


def _average_hash(image) -> int:
    """64-bit average hash of a picture, stored as a signed integer (duplicate photos, BR-MED-01)."""
    small = image.convert("L").resize((8, 8))
    pixels = list(small.getdata())
    mean = sum(pixels) / len(pixels)
    value = 0
    for p in pixels:
        value = (value << 1) | (1 if p >= mean else 0)
    return value - (1 << 64) if value >= (1 << 63) else value


def _compress(asset: MediaAsset, data: bytes):
    """
    Shrink a checked file before it is stored (apps.media.compress).

    Pictures become WebP (measured, perceptual hash, metadata and GPS gone,
    BR-MED-01); PDFs lose scripts and other active content, then are
    recompressed. Returns ``(bytes, picture or None)``, or ``None`` when a
    picture or a PDF cannot be decoded (``invalid_image``, ``invalid_document``).
    """
    if asset.mime_type == "application/pdf":
        try:
            return compress_pdf(data), None
        except InvalidPdf:
            return None
    try:
        result = compress_image(data, IMAGE_PROFILES[asset.purpose], source_mime=asset.mime_type)
    except InvalidImage:
        return None
    asset.mime_type = "image/webp"
    asset.width, asset.height = result.width, result.height
    asset.phash = _average_hash(result.image)
    return result.data, result.image


def _write_renditions(asset: MediaAsset, image, storage, final_key: str) -> dict:
    """
    Resized copies of a public photo for stores that cannot resize on the fly (local, S3).

    Cloudinary resizes when the photo is first viewed, so nothing extra is stored there.
    """
    if image is None or storage.rendition_url(asset.bucket, final_key, 1) is not None:
        return {}
    renditions = {}
    base = final_key.rsplit(".", 1)[0]
    for name, side in RENDITIONS.items():
        copy = image.copy()
        copy.thumbnail((side, side))
        key = f"{base}-{name}.webp"
        storage.write(asset.bucket, key, encode_webp(copy, 80), mime_type="image/webp")
        renditions[name] = key
    return renditions


@transaction.atomic
def complete_upload(user, media_id) -> MediaAsset:
    """
    Check an uploaded file and move it out of quarantine (BR-MED-01, BR-MED-02).

    409 ``upload_already_completed`` when called twice, 409 ``upload_missing``
    when nothing was uploaded. Otherwise the row ends ``ready`` or
    ``rejected`` (``size_mismatch``, ``hash_mismatch``, ``file_type_mismatch``,
    ``virus_found``, ``invalid_image``, ``invalid_document``).
    """
    asset = get_owned(user, media_id)
    asset = MediaAsset.objects.select_for_update().get(pk=asset.pk)
    if asset.status != MediaStatus.QUARANTINED or asset.completed_at is not None:
        raise ConflictError("This upload was already completed.", code="upload_already_completed")
    storage = get_storage()
    size = storage.exists(QUARANTINE, asset.storage_key)
    if size is None:
        raise ConflictError("The file was not uploaded yet.", code="upload_missing")
    asset.completed_at = timezone.now()
    if size != asset.size_bytes:
        # Checked before reading so an oversized object is never loaded in memory.
        _reject(asset, "size_mismatch", storage)
        asset.save()
        return asset
    data = storage.read(QUARANTINE, asset.storage_key)
    if hashlib.sha256(data).hexdigest() != asset.sha256:
        _reject(asset, "hash_mismatch", storage)
    elif not _same_type(sniff_mime(data[:4096]), asset.mime_type):
        _reject(asset, "file_type_mismatch", storage)
    else:
        asset.scan_result = get_scanner().scan(data)
        if asset.scan_result != CLEAN:
            _reject(asset, "virus_found" if asset.scan_result == "infected" else "scan_failed", storage)
        else:
            _accept(asset, data, storage)
    asset.save()
    return asset


def _same_type(sniffed: str | None, announced: str) -> bool:
    """The real type matches the announced one (HEIC and AVIF count as one container)."""
    if sniffed in SAME_CONTAINER and announced in SAME_CONTAINER:
        return True
    return sniffed is not None and sniffed == announced


def _accept(asset: MediaAsset, data: bytes, storage) -> None:
    """Compress a clean file, store it in its final area, then drop the quarantined copy."""
    compressed = _compress(asset, data)
    if compressed is None:
        _reject(asset, "invalid_document" if asset.mime_type == "application/pdf" else "invalid_image", storage)
        return
    clean, image = compressed
    final_key = f"{asset.purpose}/{asset.id}.{EXTENSIONS[asset.mime_type]}"
    storage.write(asset.bucket, final_key, clean, mime_type=asset.mime_type)
    if asset.bucket == MediaBucket.PUBLIC:
        asset.renditions = _write_renditions(asset, image, storage, final_key)
    storage.delete(QUARANTINE, asset.storage_key)
    asset.original_size_bytes = asset.size_bytes
    asset.size_bytes = len(clean)
    asset.storage_key = final_key
    asset.status = MediaStatus.READY


def rendition_urls(asset: MediaAsset) -> dict[str, str]:
    """Public URLs of the renditions of a ready public photo (empty for private files)."""
    if asset.bucket != MediaBucket.PUBLIC or asset.status != MediaStatus.READY:
        return {}
    storage = get_storage()
    on_the_fly = {name: storage.rendition_url(asset.bucket, asset.storage_key, side) for name, side in RENDITIONS.items()}
    if all(on_the_fly.values()):
        return on_the_fly
    keys = asset.renditions or {name: asset.storage_key for name in RENDITIONS}
    return {name: storage.signed_url(asset.bucket, key, expires_at=None) for name, key in keys.items()}


@transaction.atomic
def private_url(user, media_id, *, request=None) -> tuple[str, object]:
    """
    Signed URL valid 5 minutes for the owner of a ready file (BR-MED-02).

    Staff use the admin endpoint instead. The issue is announced through
    :data:`hooks.private_url_issued` inside this transaction so it is
    audited. A file that is not ready answers 404 ``media_not_ready``.
    """
    asset = get_owned(user, media_id)
    if asset.status != MediaStatus.READY:
        raise NotFoundError("This file is not available.", code="media_not_ready")
    expires_at = timezone.now() + timedelta(minutes=PRIVATE_URL_MINUTES)
    url = get_storage().signed_url(asset.bucket, asset.storage_key, expires_at=expires_at)
    hooks.private_url_issued.send(sender=MediaAsset, media=asset, user=user, request=request)
    return url, expires_at


# ---------------------------------------------------------------------------
# Using an uploaded file elsewhere (avatar, listing photos, host documents, disputes)
# ---------------------------------------------------------------------------
def claim_media(user, media_id, *, purposes, host_account_id=None, field: str = "media_id") -> MediaAsset:
    """
    A ready file another app may attach, else 422 ``invalid_media`` on ``field``.

    The file must be ``ready`` (checked and compressed), uploaded for one of
    ``purposes``, and belong to ``user`` or, for workspace files, to
    ``host_account_id`` (a colleague of the same host account uploaded it).
    """
    asset = MediaAsset.objects.alive().filter(pk=media_id).first()
    owned = asset is not None and (
        asset.owner_user_id == getattr(user, "id", None)
        or (host_account_id is not None and asset.host_account_id == host_account_id)
    )
    if not owned or asset.purpose not in set(purposes) or asset.status != MediaStatus.READY:
        raise DomainError(
            "This file cannot be used here.", code="invalid_media", status_code=422,
            errors={field: ["Unknown file, not ready yet, or uploaded for another purpose."]},
        )
    return asset


def public_url(asset: MediaAsset, size: str = "large") -> str:
    """Stable public address of a ready public picture (``thumb``, ``card`` or ``large``)."""
    return rendition_urls(asset).get(size, "")


def staff_private_url(media_id, *, user, request=None) -> tuple[str, object]:
    """
    Signed URL valid 5 minutes of any ready private file, for staff (KYC review,
    dispute evidence). Announced through :data:`hooks.private_url_issued`, so audited.
    """
    asset = MediaAsset.objects.alive().filter(pk=media_id, status=MediaStatus.READY).first()
    if asset is None:
        raise NotFoundError("This file is not available.", code="media_not_ready")
    expires_at = timezone.now() + timedelta(minutes=PRIVATE_URL_MINUTES)
    url = get_storage().signed_url(asset.bucket, asset.storage_key, expires_at=expires_at)
    hooks.private_url_issued.send(sender=MediaAsset, media=asset, user=user, request=request)
    return url, expires_at


def discard_media(media_id) -> None:
    """
    Delete a file nobody uses any more (replaced avatar, removed listing photo,
    replaced document) from storage, renditions included, and mark its row deleted.
    Unknown or already deleted ids are ignored, so callers never fail on it.
    """
    if not media_id:
        return
    asset = MediaAsset.objects.alive().filter(pk=media_id).first()
    if asset is None:
        return
    storage = get_storage()
    if asset.status == MediaStatus.READY:
        for key in {asset.storage_key, *(asset.renditions or {}).values()}:
            try:
                storage.delete(asset.bucket, key)
            except Exception:  # storage hiccup: the row is still marked, a later clean-up can retry
                pass
    asset.status = MediaStatus.DELETED
    asset.deleted_at = timezone.now()
    asset.save(update_fields=["status", "deleted_at"])


def signed_file_url(media_id, *, minutes: int = PRIVATE_URL_MINUTES) -> str:
    """
    Short signed link of a ready file for a caller that already checked and audited
    the access itself (staff KYC view). Empty when the file is missing or not ready.
    """
    asset = MediaAsset.objects.alive().filter(pk=media_id, status=MediaStatus.READY).first()
    if asset is None:
        return ""
    return get_storage().signed_url(asset.bucket, asset.storage_key, expires_at=timezone.now() + timedelta(minutes=minutes))
