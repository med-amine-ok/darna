"""
Pluggable file storage for uploads (BR-MED-01, BR-MED-02, 07-architecture upload flow).

Three backends share one small interface:

- :class:`LocalStorage` (default, development and tests): files live under
  ``MEDIA_LOCAL_ROOT``; "presigned" URLs point at the dev-only route
  ``/api/v1/media/_local/<token>`` whose token is signed with ``SECRET_KEY``
  and carries its own expiry, so it behaves like a presigned S3 URL.
- :class:`CloudinaryStorage` (production): photos and documents on
  Cloudinary. To compress before storing, the browser does not upload
  straight to Cloudinary: the upload URL points at our own API
  (``/api/v1/media/_upload/<token>``), the raw file waits in the
  ``QuarantineFile`` table, and only the checked, compressed file is sent
  to Cloudinary. Public files use ``type=upload`` (CDN URLs, resized on the
  fly, nothing extra stored); private files use ``type=private`` and are
  only readable through signed download links that expire.
- :class:`S3Storage`: any S3 compatible store (AWS, Scaleway, MinIO, R2).
  Presigned PUT for uploads, presigned GET for private reads. Three buckets:
  quarantine (uploads land here), public (photos, served by the CDN) and
  private (documents). Creating the client makes no network call; only
  ``exists``, ``read``, ``write``, ``move`` and ``delete`` talk to the store.

Choose with ``MEDIA_STORAGE_BACKEND`` (``local``, ``cloudinary`` or ``s3``). The keys are
read from Django settings first, then from the environment, because the
settings module belongs to another builder for now.
# TODO(config): move the MEDIA_* keys to backend/settings.py.
"""

import io
import os
import shutil
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import quote

from django.conf import settings
from django.core import signing
from django.utils import timezone

from .models import MediaBucket

# Name of the area where unchecked uploads wait (a prefix locally, a bucket on S3).
QUARANTINE = "quarantine"
# Salt of the signed tokens of the local backend, so they cannot be reused elsewhere.
LOCAL_TOKEN_SALT = "media.local"


def setting(name: str, default: str = "") -> str:
    """Read ``name`` from Django settings, then from the environment, else ``default``."""
    value = getattr(settings, name, None)
    if value in (None, ""):
        value = os.environ.get(name, default)
    return value


class StorageBackend:
    """Interface every storage backend implements. ``area`` is ``quarantine``, ``public`` or ``private``."""

    # True when the upload URL points at our own API (views.LocalFileView) instead of the store.
    relay_uploads = False

    def rendition_url(self, area: str, key: str, side: int) -> str | None:
        """
        URL of a copy resized by the store when first viewed (longest side ``side`` px), or
        ``None`` when the store cannot resize: the copies are then written at upload time.
        """
        return None

    def presign_upload(self, key: str, *, mime_type: str, size_bytes: int, expires_at: datetime) -> dict:
        """Return ``{"method", "url", "headers", "expires_at"}`` for the client's direct upload into quarantine."""
        raise NotImplementedError

    def signed_url(self, area: str, key: str, *, expires_at: datetime | None) -> str:
        """URL that reads one object; ``expires_at=None`` means a stable public URL."""
        raise NotImplementedError

    def exists(self, area: str, key: str) -> int | None:
        """Size in bytes of the object, or ``None`` when it is missing."""
        raise NotImplementedError

    def read(self, area: str, key: str) -> bytes:
        """Whole content of the object (uploads are at most 15 MB, BR-MED-01)."""
        raise NotImplementedError

    def write(self, area: str, key: str, data: bytes, *, mime_type: str) -> None:
        """Store ``data`` at ``key`` (used for re-encoded photos and renditions)."""
        raise NotImplementedError

    def move(self, from_area: str, from_key: str, to_area: str, to_key: str) -> None:
        """Move an object out of quarantine into its final area."""
        raise NotImplementedError

    def delete(self, area: str, key: str) -> None:
        """Remove an object; missing objects are ignored."""
        raise NotImplementedError


def relay_token_url(base_url: str, route: str, payload: dict) -> str:
    """Absolute URL of one of our media routes carrying ``payload`` signed with ``SECRET_KEY``."""
    token = signing.dumps(payload, salt=LOCAL_TOKEN_SALT, compress=True)
    return f"{base_url.rstrip('/')}/api/v1/media/{route}/{quote(token)}"


