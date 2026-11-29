"""
Query profile of every GET endpoint on the demo world (N+1 detector).

Run on demand (it seeds the whole demo world, about a minute):

    BLADUS_QUERY_PROFILE=1 pytest apps/core/tests/test_query_profile.py -s
    BLADUS_QUERY_PROFILE=1 BLADUS_QUERY_REPORT=perf.json pytest ...   # also write a JSON report

For each endpoint it records the number of SQL queries, the time, and the
most repeated statement shape (the same SQL with different values). A shape
repeated many times in one request is the signature of an N+1 query.
"""

import json
import os
import re
import time
from collections import Counter

import pytest
from django.apps import apps
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import get_resolver
from django.urls.resolvers import URLPattern, URLResolver

pytestmark = pytest.mark.skipif(not os.environ.get("BLADUS_QUERY_PROFILE"), reason="set BLADUS_QUERY_PROFILE=1 to profile")

# A statement repeated this many times in one request is reported as N+1.
N_PLUS_ONE_REPEAT = 5


def _routes():
    def walk(patterns, prefix=""):
        for p in patterns:
            if isinstance(p, URLResolver):
                yield from walk(p.url_patterns, prefix + str(p.pattern))
            elif isinstance(p, URLPattern):
                cls = getattr(p.callback, "view_class", None) or getattr(p.callback, "cls", None)
                if cls is not None and hasattr(cls, "get"):
                    yield prefix + str(p.pattern), p.pattern
    return [(path, pattern) for path, pattern in walk(get_resolver().url_patterns) if path.startswith("api/v1")]


def _shape(sql: str) -> str:
    sql = re.sub(r"'(?:[^']|'')*'", "?", sql)
    sql = re.sub(r"\b\d+(\.\d+)?\b", "?", sql)
    sql = re.sub(r"\((?:\?, )*\?\)", "(?…)", sql)
    return sql[:220]


@pytest.fixture(scope="module")
def world(django_db_setup, django_db_blocker):
    """Seed the demo world once for the module (kept for every test in it)."""
    from apps.core.demo.seeder import DemoSeeder

    with django_db_blocker.unblock():
        seeder = DemoSeeder(password="profile-pass-2026")
        if not seeder.already_seeded():
            seeder.run()
        yield seeder


def _ids():
    M = apps.get_model
    Listing, Booking, HostAccount = M("catalog", "Listing"), M("bookings", "Booking"), M("hosts", "HostAccount")
    User = M("accounts", "User")
    guest = User.objects.annotate_bookings() if hasattr(User.objects, "annotate_bookings") else None
    from django.db.models import Count

    guest = User.objects.annotate(n=Count("bookings_as_guest", distinct=True) if hasattr(User, "bookings_as_guest") else Count("pk")).order_by("-n").first()
    booking = Booking.objects.order_by("-created_at").first()
    guest = booking.guest if booking else guest
    # An organisation (team pages work) with the most listings.
    host = (HostAccount.objects.filter(organization__isnull=False).annotate(n=Count("listings")).order_by("-n").first()
            or HostAccount.objects.annotate(n=Count("listings")).order_by("-n").first())
    host_listing = Listing.objects.filter(host_account=host).first()
    host_booking = Booking.objects.filter(host_account=host).first()
    staff = User.objects.filter(is_superuser=True).first() or User.objects.filter(is_staff=True).first()
    trip = M("trips", "Trip").objects.filter(host_account=host).first() or M("trips", "Trip").objects.first()
    host_trip_owner = trip.host_account if trip else None
    conv = M("messaging", "Conversation").objects.filter(participants__user=guest).first() if guest else None
    org = M("hosts", "Organization").objects.first()
    case = M("trust", "ModerationCase").objects.first()
    media = M("media", "MediaAsset").objects.first()
    return {
        "guest": guest, "host": host, "staff": staff, "trip_host": host_trip_owner,
        "listing_id": host_listing.id if host_listing else Listing.objects.first().id,
        "key": str((host_listing or Listing.objects.first()).id),
        "booking_id_guest": Booking.objects.filter(guest=guest).first().id if guest else None,
        "booking_id_host": host_booking.id if host_booking else None,
        "trip_id": trip.id if trip else None,
        "conversation_id": conv.id if conv else None,
        "host_account_id": host.id,
        "user_id": guest.id if guest else None,
        "slug": org.slug if org else "x",
        "case_id": case.id if case else None,
        "media_id": media.id if media else None,
        "code": 16, "host_type": "agency", "version": 1,
    }


