"""
Shared input checks (apps.core.validation, security audit point 6): a JSON body
must be an object, and the sign-in, staff and money forms refuse fields they
do not know.
"""

import uuid

import pytest
from django.core.cache import cache

from apps.accounts.serializers import AdminLoginSerializer, LoginSerializer, StaffInviteSerializer
from apps.bookings.serializers import RefundCreateSerializer
from apps.ledger.serializers import TopupCreateSerializer
from conftest import make_user

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _fresh_limits():
    cache.clear()


@pytest.mark.parametrize("body", ["[1, 2]", '"just text"', "42", "null"])
def test_a_body_that_is_not_an_object_gets_a_clear_400(api, body):
    answer = api.post("/api/v1/auth/login", body, content_type="application/json")
    assert answer.status_code == 400
    assert answer.json()["code"] == "parse_error"
    assert "JSON object" in answer.json()["message"]


def test_broken_json_still_gets_a_400(api):
    answer = api.post("/api/v1/auth/login", "{not json", content_type="application/json")
    assert answer.status_code == 400


def test_moderation_never_crashes_on_a_list_or_a_number(admin_client):
    url = f"/api/v1/admin/listings/{uuid.uuid4()}/reject"
    assert admin_client.post(url, "[1]", content_type="application/json").status_code == 400
    answer = admin_client.post(url, {"reason": 12345}, format="json")
    assert answer.status_code == 400 and "reason" in answer.json()["errors"]
    answer = admin_client.post(url, {"reason": "x" * 2001}, format="json")
    assert answer.status_code == 400


def test_unknown_field_on_sign_in_is_refused(api):
    make_user(email="guest@x.dz")
    answer = api.post("/api/v1/auth/login",
                      {"email": "guest@x.dz", "password": "Str0ng-pass-123", "is_staff": True}, format="json")
    assert answer.status_code == 400
    assert answer.json()["errors"] == {"is_staff": ["This field is not allowed here."]}
    ok = api.post("/api/v1/auth/login", {"email": "guest@x.dz", "password": "Str0ng-pass-123"}, format="json")
    assert ok.status_code == 200


@pytest.mark.parametrize("serializer, good", [
    (LoginSerializer, {"email": "a@x.dz", "password": "whatever-1"}),
    (AdminLoginSerializer, {"email": "a@x.dz", "password": "whatever-1"}),
    (StaffInviteSerializer, {"email": "a@x.dz", "display_name": "A", "role": "admin"}),
    (RefundCreateSerializer, {"amount": {"amount_minor": 1000, "currency": "DZD"}, "reason": "Guest left early."}),
    (TopupCreateSerializer, {"amount": {"amount_minor": 100000, "currency": "DZD"}, "method": "cash_office",
                             "receipt_reference": "R-1", "note": "Paid at the office."}),
])
def test_strict_forms_accept_their_own_fields_and_refuse_extras(serializer, good):
    form = serializer(data=good)
    assert form.is_valid(), form.errors
    extra = serializer(data={**good, "approved_by": "me", "status": "approved"})
    assert not extra.is_valid()
    assert set(extra.errors) == {"approved_by", "status"}


@pytest.mark.parametrize("body", ['{"email": ' * 5000, "[" * 5000, '{"a": ' * 3000 + "1" + "}" * 3000],
                         ids=["broken-objects", "broken-arrays", "valid-but-3000-deep"])
def test_deeply_nested_json_is_refused_without_a_crash(api, body):
    """Attack test (audit point 20): nesting thousands of levels deep used to crash the server (500)."""
    answer = api.post("/api/v1/auth/login", body, content_type="application/json")
    assert answer.status_code == 400
    assert answer.json()["code"] == "parse_error"
