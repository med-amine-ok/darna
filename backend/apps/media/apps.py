"""Django app configuration for ``apps.media``."""

from django.apps import AppConfig
from django.core import checks


class MediaConfig(AppConfig):
    """Uploads: upload slots, scanning, renditions and signed download URLs (BR-MED-01, BR-MED-02)."""

    name = "apps.media"
    label = "media"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self):
        """Register the start-up checks of the upload settings."""
        checks.register(check_scanner_setting)
        checks.register(check_upload_address)


def check_upload_address(app_configs=None, **kwargs):
    """
    In development, browsers must send files to this computer: an
    ``MEDIA_UPLOAD_BASE_URL`` pointing at the deployed API sends them there
    instead, and every upload ends with "The file could not be sent".
    """
    from urllib.parse import urlparse

    from django.conf import settings

    from .storage import setting

    base = setting("MEDIA_UPLOAD_BASE_URL", "")
    configured = getattr(settings, "MEDIA_UPLOAD_BASE_URL_CONFIGURED", "")
    render = getattr(settings, "RENDER_EXTERNAL_URL", "")
    if render and base == render and configured and configured.rstrip("/") != render:
        return [checks.Warning(
            f"MEDIA_UPLOAD_BASE_URL is {configured}, which is not this Render service: {base} is used instead.",
            hint="Set MEDIA_UPLOAD_BASE_URL to this service's address in the Render dashboard, or remove it.",
            id="media.W003",
        )]
    if not settings.DEBUG or setting("MEDIA_STORAGE_BACKEND", "local") != "cloudinary" or not base:
        return []
    host = urlparse(base).hostname or ""
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".localhost"):
        return []
    return [checks.Warning(
        f"MEDIA_UPLOAD_BASE_URL is {base} while running in development: uploads from this computer go there.",
        hint="Use MEDIA_UPLOAD_BASE_URL=http://localhost:8000 in backend/.env (Render keeps its own value).",
        id="media.W002",
    )]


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
