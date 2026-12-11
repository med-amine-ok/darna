"""
Sign-in lockout (BR-ACC-05), tightened by the security audit of 2026-12-11.

5 failures on one account, or 20 from one IP address, within 15 minutes lock
it for 15 minutes; the error never says whether the email exists; a real user
signs in again once the time is up; a wrong reset link no longer blocks every
other password reset.
"""

import time

import pytest
from django.core.cache import cache
from django.core.cache.backends import base, locmem

from apps.accounts import services
from apps.accounts.services import InvalidCredentials, login_with_password, reset_password
from apps.core.errors import DomainError
from conftest import make_user

pytestmark = pytest.mark.django_db
PASSWORD = "Str0ng-pass-123"
NEW_PASSWORD = "An0ther-pass-456"


@pytest.fixture(autouse=True)
def fresh_cache():
    """Every test starts with no failure counted."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def clock(monkeypatch):
    """Move the memory cache's clock forward, so locks and windows expire without waiting."""

    class Clock:
        offset = 0.0

        def time(self):
            return time.time() + self.offset

        def advance(self, seconds):
            self.offset += seconds

    fake = Clock()
    # The expiry is computed in the base cache class and checked in locmem: move both clocks.
    monkeypatch.setattr(base, "time", fake)
    monkeypatch.setattr(locmem, "time", fake)
    return fake


def fail(email, ip="41.200.10.7", password="wrong-pass-1"):
    """One sign-in with a wrong password; returns the error code."""
    try:
        login_with_password(email=email, password=password, ip=ip)
    except InvalidCredentials:
        return "invalid_credentials"
    except DomainError as exc:
        return exc.code
    raise AssertionError("the sign-in should have failed")


def test_account_locks_after_five_failures_even_with_the_right_password():
    make_user(email="a@x.dz", password=PASSWORD)
    assert [fail("a@x.dz") for _ in range(5)] == ["invalid_credentials"] * 5
    assert fail("a@x.dz", password=PASSWORD) == "login_locked"


def test_lock_holds_for_fifteen_minutes_then_a_real_user_signs_in(clock):
    make_user(email="a@x.dz", password=PASSWORD)
    for _ in range(5):
        fail("a@x.dz")
    clock.advance(14 * 60)
    assert fail("a@x.dz", password=PASSWORD) == "login_locked", "still locked after 14 minutes"
    clock.advance(61)
    user, _session, token = login_with_password(email="a@x.dz", password=PASSWORD, ip="41.200.10.7")
    assert user.email == "a@x.dz" and token


def test_after_the_lock_the_count_starts_again_at_five(clock):
    make_user(email="a@x.dz", password=PASSWORD)
    for _ in range(5):
        fail("a@x.dz")
    clock.advance(15 * 60 + 1)
    assert [fail("a@x.dz") for _ in range(5)] == ["invalid_credentials"] * 5
    assert fail("a@x.dz", password=PASSWORD) == "login_locked"


def test_unknown_and_known_emails_get_the_same_answers():
    """The error and the lock never reveal whether the email is registered."""
    make_user(email="known@x.dz", password=PASSWORD)
    known = [fail("known@x.dz", ip="10.0.0.1") for _ in range(6)]
    unknown = [fail("ghost@x.dz", ip="10.0.0.2") for _ in range(6)]
    assert known == unknown == ["invalid_credentials"] * 5 + ["login_locked"]


def test_one_ip_address_is_locked_after_twenty_failures_on_many_accounts():
    """Guessing one password on many accounts (password spraying) is stopped per IP."""
    for n in range(4):
        make_user(email=f"u{n}@x.dz", password=PASSWORD)
    codes = [fail(f"u{n % 4}@x.dz", ip="5.5.5.5") for n in range(16)]
    assert codes == ["invalid_credentials"] * 16  # 4 per account: no account locked yet
    codes = [fail(f"other{n}@x.dz", ip="5.5.5.5") for n in range(4)]
    assert codes == ["invalid_credentials"] * 4  # the 20th failure sets the IP lock
    assert fail("u0@x.dz", ip="5.5.5.5", password=PASSWORD) == "login_locked"
    # Another visitor (another address) is not affected.
    login_with_password(email="u0@x.dz", password=PASSWORD, ip="6.6.6.6")


def test_wrong_reset_links_do_not_block_other_peoples_resets():
    """Before the audit every link reset shared one lock: 5 bad keys blocked all resets."""
    user = make_user(email="victim@x.dz", password=PASSWORD)
    for _ in range(6):
        with pytest.raises(DomainError):
            reset_password(key="bogus-link-key", password=NEW_PASSWORD, ip="9.9.9.9")
    reset_password(key=services._reset_link_key(user), password=NEW_PASSWORD, ip="41.200.10.7")
    login_with_password(email="victim@x.dz", password=NEW_PASSWORD, ip="41.200.10.7")
