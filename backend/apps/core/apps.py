"""Django app configuration for ``apps.core``."""

from django.apps import AppConfig


class CoreConfig(AppConfig):
    """Shared building blocks: ids, money, errors, base models."""

    name = "apps.core"
    label = "core"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self) -> None:
        """Drop cached public answers when what they show changes (apps.core.public_cache)."""
        from .alerts import announce_deploy
        from .public_cache import connect_invalidation

        connect_invalidation()
        # One security alert when a new backend version starts on Render (security audit 2026-12-11).
        announce_deploy()
