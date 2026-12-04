"""
``python manage.py clean_quarantine``: forget uploads that were never completed.

With Cloudinary the raw upload waits in the ``QuarantineFile`` table until the
client calls ``/complete``. Upload slots last 10 minutes, so a waiting file
older than ``--hours`` (default 24) was abandoned: it is deleted, and its
media row is marked rejected (``upload_abandoned``). Run it once a day (Render cron job).
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.media.models import MediaAsset, MediaStatus, QuarantineFile


class Command(BaseCommand):
    help = "Delete uploads waiting in quarantine for longer than --hours (default 24)."

    def add_arguments(self, parser):
        """``--hours``: age after which a waiting upload counts as abandoned."""
        parser.add_argument("--hours", type=int, default=24)

    def handle(self, *args, **options):
        cutoff = timezone.now() - timedelta(hours=options["hours"])
        stale = QuarantineFile.objects.filter(created_at__lt=cutoff)
        keys = list(stale.values_list("key", flat=True))
        deleted, _ = stale.delete()
        rejected = MediaAsset.objects.filter(
            storage_key__in=keys, status=MediaStatus.QUARANTINED,
        ).update(status=MediaStatus.REJECTED, rejection_code="upload_abandoned")
        self.stdout.write(self.style.SUCCESS(
            f"Removed {deleted} abandoned upload(s) from quarantine; {rejected} media row(s) marked rejected."
        ))
