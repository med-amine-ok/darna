"""``python manage.py send_test_alert``: check that security alerts reach you (security audit 2026-12-11)."""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.core.alerts import send_test_alert


class Command(BaseCommand):
    help = "Send one test security alert to SECURITY_ALERT_EMAILS and/or Telegram, and say what worked."

    def handle(self, *args, **options):
        emails = len(settings.SECURITY_ALERT_EMAILS)
        telegram = bool(settings.TELEGRAM_BOT_TOKEN and settings.TELEGRAM_CHAT_ID)
        self.stdout.write(f"Email addresses: {emails}; Telegram: {'on' if telegram else 'off'}; "
                          f"email backend: {settings.EMAIL_BACKEND}")
        if not emails and not telegram:
            raise CommandError("No channel: set SECURITY_ALERT_EMAILS or TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.")
        results = send_test_alert()
        for channel, ok, problem in results:
            self.stdout.write(f"  {channel}: {'sent' if ok else 'FAILED (' + problem + ')'}")
        if not all(ok for _channel, ok, _problem in results):
            raise CommandError("At least one channel failed: see above.")
        self.stdout.write(self.style.SUCCESS("Test alert sent."))