class LocalStorage(StorageBackend):
    """Files on the local disk, for development and tests (no network)."""

    relay_uploads = True

    def __init__(self, root: str | None = None, base_url: str | None = None):
        """``root`` defaults to ``MEDIA_LOCAL_ROOT`` or ``<BASE_DIR>/var/media``."""
        default_root = str(Path(settings.BASE_DIR) / "var" / "media")
        self.root = Path(root or setting("MEDIA_LOCAL_ROOT", default_root))
        self.base_url = (base_url or setting("MEDIA_LOCAL_BASE_URL", "http://localhost:8000")).rstrip("/")

    def path(self, area: str, key: str) -> Path:
        """Disk path of an object; refuses keys that would escape the root folder."""
        target = (self.root / area / key).resolve()
        if not str(target).startswith(str(self.root.resolve())):
            raise ValueError("Invalid storage key.")
        return target

    def _token_url(self, payload: dict) -> str:
        """Absolute URL of the dev route carrying a signed ``payload``."""
        return relay_token_url(self.base_url, "_local", payload)

    def presign_upload(self, key, *, mime_type, size_bytes, expires_at):
        """Signed PUT URL valid until ``expires_at`` that accepts at most ``size_bytes`` bytes."""
        url = self._token_url({"op": "put", "a": QUARANTINE, "k": key, "n": size_bytes, "e": int(expires_at.timestamp())})
        return {"method": "PUT", "url": url, "headers": {"Content-Type": mime_type}, "expires_at": expires_at}

    def signed_url(self, area, key, *, expires_at):
        """Signed GET URL; ``expires_at=None`` gives a URL that never expires (public photos)."""
        return self._token_url({"op": "get", "a": area, "k": key, "e": int(expires_at.timestamp()) if expires_at else 0})

    def exists(self, area, key):
        """Size of the file, or ``None``."""
        path = self.path(area, key)
        return path.stat().st_size if path.is_file() else None

    def read(self, area, key):
        """File content."""
        return self.path(area, key).read_bytes()

    def write(self, area, key, data, *, mime_type):
        """Write the file, creating folders as needed."""
        path = self.path(area, key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def move(self, from_area, from_key, to_area, to_key):
        """Rename the file into the final area."""
        target = self.path(to_area, to_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(self.path(from_area, from_key)), str(target))

    def delete(self, area, key):
        """Delete the file if present."""
        path = self.path(area, key)
        if path.is_file():
            path.unlink()

    @staticmethod
    def read_token(token: str, op: str) -> dict | None:
        """Decode a token of the dev route; ``None`` when forged, for another operation or expired."""
        try:
            payload = signing.loads(token, salt=LOCAL_TOKEN_SALT)
        except signing.BadSignature:
            return None
        if payload.get("op") != op:
            return None
        if payload.get("e") and payload["e"] < int(timezone.now().timestamp()):
            return None
        return payload


class S3Storage(StorageBackend):
    """S3 compatible object storage with presigned URLs (boto3)."""

    def __init__(self, client=None):
        """Build the boto3 client from ``MEDIA_S3_*`` keys (no network call happens here)."""
        if client is None:
            import boto3
            from botocore.config import Config

            client = boto3.client(
                "s3",
                endpoint_url=setting("MEDIA_S3_ENDPOINT_URL") or None,
                region_name=setting("MEDIA_S3_REGION", "fr-par"),
                aws_access_key_id=setting("MEDIA_S3_ACCESS_KEY_ID") or None,
                aws_secret_access_key=setting("MEDIA_S3_SECRET_ACCESS_KEY") or None,
                # Explicit limits (botocore waits 60 s per try and retries by default).
                config=Config(signature_version="s3v4", connect_timeout=5, read_timeout=30,
                              retries={"max_attempts": 3, "mode": "standard"}),
            )
        self.client = client
        self.buckets = {
            QUARANTINE: setting("MEDIA_S3_BUCKET_QUARANTINE", "bladus-quarantine"),
            MediaBucket.PUBLIC: setting("MEDIA_S3_BUCKET_PUBLIC", "bladus-public"),
            MediaBucket.PRIVATE: setting("MEDIA_S3_BUCKET_PRIVATE", "bladus-private"),
        }
        self.public_base_url = setting("MEDIA_PUBLIC_BASE_URL").rstrip("/")

    def _seconds(self, expires_at: datetime) -> int:
        """Seconds from now to ``expires_at`` (at least 1)."""
        return max(1, int((expires_at - timezone.now()).total_seconds()))

    def presign_upload(self, key, *, mime_type, size_bytes, expires_at):
        """Presigned PUT into the quarantine bucket; the signed headers pin the type and length."""
        params = {"Bucket": self.buckets[QUARANTINE], "Key": key, "ContentType": mime_type, "ContentLength": size_bytes}
        url = self.client.generate_presigned_url("put_object", Params=params, ExpiresIn=self._seconds(expires_at))
        return {"method": "PUT", "url": url, "headers": {"Content-Type": mime_type}, "expires_at": expires_at}

    def signed_url(self, area, key, *, expires_at):
        """Presigned GET, or the CDN URL of a public object when ``expires_at`` is ``None``."""
        if expires_at is None and self.public_base_url:
            return f"{self.public_base_url}/{quote(key)}"
        seconds = self._seconds(expires_at) if expires_at else 7 * 24 * 3600
        return self.client.generate_presigned_url(
            "get_object", Params={"Bucket": self.buckets[area], "Key": key}, ExpiresIn=seconds
        )

    def exists(self, area, key):
        """``HeadObject``: size or ``None`` when missing."""
        from botocore.exceptions import ClientError

        try:
            return int(self.client.head_object(Bucket=self.buckets[area], Key=key)["ContentLength"])
        except ClientError:
            return None

    def read(self, area, key):
        """``GetObject`` body."""
        return self.client.get_object(Bucket=self.buckets[area], Key=key)["Body"].read()

    def write(self, area, key, data, *, mime_type):
        """``PutObject``."""
        self.client.put_object(Bucket=self.buckets[area], Key=key, Body=data, ContentType=mime_type)

    def move(self, from_area, from_key, to_area, to_key):
        """Server-side copy then delete of the quarantined object."""
        self.client.copy_object(
            Bucket=self.buckets[to_area], Key=to_key,
            CopySource={"Bucket": self.buckets[from_area], "Key": from_key},
        )
        self.delete(from_area, from_key)

    def delete(self, area, key):
        """``DeleteObject`` (idempotent on S3)."""
        self.client.delete_object(Bucket=self.buckets[area], Key=key)


class DatabaseQuarantine:
    """Uploads waiting for their checks, kept in the ``QuarantineFile`` table (shared by every server)."""

    def exists(self, key: str) -> int | None:
        """Size of the waiting file, or ``None``."""
        from .models import QuarantineFile

        return QuarantineFile.objects.filter(key=key).values_list("size_bytes", flat=True).first()

    def read(self, key: str) -> bytes:
        """Content of the waiting file."""
        from .models import QuarantineFile

        return bytes(QuarantineFile.objects.get(key=key).data)

    def write(self, key: str, data: bytes) -> None:
        """Store (or replace) the waiting file."""
        from .models import QuarantineFile

        QuarantineFile.objects.update_or_create(key=key, defaults={"data": data, "size_bytes": len(data)})

    def delete(self, key: str) -> None:
        """Forget the waiting file; missing keys are ignored."""
        from .models import QuarantineFile

        QuarantineFile.objects.filter(key=key).delete()


# Extensions Cloudinary stores as images (resizable on the fly); anything else (PDF) is a raw file.
# A stuck Cloudinary call must not hold a gunicorn thread for minutes (uploads are at most a few MB).
CLOUDINARY_TIMEOUT_SECONDS = 60

CLOUDINARY_IMAGE_FORMATS = {"webp", "jpg", "jpeg", "png", "gif", "avif", "heic", "bmp", "tiff"}


def parse_cloudinary_url(url: str) -> dict:
    """``cloudinary://<api_key>:<api_secret>@<cloud_name>`` to the keys of ``cloudinary.config``."""
    from urllib.parse import unquote, urlparse

    parts = urlparse(url)
    if parts.scheme != "cloudinary" or not (parts.username and parts.password and parts.hostname):
        raise ValueError("CLOUDINARY_URL must look like cloudinary://<api_key>:<api_secret>@<cloud_name>.")
    return {"cloud_name": parts.hostname, "api_key": unquote(parts.username), "api_secret": unquote(parts.password)}


class CloudinaryStorage(StorageBackend):
    """Cloudinary for public and private files; quarantine in the database (see the module docstring)."""

    relay_uploads = True

    def __init__(self, quarantine: DatabaseQuarantine | None = None):
        """Configure the SDK from ``CLOUDINARY_URL`` (no network call happens here)."""
        import cloudinary

        url = setting("CLOUDINARY_URL")
        if url:
            cloudinary.config(secure=True, **parse_cloudinary_url(url))
        self.quarantine = quarantine or DatabaseQuarantine()
        self.folder = setting("MEDIA_CLOUDINARY_FOLDER", "bladus").strip("/")
        self.upload_base_url = setting("MEDIA_UPLOAD_BASE_URL") or setting("MEDIA_LOCAL_BASE_URL", "http://localhost:8000")

    def target(self, area: str, key: str) -> dict:
        """Cloudinary address of a stored file: ``public_id``, ``resource_type``, ``type`` and ``format``."""
        stem, _, ext = key.rpartition(".")
        ext = ext.lower()
        delivery = "upload" if area == MediaBucket.PUBLIC else "private"
        if stem and ext in CLOUDINARY_IMAGE_FORMATS:
            return {"public_id": f"{self.folder}/{area}/{stem}", "resource_type": "image", "type": delivery, "format": ext}
        return {"public_id": f"{self.folder}/{area}/{key}", "resource_type": "raw", "type": delivery, "format": ""}

    def presign_upload(self, key, *, mime_type, size_bytes, expires_at):
        """Signed PUT URL to our own API (``views.LocalFileView``), valid until ``expires_at``."""
        payload = {"op": "put", "a": QUARANTINE, "k": key, "n": size_bytes, "e": int(expires_at.timestamp())}
        url = relay_token_url(self.upload_base_url, "_upload", payload)
        return {"method": "PUT", "url": url, "headers": {"Content-Type": mime_type}, "expires_at": expires_at}

    def signed_url(self, area, key, *, expires_at):
        """CDN URL of a public file, or a signed download link of a private one that ends at ``expires_at``."""
        import cloudinary.utils

        t = self.target(area, key)
        if area == MediaBucket.PUBLIC and expires_at is None:
            url, _ = cloudinary.utils.cloudinary_url(
                t["public_id"], resource_type=t["resource_type"], type="upload", format=t["format"] or None, secure=True,
            )
            return url
        ends = expires_at or (timezone.now() + timedelta(days=7))
        return cloudinary.utils.private_download_url(
            t["public_id"], t["format"], resource_type=t["resource_type"], type=t["type"],
            expires_at=int(ends.timestamp()),
        )

    def rendition_url(self, area, key, side):
        """Public photo resized by Cloudinary when first viewed, in the best format for the browser."""
        import cloudinary.utils

        t = self.target(area, key)
        if area != MediaBucket.PUBLIC or t["resource_type"] != "image":
            return None
        url, _ = cloudinary.utils.cloudinary_url(
            t["public_id"], resource_type="image", type="upload", secure=True,
            transformation=[{"width": side, "height": side, "crop": "limit"}],
            fetch_format="auto", quality="auto",
        )
        return url

    def exists(self, area, key):
        """Size of the file, or ``None`` when missing (Admin API for stored files)."""
        if area == QUARANTINE:
            return self.quarantine.exists(key)
        import cloudinary.api
        from cloudinary.exceptions import NotFound

        t = self.target(area, key)
        try:
            return int(cloudinary.api.resource(t["public_id"], resource_type=t["resource_type"], type=t["type"])["bytes"])
        except NotFound:
            return None

    def read(self, area, key):
        """Whole content; stored files are downloaded through a short signed link."""
        if area == QUARANTINE:
            return self.quarantine.read(key)
        import requests

        expires_at = None if area == MediaBucket.PUBLIC else timezone.now() + timedelta(minutes=5)
        response = requests.get(self.signed_url(area, key, expires_at=expires_at), timeout=30)
        response.raise_for_status()
        return response.content

    def write(self, area, key, data, *, mime_type):
        """Upload ``data`` (already checked and compressed) to Cloudinary, or keep it in quarantine."""
        if area == QUARANTINE:
            self.quarantine.write(key, data)
            return
        import cloudinary.uploader

        t = self.target(area, key)
        cloudinary.uploader.upload(
            io.BytesIO(data), public_id=t["public_id"], resource_type=t["resource_type"], type=t["type"],
            overwrite=True, invalidate=True, unique_filename=False, use_filename=False,
            timeout=CLOUDINARY_TIMEOUT_SECONDS,
        )

    def move(self, from_area, from_key, to_area, to_key):
        """Read, upload to the final area, then forget the source."""
        self.write(to_area, to_key, self.read(from_area, from_key), mime_type="")
        self.delete(from_area, from_key)

    def delete(self, area, key):
        """Remove the file and its CDN cache; missing files are ignored."""
        if area == QUARANTINE:
            self.quarantine.delete(key)
            return
        import cloudinary.uploader

        t = self.target(area, key)
        cloudinary.uploader.destroy(t["public_id"], resource_type=t["resource_type"], type=t["type"], invalidate=True,
                                    timeout=CLOUDINARY_TIMEOUT_SECONDS)


_BACKENDS = {"local": LocalStorage, "s3": S3Storage, "cloudinary": CloudinaryStorage}


def get_storage() -> StorageBackend:
    """The configured backend (``MEDIA_STORAGE_BACKEND``, default ``local``)."""
    name = setting("MEDIA_STORAGE_BACKEND", "local").lower()
    return _BACKENDS.get(name, LocalStorage)()


def expiry(minutes: int) -> datetime:
    """``now + minutes``, used for upload slots and signed URLs."""
    return timezone.now() + timedelta(minutes=minutes)
