"""
URL configuration of the BLADUS backend.

Everything the apps call lives under ``/api/v1/``. Each Django app owns a
``urls.py`` that is included here; an app without routes yet has an empty
``urlpatterns`` list. ``/api/schema`` serves the OpenAPI description and
``/api/docs`` a browsable version of it. ``/django-admin/`` is the internal
Django console (not the BLADUS admin app), off in production unless
``DJANGO_ADMIN_ENABLED=True``.
"""

from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.utils import extend_schema, inline_serializer
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView


@extend_schema(
    summary="Health check",
    description="Tells monitoring and load balancers that the API process is alive.",
    responses={
        200: inline_serializer(
            name="HealthResponse",
            fields={
                "status": serializers.CharField(default="ok"),
                "cache": serializers.CharField(default="redis", help_text="redis, local or unavailable"),
            },
        )
    },
    tags=["system"],
)
class HealthView(APIView):
    """``GET /api/v1/health``: tells monitoring that the API process is alive."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request):
        """
        Always ``200 {"status": "ok"}`` while the process runs, plus the cache state
        (``redis``, ``local`` or ``unavailable``): the API keeps working without Redis.
        """
        from apps.core.cache_backends import ping_cache

        state, _ms = ping_cache()
        return Response({"status": "ok", "cache": state})


api_v1 = [
    path("health", HealthView.as_view(), name="health"),
    path("", include("apps.accounts.urls")),
    path("", include("apps.geo.urls")),
    path("", include("apps.config.urls")),
    path("", include("apps.audit.urls")),
    path("", include("apps.hosts.urls")),
    path("", include("apps.catalog.urls")),
    path("", include("apps.inventory.urls")),
    path("", include("apps.trips.urls")),
    path("", include("apps.pricing.urls")),
    path("", include("apps.ledger.urls")),
    path("", include("apps.bookings.urls")),
    path("", include("apps.media.urls")),
    path("", include("apps.notifications.urls")),
    path("", include("apps.reviews.urls")),
    path("", include("apps.messaging.urls")),
    path("", include("apps.trust.urls")),
    path("", include("apps.search.urls")),
]

urlpatterns = [
    path("api/v1/", include(api_v1)),
]
# The built-in Django console has no sign-in lockout, second factor or alerts (those
# protect the BLADUS admin sign-in): development only, unless DJANGO_ADMIN_ENABLED=True
# for a maintenance task (security audit 2026-12-11, point 16). Otherwise it answers 404.
if settings.DJANGO_ADMIN_ENABLED:
    urlpatterns.insert(0, path("django-admin/", admin.site.urls))

# The API map lists every endpoint, admin ones included: development only, unless
# API_DOCS_PUBLIC=True (security audit 2026-12-11). Otherwise these addresses answer 404.
api_docs = [
    # OpenAPI Schema
    path("api/schema/", SpectacularAPIView.as_view(permission_classes=[AllowAny]), name="schema"),
    path("api/schema", SpectacularAPIView.as_view(permission_classes=[AllowAny])),
    path("api/v1/schema/", SpectacularAPIView.as_view(permission_classes=[AllowAny])),
    path("api/v1/schema", SpectacularAPIView.as_view(permission_classes=[AllowAny])),

    # Swagger UI documentation
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny]), name="docs"),
    path("api/docs", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny])),
    path("swagger/", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny]), name="swagger"),
    path("swagger", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny])),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny])),
    path("docs", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny])),

    # ReDoc documentation
    path("api/redoc/", SpectacularRedocView.as_view(url_name="schema", permission_classes=[AllowAny]), name="redoc"),
    path("api/redoc", SpectacularRedocView.as_view(url_name="schema", permission_classes=[AllowAny])),
]
if settings.API_DOCS_PUBLIC:
    urlpatterns += api_docs
