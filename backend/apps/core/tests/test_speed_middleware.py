"""Response timing, gzip of API answers, background outbox delivery and lean map pins."""

import gzip
import json
import logging
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.catalog.tests import factories
from apps.core import outbox
from apps.core.models import OutboxMessage, OutboxStatus

pytestmark = pytest.mark.django_db


def test_every_answer_has_server_timing(api):
    response = api.get("/api/v1/geo/wilayas")
    assert response.status_code == 200
    timing = response["Server-Timing"]
    assert timing.startswith("app;dur=")
    assert "db;dur=" in timing and "queries" in timing


def test_slow_requests_are_logged(api, settings, caplog):
    settings.SLOW_REQUEST_MS = 0.000001  # every request counts as slow
    with caplog.at_level(logging.WARNING, logger="bladus.timing"):
        api.get("/api/v1/geo/wilayas")
    assert any("slow request GET /api/v1/geo/wilayas status=200" in r.getMessage() for r in caplog.records)


def test_slow_request_log_can_be_switched_off(api, settings, caplog):
    settings.SLOW_REQUEST_MS = 0
    with caplog.at_level(logging.WARNING, logger="bladus.timing"):
        api.get("/api/v1/geo/wilayas")
    assert not [r for r in caplog.records if r.name == "bladus.timing"]


def test_json_answers_are_gzipped_when_the_client_accepts_it(api):
    for n in range(3):
        factories.published_home(title=f"Villa {n}")
    plain = api.get("/api/v1/listings")
    packed = api.get("/api/v1/listings", HTTP_ACCEPT_ENCODING="gzip, br")
    assert packed["Content-Encoding"] == "gzip"
    assert "Accept-Encoding" in packed["Vary"]
    assert json.loads(gzip.decompress(packed.content)) == plain.json()
    assert len(packed.content) < len(plain.content)


def test_binary_answers_are_not_gzipped():
    from django.http import HttpResponse
    from django.test import RequestFactory

    from apps.core.compression import ApiGZipMiddleware

    picture = HttpResponse(b"\x89PNG" + b"0" * 5000, content_type="image/png")
    request = RequestFactory().get("/x", HTTP_ACCEPT_ENCODING="gzip")
    response = ApiGZipMiddleware(lambda r: picture)(request)
    assert not response.has_header("Content-Encoding")


def test_outbox_message_is_sent_in_the_background_after_commit(settings, django_capture_on_commit_callbacks, monkeypatch):
    settings.OUTBOX_DELIVER_AFTER_COMMIT = True
    delivered = []
    outbox.register_handler("test.speed", delivered.append)
    # Run the background job inline: the test database is only visible to this thread.
    monkeypatch.setattr(outbox, "_submit", lambda message_id: outbox._deliver_in_background(message_id))
    monkeypatch.setattr(outbox.connections, "close_all", lambda: None)
    with django_capture_on_commit_callbacks(execute=True):
        message = outbox.enqueue("test.speed", {"n": 1})
    assert delivered == [{"n": 1}]
    message.refresh_from_db()
    assert message.status == OutboxStatus.SENT


def test_outbox_waits_for_the_worker_when_switched_off(settings, django_capture_on_commit_callbacks):
    settings.OUTBOX_DELIVER_AFTER_COMMIT = False
    with django_capture_on_commit_callbacks(execute=True) as callbacks:
        message = outbox.enqueue("test.speed", {"n": 2})
    assert callbacks == []
    assert OutboxMessage.objects.get(pk=message.pk).status == OutboxStatus.PENDING


def test_map_pins_read_only_the_pin_columns(api):
    for n in range(3):
        factories.published_home(
            title=f"Villa {n}", public_latitude=Decimal("36.70"), public_longitude=Decimal("3.05"),
            description="x" * 2000,
        )
    with CaptureQueriesContext(connection) as queries:
        response = api.get("/api/v1/listings/map")
    assert response.status_code == 200
    pins = response.json()["pins"]
    assert len(pins) == 3 and {p["title"] for p in pins} == {"Villa 0", "Villa 1", "Villa 2"}
    listing_sql = [q["sql"] for q in queries.captured_queries if 'FROM "catalog_listing"' in q["sql"]]
    assert listing_sql and all('"catalog_listing"."description"' not in sql for sql in listing_sql)
    # No photo or amenity lists are loaded for pins.
    assert not [q for q in queries.captured_queries if "catalog_listingphoto" in q["sql"].split("WHERE")[0]]
