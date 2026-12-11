"""Django app configuration for ``apps.accounts``."""

from django.apps import AppConfig


class AccountsConfig(AppConfig):
    """Users, sign-up, sign-in, one-time codes and admin staff."""

    name = "apps.accounts"
    label = "accounts"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self) -> None:
        """Alert when a superuser account appears (security audit 2026-12-11)."""
        from django.db.models.signals import post_save

        from .models import User

        post_save.connect(_alert_on_new_superuser, sender=User, dispatch_uid="accounts.alert_new_superuser")


def _alert_on_new_superuser(sender, instance, created, **kwargs) -> None:
    """
    A superuser is made with ``createsuperuser`` or the shell, outside the admin panel and its
    audit log, so the model itself raises the alert.
    """
    if created and instance.is_superuser:
        from apps.core import alerts

        alerts.security_alert(
            "superuser_created", "New superuser account created",
            {"account": instance.email or instance.pk, "how": "command line or shell"}, dedupe=str(instance.pk),
        )
