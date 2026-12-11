"""
Security alerts (apps.core.alerts, security audit 2026-12-11): who gets alerted, on what,
with nothing secret inside, and never more than the limits allow.
"""

import logging

import pytest
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.accounts.tests.conftest import STAFF_PASSWORD, make_staff, staff_member  # noqa: F401 (fixture)
from apps.core import alerts
from conftest import make_user

pytestmark = pytest.mark.django_db
OWNER = "owner@example.test"
BFF_SECRET = "test-bff-secret-0123456789abcdef"
CHROME_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"
CHROME_WINDOWS_NEWER = CHROME_WINDOWS.replace("131.0", "132.0")
FIREFOX_ANDROID = "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0"


@pytest.fixture(autouse=True)
def alert_settings(settings, django_capture_on_commit_callbacks):
    settings.SECURITY_ALERT_EMAILS = [OWNER]
    settings.SECURITY_ALERTS_SYNC = True
    settings.STAFF_MFA_REQUIRED = False
    settings.BFF_PROXY_SECRET = BFF_SECRET
    cache.clear()
    mail.outbox.clear()


def subjects() -> list[str]:
    return [m.subject for m in mail.outbox]


def admin_sign_in(email, agent=CHROME_WINDOWS, country="DZ", password=STAFF_PASSWORD, ip="41.200.10.7"):
    """Sign in through the admin server path: country and IP vouched by the shared secret."""
    return APIClient().post(
        "/api/v1/admin/auth/login", {"email": email, "password": password},
        HTTP_USER_AGENT=agent, HTTP_X_BLADUS_CLIENT_COUNTRY=country,
        HTTP_X_BLADUS_CLIENT_IP=ip, HTTP_X_BLADUS_PROXY_SECRET=BFF_SECRET,
    )


def test_admin_sign_ins_alert_first_time_new_device_and_new_country(django_capture_on_commit_callbacks):
    make_staff("ops@bladus.dz", mfa=False)
    with django_capture_on_commit_callbacks(execute=True):
        assert admin_sign_in("ops@bladus.dz").status_code == 200
        assert admin_sign_in("ops@bladus.dz").status_code == 200                       # same place: quiet
        assert admin_sign_in("ops@bladus.dz", agent=CHROME_WINDOWS_NEWER).status_code == 200  # browser update: quiet
        assert admin_sign_in("ops@bladus.dz", agent=FIREFOX_ANDROID).status_code == 200
        assert admin_sign_in("ops@bladus.dz", country="FR").status_code == 200
    assert subjects() == [
        "[BLADUS] First admin sign-in on this account",
        "[BLADUS] Admin signed in from a new device",
        "[BLADUS] Admin signed in from a new country",
    ]
    body = mail.outbox[-1].body
    assert "country: FR" in body and "o***@bladus.dz" in body and "ops@bladus.dz" not in body
    assert mail.outbox[0].to == [OWNER]


def test_country_header_without_the_secret_is_ignored(django_capture_on_commit_callbacks):
    make_staff("ops@bladus.dz", mfa=False)
    with django_capture_on_commit_callbacks(execute=True):
        admin_sign_in("ops@bladus.dz")
        APIClient().post("/api/v1/admin/auth/login", {"email": "ops@bladus.dz", "password": STAFF_PASSWORD},
                         HTTP_USER_AGENT=CHROME_WINDOWS, HTTP_X_BLADUS_CLIENT_COUNTRY="RU")
    assert "[BLADUS] Admin signed in from a new country" not in subjects()


def test_locked_ip_and_locked_admin_alert_once_and_name_no_password(django_capture_on_commit_callbacks):
    make_staff("ops@bladus.dz", mfa=False)
    with django_capture_on_commit_callbacks(execute=True):
        for _ in range(7):
            admin_sign_in("ops@bladus.dz", password="Wrong-guess-123")
    assert subjects().count("[BLADUS] Admin account locked after failed sign-ins") == 1
    assert "Wrong-guess-123" not in " ".join(m.body for m in mail.outbox)
    mail.outbox.clear()
    # Many accounts from one address. Through the API the per-minute request limit (10/min) stops
    # this first; called directly, the 20-failure IP lock is reached and alerts.
    from apps.accounts.services import staff_login
    from apps.core.errors import DomainError

    with django_capture_on_commit_callbacks(execute=True):
        for n in range(25):
            with pytest.raises(DomainError):
                staff_login(email=f"nobody{n}@x.dz", password="Wrong-guess-123", ip="5.5.5.5")
    assert subjects() == ["[BLADUS] Many failed sign-ins from one address"]
    assert "ip: 5.5.5.5" in mail.outbox[0].body


def test_ordinary_user_lockout_does_not_alert(django_capture_on_commit_callbacks):
    from apps.accounts.services import InvalidCredentials, login_with_password

    make_user(email="guest@x.dz")
    with django_capture_on_commit_callbacks(execute=True):
        for n in range(6):
            with pytest.raises(Exception):
                login_with_password(email="guest@x.dz", password="nope-nope-1", ip=f"10.0.0.{n}")
    assert subjects() == []


