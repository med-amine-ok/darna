"""Django app configuration for ``apps.media``."""

from django.apps import AppConfig
from django.core import checks


class MediaConfig(AppConfig):
    """Uploads: upload slots, scanning, renditions and signed download URLs (BR-MED-01, BR-MED-02)."""

    name = "apps.media"
    label = "media"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self):
        """Register the start-up check of the virus scanner setting."""
        checks.register(check_scanner_setting)


def check_scanner_setting(app_configs=None, **kwargs):
    """
    ``MEDIA_SCANNER`` must name a class that can be loaded, and production
    (DEBUG off, uploads on) must not use the development stub. Without this
    check a wrong value (for example the example placeholder) only shows up
    as a server error on every upload.
    """
    from django.conf import settings
    from django.utils.module_loading import import_string

    from .scanning import DEFAULT_SCANNER, scanner_path

    path = scanner_path()
    try:
        scanner = import_string(path)
    except ImportError:
        hint = ("Use apps.media.scanning.ClamdScanner (with MEDIA_CLAMD_HOST and MEDIA_CLAMD_PORT), "
                "or leave it empty in development for the stub.")
        if settings.DEBUG:
            # Development keeps running (login, browsing...) and scans with the stub.
            return [checks.Warning(f"MEDIA_SCANNER '{path}' cannot be loaded; the development stub is used.",
                                   hint=hint, id="media.W001")]
        return [checks.Error(f"MEDIA_SCANNER '{path}' cannot be loaded.", hint=hint, id="media.E001")]
    if not callable(getattr(scanner, "scan", None)):
        return [checks.Error(f"MEDIA_SCANNER '{path}' has no scan() method.", id="media.E002")]
    if (not settings.DEBUG and getattr(settings, "MEDIA_UPLOADS_ENABLED", True) and path == DEFAULT_SCANNER):
        return [checks.Error(
            "The development stub scanner cannot be used in production.",
            hint="Set MEDIA_SCANNER=apps.media.scanning.ClamdScanner, or MEDIA_UPLOADS_ENABLED=False.",
            id="media.E003",
        )]
    return []
