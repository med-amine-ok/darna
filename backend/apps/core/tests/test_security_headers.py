"""
Security audit of 2026-12-11, points 4 and 9: HTTPS-only photo links, the API map
kept out of production, and the production security headers of Django.
"""

import importlib

import pytest
from django.test import override_settings
from django.urls import clear_url_caches

from apps.catalog.tests import factories as f
from conftest import client_for

pytestmark = pytest.mark.django_db


def test_photo_link_must_use_https(api):
    """A plain http photo would make the listing page mixed content; https is accepted."""
    host, user = f.approved_individual_host()
    listing = f.listing(host, "home")
    client = client_for(user, host)
    url = f"/api/v1/host/listings/{listing.id}/photos"
    refused = client.post(url, {"url": "http://example.com/photo.jpg"}, format="json")
    assert refused.status_code == 400
    assert "https://" in str(refused.json())
    assert client.post(url, {"url": "https://example.com/photo.jpg"}, format="json").status_code in (200, 201)


def _reload_urls():
    """Rebuild the URL list so a changed API_DOCS_PUBLIC takes effect."""
    import backend.urls

    importlib.reload(backend.urls)
    clear_url_caches()


@pytest.mark.parametrize("path", ["/swagger/", "/api/docs/", "/api/redoc/", "/api/schema/", "/api/v1/schema"])
def test_api_map_is_hidden_unless_switched_on(api, path):
    try:
        with override_settings(API_DOCS_PUBLIC=False):
            _reload_urls()
            assert api.get(path).status_code == 404
        with override_settings(API_DOCS_PUBLIC=True):
            _reload_urls()
            assert api.get(path).status_code == 200
    finally:
        _reload_urls()


def test_production_settings_send_security_headers(api):
    """With DEBUG off the API answers with HSTS for a year, nosniff and no framing."""
    with override_settings(
        SECURE_HSTS_SECONDS=31536000, SECURE_CONTENT_TYPE_NOSNIFF=True, X_FRAME_OPTIONS="DENY"
    ):
        response = api.get("/api/v1/health", secure=True)
    assert response["Strict-Transport-Security"].startswith("max-age=31536000")
    assert response["X-Content-Type-Options"] == "nosniff"
    assert response["X-Frame-Options"] == "DENY"


def test_django_console_is_hidden_unless_switched_on(api):
    """/django-admin/ has no lockout, second factor or alerts: 404 unless DJANGO_ADMIN_ENABLED (audit point 16)."""
    try:
        with override_settings(DJANGO_ADMIN_ENABLED=False):
            _reload_urls()
            assert api.get("/django-admin/login/").status_code == 404
            assert api.get("/django-admin/").status_code == 404
        with override_settings(DJANGO_ADMIN_ENABLED=True):
            _reload_urls()
            assert api.get("/django-admin/login/").status_code == 200
    finally:
        _reload_urls()


@pytest.mark.parametrize("path", [
    "/.env", "/backend/.env", "/.git/config", "/.git/HEAD", "/manage.py", "/backend/settings.py",
    "/requirements.txt", "/db.sqlite3", "/backup.sql", "/var/media/", "/static/", "/media/",
    "/%2e%2e/.env", "/api/v1/../../.env", "/.claude/launch.json",
])
def test_private_files_are_never_served(api, path):
    """Source, settings, secrets, git data and backups are not reachable over the API (audit point 16)."""
    response = api.get(path)
    assert response.status_code == 404, (path, response.status_code)