def test_new_admin_role_change_and_superuser_alert(django_capture_on_commit_callbacks, admin_user, staff_member):
    from apps.accounts import services
    from apps.accounts.models import User

    with django_capture_on_commit_callbacks(execute=True):
        services.invite_staff(actor=admin_user, email="newbie@bladus.dz", display_name="Newbie", role="moderator")
        services.change_staff_role(actor=admin_user, staff_id=staff_member.id, role="admin")
        User.objects.create_superuser(email="root@example.test", password="Str0ng-pass-123")
    assert "[BLADUS] New admin team member invited" in subjects()
    assert "[BLADUS] Admin role changed" in subjects()
    assert "[BLADUS] New superuser account created" in subjects()
    role_mail = next(m for m in mail.outbox if m.subject.endswith("Admin role changed"))
    assert "role: admin" in role_mail.body


def test_large_money_movement_alerts_small_one_does_not(settings, django_capture_on_commit_callbacks, admin_user):
    from apps.audit import services as audit

    settings.SECURITY_ALERT_AMOUNT_MINOR = 100_000 * 100
    with django_capture_on_commit_callbacks(execute=True):
        audit.record(actor=admin_user, action="WALLET_TOPUP_CREATE", object_type="topup", object_id="1",
                     after={"amount_minor": 5_000 * 100})
        audit.record(actor=admin_user, action="WALLET_TOPUP_CREATE", object_type="topup", object_id="2",
                     after={"amount_minor": 250_000 * 100})
        audit.record(actor=admin_user, action="LEDGER_BALANCE_FIX", object_type="account", object_id="3",
                     before={"balance_minor": 1}, after={"balance_minor": 2})
    assert subjects() == ["[BLADUS] Large wallet top-up", "[BLADUS] Wallet balance corrected by hand"]
    assert "250,000.00 DZD" in mail.outbox[0].body


def test_burst_of_server_errors_alerts_once(settings, django_capture_on_commit_callbacks):
    settings.SECURITY_ALERT_ERRORS_PER_5MIN = 5
    log = logging.getLogger("django.request")
    with django_capture_on_commit_callbacks(execute=True):
        for _ in range(12):
            log.error("Internal Server Error: /api/v1/example")
    assert subjects() == ["[BLADUS] Burst of server errors"]


def test_no_secrets_and_masked_emails_in_alerts(django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        alerts.security_alert("probe", "Probe", {
            "account": "someone@bladus.dz", "password": "hunter2-secret", "api_key": "k-123",
            "session_token": "t-456", "ip": "1.2.3.4",
        })
    body = mail.outbox[0].body
    for secret in ("hunter2-secret", "k-123", "t-456", "someone@"):
        assert secret not in body
    assert "s***@bladus.dz" in body and "1.2.3.4" in body


def test_same_alert_is_sent_once_and_the_hourly_cap_holds(settings, django_capture_on_commit_callbacks):
    settings.SECURITY_ALERT_MAX_PER_HOUR = 3
    with django_capture_on_commit_callbacks(execute=True):
        for _ in range(5):
            alerts.security_alert("same", "Same thing", {"ip": "1.1.1.1"}, dedupe="1.1.1.1")
        for n in range(10):
            alerts.security_alert("other", f"Other {n}", {}, dedupe=str(n))
    assert subjects() == ["[BLADUS] Same thing", "[BLADUS] Other 0", "[BLADUS] Other 1", "[BLADUS] alerts paused"]


def test_telegram_gets_the_alert_and_the_token_never_reaches_the_log(settings, monkeypatch, caplog,
                                                                    django_capture_on_commit_callbacks):
    settings.SECURITY_ALERT_EMAILS = []
    settings.TELEGRAM_BOT_TOKEN = "123456:SECRET-BOT-TOKEN"
    settings.TELEGRAM_CHAT_ID = "42"
    calls = []

    class Answer:
        status_code = 200

    def fake_post(url, json, timeout):
        calls.append((url, json))
        if len(calls) == 2:
            raise ConnectionError(f"could not reach {url}")
        return Answer()

    monkeypatch.setattr("requests.post", fake_post)
    with django_capture_on_commit_callbacks(execute=True):
        alerts.security_alert("tg", "Telegram works", {"ip": "1.2.3.4"})
        alerts.security_alert("tg2", "Telegram fails", {"ip": "1.2.3.4"})
    assert calls[0][1]["chat_id"] == "42" and "Telegram works" in calls[0][1]["text"]
    assert "SECRET-BOT-TOKEN" not in caplog.text and "SECRET-BOT-TOKEN" not in calls[0][1]["text"]


def test_send_test_alert_command(capsys):
    call_command("send_test_alert")
    assert subjects() == ["[BLADUS] Test security alert"]
    assert "Test alert sent." in capsys.readouterr().out
