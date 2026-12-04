"""
``python manage.py check_storage``: is the upload storage (Cloudinary, S3 or the local folder) working?

For each area (quarantine, public, private) it writes a tiny test picture, checks
its size, reads it back and deletes it. Then it prints the upload URL browsers
will use and what public and private links look like.
Exits with code 1 on the first failure, with the store's own error message.
"""

import io
import uuid

from django.core.management.base import BaseCommand, CommandError
from PIL import Image

from apps.media.models import MediaBucket
from apps.media.storage import QUARANTINE, CloudinaryStorage, LocalStorage, expiry, get_storage


def tiny_webp() -> bytes:
    """A 2 x 2 WebP picture, small enough to cost nothing."""
    out = io.BytesIO()
    Image.new("RGB", (2, 2), (200, 120, 40)).save(out, format="WEBP")
    return out.getvalue()


class Command(BaseCommand):
    help = "Check the upload storage: write, read and delete a test picture in each area."

    def handle(self, *args, **options):
        storage = get_storage()
        self.stdout.write(f"Storage backend: {type(storage).__name__}")
        if isinstance(storage, LocalStorage):
            self.stdout.write(self.style.WARNING(
                f"Local folder {storage.root}: fine for development, refused in production."
            ))
        if isinstance(storage, CloudinaryStorage):
            import cloudinary

            cloud = cloudinary.config().cloud_name
            if not cloud:
                raise CommandError("CLOUDINARY_URL is empty or wrong (cloudinary://<api_key>:<api_secret>@<cloud_name>).")
            self.stdout.write(f"Cloudinary cloud: {cloud}, folder: {storage.folder}")
            self.stdout.write(f"Upload address:   {storage.upload_base_url}/api/v1/media/_upload/...")

        data = tiny_webp()
        for area in (QUARANTINE, MediaBucket.PUBLIC, MediaBucket.PRIVATE):
            key = f"check-storage/{uuid.uuid4().hex}.webp"
            try:
                storage.write(area, key, data, mime_type="image/webp")
                size = storage.exists(area, key)
                content = storage.read(area, key)
                storage.delete(area, key)
            except Exception as exc:  # the store's own message is the useful part
                raise CommandError(f"Area '{area}' failed: {exc}") from exc
            if size is None or not content:
                raise CommandError(f"Area '{area}' did not return the file just written.")
            self.stdout.write(self.style.SUCCESS(f"Area '{area}': write, read and delete OK."))

        ticket = storage.presign_upload("check-storage/example.jpg", mime_type="image/jpeg",
                                        size_bytes=1000, expires_at=expiry(5))
        self.stdout.write(f"Upload URL (5 min): {ticket['url'][:90]}...")
        self.stdout.write(f"Public photo:       {storage.signed_url(MediaBucket.PUBLIC, 'listing_photo/example.webp', expires_at=None)}")
        thumb = storage.rendition_url(MediaBucket.PUBLIC, "listing_photo/example.webp", 320)
        if thumb:
            self.stdout.write(f"Thumbnail:          {thumb}")
        private = storage.signed_url(MediaBucket.PRIVATE, "document/example.pdf", expires_at=expiry(5))
        self.stdout.write(f"Private link:       {private[:90]}...")
        from apps.media.scanning import DEFAULT_SCANNER, get_scanner, scanner_path

        if scanner_path() == DEFAULT_SCANNER:
            self.stdout.write(self.style.WARNING("MEDIA_SCANNER is the development stub: no real virus scan yet."))
        else:
            scanner = get_scanner()
            ping = getattr(scanner, "ping", None)
            if ping is not None and not ping():
                raise CommandError(f"Virus scanner {scanner_path()} does not answer.")
            self.stdout.write(self.style.SUCCESS(f"Virus scanner {scanner_path()}: OK."))
        self.stdout.write(self.style.SUCCESS("Storage is ready."))