def _owner(account):
    if account.user_id:
        return account.user
    return apps.get_model("hosts", "Membership").objects.filter(organization_id=account.organization_id, role="owner").first().user


def _fill(path: str, ids: dict, area: str) -> str | None:
    def value(name):
        if name == "booking_id":
            return ids["booking_id_guest" if area == "me" else "booking_id_host"]
        if name == "key" and "trips" in path:
            return ids["trip_id"]
        if name == "listing_id" and area == "host" and False:
            return None
        return ids.get(name)

    if "(?P<key>" in path:  # public listing detail (regex route)
        return f"/api/v1/listings/{ids['key']}"
    out = path
    for match in re.finditer(r"<(?:\w+:)?(\w+)>|\(\?P<(\w+)>[^)]*\)\)?[^/$]*", path):
        name = match.group(1) or match.group(2)
        v = value(name)
        if v is None:
            return None
        out = out.replace(match.group(0), str(v), 1)
    return "/" + out.replace("^", "").replace("$", "")


def _area(path):
    if "/admin/" in path or path.startswith("api/v1/admin"):
        return "admin"
    if path.startswith("api/v1/host"):
        return "host"
    if path.startswith("api/v1/me") or "conversations" in path or "quotes" in path:
        return "me"
    return "public"


SKIP = ("schema", "media/_local", "/download", "/file", "documents/", "exports/<")


@pytest.mark.django_db
def test_profile_every_get_endpoint(world):
    from conftest import client_for
    from rest_framework.test import APIClient

    ids = _ids()
    clients = {
        "public": APIClient(),
        "me": client_for(ids["guest"]),
        "host": client_for(_owner(ids["host"]), ids["host"]),
        "triphost": client_for(_owner(ids["trip_host"]), ids["trip_host"]) if ids["trip_host"] else None,
        "admin": client_for(ids["staff"]),
    }
    rows = []
    for path, _pattern in _routes():
        if any(s in path for s in SKIP):
            continue
        area = _area(path)
        url = _fill(path, ids, area)
        if url is None:
            rows.append({"path": path, "status": "no-id"})
            continue
        client = clients["triphost"] if area == "host" and "/trips" in path and clients["triphost"] else clients[area]
        with CaptureQueriesContext(connection) as ctx:
            started = time.perf_counter()
            response = client.get(url)
            elapsed = (time.perf_counter() - started) * 1000
        if os.environ.get("BLADUS_QUERY_DUMP") and os.environ["BLADUS_QUERY_DUMP"] in path:
            print(f"--- {url}")
            for q in ctx.captured_queries:
                print("   ", q["sql"][:260])
        shapes = Counter(_shape(q["sql"]) for q in ctx.captured_queries)
        top_shape, top_n = shapes.most_common(1)[0] if shapes else ("", 0)
        rows.append({
            "path": path, "url": url, "area": area, "status": response.status_code,
            "queries": len(ctx.captured_queries), "ms": round(elapsed, 1),
            "top_repeat": top_n, "top_sql": top_shape,
            "n_plus_one": [{"n": n, "sql": s} for s, n in shapes.most_common() if n >= N_PLUS_ONE_REPEAT],
        })

    rows.sort(key=lambda r: (-r.get("top_repeat", 0), -r.get("queries", 0)))
    print(f"\n{'queries':>7} {'repeat':>6} {'ms':>7} {'st':>4}  endpoint")
    for r in rows:
        if "queries" in r:
            print(f"{r['queries']:>7} {r['top_repeat']:>6} {r['ms']:>7} {r['status']:>4}  {r['path']}")
        else:
            print(f"{'-':>7} {'-':>6} {'-':>7} {'-':>4}  {r['path']}  ({r['status']})")
    report = os.environ.get("BLADUS_QUERY_REPORT")
    if report:
        with open(report, "w", encoding="utf-8") as fh:
            json.dump(rows, fh, indent=1)
