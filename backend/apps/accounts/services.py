"""
Account services: every write of the accounts app goes through a function here.

Views stay thin (parse input, call a service, format output); the business
rules live in this file so they can be tested without HTTP.
"""

import logging
import re
import secrets
from datetime import time, timedelta

import pyotp
from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from apps.audit import services as audit
from apps.core import alerts
from apps.core.errors import ConflictError, DomainError, ForbiddenError, NotFoundError
from apps.core.timeutils import business_datetime, business_today

from . import extensions
from .crypto import decrypt_secret, encrypt_secret
from .mailer import frontend_url, send_email
from .models import (
    ALGERIAN_MOBILE_RE,
    DSR_OPEN_STATUSES,
    AuthenticatorType,
    CodePurpose,
    ConsentRecord,
    DataSubjectRequest,
    DsrKind,
    DsrStatus,
    Favorite,
    MfaAuthenticator,
    OneTimeCode,
    OtpSendLog,
    SessionScope,
    SessionToken,
    StaffProfile,
    StaffRole,
    StaffStatus,
    User,
    UserStatus,
    hash_secret,
)
from .selectors import user_has_mfa
from .sms import get_sms_backend

logger = logging.getLogger("bladus.accounts")

# BR-ACC-05 (tightened by the security audit, 2026-12-11): 5 failures on one account,
# or 20 from one IP address, within 15 minutes lock it for 15 minutes. The IP limit is
# higher because many visitors share an address (mobile networks, offices).
LOGIN_MAX_FAILURES = 5
LOGIN_MAX_FAILURES_PER_IP = 20
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_LOCK_SECONDS = 15 * 60
LOCKED_MESSAGE = "Too many attempts. Wait 15 minutes and try again."


class InvalidCredentials(DomainError):
    """Wrong email, password or code. The message never says which one was wrong."""

    status = 401
    code = "invalid_credentials"


# ---------------------------------------------------------------------------
# Sign-up
# ---------------------------------------------------------------------------
@transaction.atomic
def signup(
    *,
    email: str | None = None,
    phone: str | None = None,
    password: str | None = None,
    first_name: str = "",
    last_name: str = "",
    locale: str = "fr",
    accept_terms_version: str | None = None,
    ip: str | None = None,
    user_agent: str = "",
) -> User:
    """
    Create an account (ACC-01).

    Email or phone is required. A password is required with an email; a
    phone-only account signs in with one-time codes. Accepting the terms is
    recorded as a consent (BR-PRV-01).
    Raises ``ConflictError(code="email_taken" | "phone_taken")``.
    """
    if not email and not phone:
        raise DomainError("Give an email or a phone number.", code="email_or_phone_required")
    if email and not password:
        raise DomainError("Choose a password.", code="password_required")
    if password:
        validate_password(password)  # raises django ValidationError -> 400 with messages
    if email and User.objects.filter(email__iexact=email).exists():
        raise ConflictError("This email is already used.", code="email_taken")
    if phone and User.objects.filter(phone_e164=phone).exists():
        raise ConflictError("This phone number is already used.", code="phone_taken")

    try:
        user = User.objects.create_user(
            email=email,
            password=password,
            phone_e164=phone or None,
            first_name_latin=first_name,
            last_name_latin=last_name,
            preferred_locale=locale,
        )
    except IntegrityError as exc:  # two sign-ups at the same instant
        raise ConflictError("This account already exists.", code="account_exists") from exc

    if accept_terms_version:
        for document in ("terms", "privacy"):
            ConsentRecord.objects.create(
                user=user, document=document, version=accept_terms_version, accepted=True, ip=ip, user_agent=user_agent
            )
    # No email is sent at sign-up: the person goes straight on to complete
    # their profile. The email can be confirmed later from the settings
    # (POST /auth/email/resend sends the link).
    return user


# ---------------------------------------------------------------------------
# Sign-in and sign-out
# ---------------------------------------------------------------------------
def _lock_keys(identifier: str | None, ip: str | None) -> list[tuple[str, int]]:
    """Cache keys counting failures, with their limit: per account (when known) and per IP address."""
    keys = []
    if identifier:
        keys.append((f"login-fail:id:{identifier.lower()}", LOGIN_MAX_FAILURES))
    if ip:
        keys.append((f"login-fail:ip:{ip}", LOGIN_MAX_FAILURES_PER_IP))
    return keys


def _check_not_locked(identifier: str | None, ip: str | None) -> None:
    """Raise 429 when the account or the IP is temporarily locked (BR-ACC-05)."""
    for key, _limit in _lock_keys(identifier, ip):
        if cache.get(f"{key}:locked"):
            raise DomainError(LOCKED_MESSAGE, code="login_locked", status_code=429)


def _count_failure(key: str) -> int:
    """
    Add one failure to ``key`` and return the new count.

    ``add`` then ``incr`` is atomic on Redis and in the memory cache, so parallel
    wrong guesses cannot slip under the limit. The count lives
    ``LOGIN_WINDOW_SECONDS`` from the first failure (``incr`` keeps that expiry).
    """
    cache.add(key, 0, LOGIN_WINDOW_SECONDS)
    try:
        return cache.incr(key)
    except ValueError:
        # The key expired between add and incr, or Redis is unreachable: start again at one.
        cache.set(key, 1, LOGIN_WINDOW_SECONDS)
        return 1


def _record_failure(identifier: str | None, ip: str | None, *, staff_account: str | None = None) -> None:
    """
    Count a failed attempt; lock the account or the IP for LOGIN_LOCK_SECONDS after too many.

    A locked IP address always raises a security alert (someone tries many accounts or
    passwords). A locked account alerts only for staff (``staff_account``): ordinary users
    forgetting a password would otherwise flood the owner with alerts.
    """
    for key, limit in _lock_keys(identifier, ip):
        if _count_failure(key) >= limit:
            cache.set(f"{key}:locked", True, LOGIN_LOCK_SECONDS)
            # The next window starts when the lock ends: a real user gets a fresh 5 tries.
            cache.delete(key)
            if key.startswith("login-fail:ip:"):
                alerts.security_alert(
                    "ip_locked", "Many failed sign-ins from one address",
                    {"ip": ip, "failures": limit, "locked for": f"{LOGIN_LOCK_SECONDS // 60} minutes"}, dedupe=ip,
                )
            elif staff_account:
                alerts.security_alert(
                    "staff_locked", "Admin account locked after failed sign-ins",
                    {"account": staff_account, "ip": ip or "", "failures": limit}, dedupe=staff_account,
                )


def _clear_failures(identifier: str) -> None:
    """Forget failed attempts of an account after a successful sign-in."""
    cache.delete(f"login-fail:id:{identifier.lower()}")


def login_with_password(
    *, email: str, password: str, ip: str | None = None, user_agent: str = ""
) -> tuple[User, SessionToken, str]:
    """
    Sign in with email and password (ACC-02).

    Returns ``(user, session, raw_session_token)``; the session waits for the
    second factor when the user has one (BR-ACC-04). Every failure raises the same
    ``InvalidCredentials`` so an attacker cannot learn which emails exist.
    """
    _check_not_locked(email, ip)
    user = User.objects.filter(email__iexact=email).first()
    if user is None:
        # Hash anyway so the response time does not reveal that the email is unknown.
        User().set_password(password)
        _record_failure(email, ip)
        raise InvalidCredentials("Wrong email or password.")
    if not user.check_password(password) or not user.is_active:
        _record_failure(email, ip)
        raise InvalidCredentials("Wrong email or password.")

    _clear_failures(email)
    session, raw = open_login_session(user, ip=ip, user_agent=user_agent)
    return user, session, raw


def start_session(
    user: User, *, ip: str | None = None, user_agent: str = "", trusted_staff_session: bool = False
) -> str:
    """
    Create a complete session for ``user`` and return the raw token (shown once).

    Only for flows that already proved who the person is (sign-up). The
    session is always a ``web`` session, which the admin API refuses (STF-05),
    unless ``trusted_staff_session`` is passed: then a staff user gets a
    ``staff`` session already marked as second-factor verified. Only the test
    helper ``client_for`` passes it; real staff sign-ins go through
    :func:`staff_login`, which asks for the second factor (BR-ACC-04). Making
    the shortcut explicit means a future caller cannot open an admin session
    without the second factor by accident.
    """
    staff = trusted_staff_session and user.is_staff
    _, raw = SessionToken.issue(
        user,
        ip=ip,
        user_agent=user_agent,
        scope=SessionScope.STAFF if staff else SessionScope.WEB,
        mfa_verified=staff,
    )
    User.objects.filter(pk=user.pk).update(last_login=timezone.now())
    return raw


def open_login_session(user: User, *, ip: str | None = None, user_agent: str = "") -> tuple[SessionToken, str]:
    """
    Open a website session after a first factor (password, SMS code, reset key).

    When the user has a confirmed authenticator the session is created with
    ``mfa_pending`` and only works on ``/auth/2fa/authenticate`` until the
    second factor is checked (BR-ACC-04). Staff users get a ``web`` session
    here too, which the admin API refuses (STF-05).
    """
    pending = user_has_mfa(user)
    session, raw = SessionToken.issue(user, ip=ip, user_agent=user_agent, scope=SessionScope.WEB, mfa_pending=pending)
    if not pending:
        User.objects.filter(pk=user.pk).update(last_login=timezone.now())
    return session, raw


def logout(session: SessionToken) -> None:
    """Revoke the current session; the token stops working immediately (BR-ACC-03)."""
    session.revoke()


def revoke_all_sessions(user: User, *, keep: SessionToken | None = None) -> int:
    """Sign the user out everywhere (after a password change). Returns the number of sessions revoked."""
    sessions = SessionToken.objects.filter(user=user, revoked_at__isnull=True)
    if keep is not None:
        sessions = sessions.exclude(pk=keep.pk)
    return sessions.update(revoked_at=timezone.now())


# ---------------------------------------------------------------------------
# One-time codes (BR-ACC-02)
# ---------------------------------------------------------------------------
def is_algerian_mobile(phone: str) -> bool:
    """True for ``+213`` followed by 5, 6 or 7 and eight digits."""
    return bool(re.match(ALGERIAN_MOBILE_RE, phone))


# Send log statuses that count against the limits: the code left (or the SMS provider was paid to try).
_COUNTED_STATUSES = ("sent", "failed")


def _counted_sends():
    """
    Send log rows that count against the limits (BR-ACC-02, R9).

    A failed SMS counts (the provider may still charge, and it is an abuse
    target). A failed email does not: it costs nothing, and when our mailbox
    is down the visitor must not lose their tries for the hour.
    """
    return OtpSendLog.objects.filter(status__in=_COUNTED_STATUSES).exclude(channel="email", status="failed")


def _too_many(message: str) -> DomainError:
    """The 429 answer of every per destination and per IP limit (BR-ACC-02, R9)."""
    return DomainError(message, code="otp_rate_limited", status_code=429)


def _check_send_limits(*, destination_hash: str, ip: str | None, channel: str) -> tuple[str, DomainError] | None:
    """
    Apply the one-time code limits before anything is sent (BR-ACC-02, R9).

    Per destination: ``OTP_MAX_SENDS_PER_HOUR`` per hour and
    ``OTP_MAX_SENDS_PER_DAY`` per 24 hours. Per IP: ``OTP_MAX_SENDS_PER_IP_PER_HOUR``.
    SMS only: at most ``SMS_DAILY_BUDGET`` SMS per business day (Algiers time)
    for the whole platform, then ``sms_budget_exceeded`` (503). Returns
    ``(log_status, error)`` for the first limit reached, else ``None``.
    """
    now = timezone.now()
    counted = _counted_sends()
    per_destination = counted.filter(destination_hash=destination_hash)
    if per_destination.filter(created_at__gte=now - timedelta(hours=1)).count() >= settings.OTP_MAX_SENDS_PER_HOUR:
        return "blocked_rate_limit", _too_many("Too many codes requested. Try again later.")
    if per_destination.filter(created_at__gte=now - timedelta(days=1)).count() >= settings.OTP_MAX_SENDS_PER_DAY:
        return "blocked_rate_limit", _too_many("Too many codes requested today. Try again tomorrow.")
    if ip and counted.filter(ip=ip, created_at__gte=now - timedelta(hours=1)).count() >= settings.OTP_MAX_SENDS_PER_IP_PER_HOUR:
        return "blocked_rate_limit", _too_many("Too many codes requested from this network. Try again later.")
    if channel == "sms":
        day_start = business_datetime(business_today(), time.min)
        spent = counted.filter(channel="sms", created_at__gte=day_start).count()
        if spent >= settings.SMS_DAILY_BUDGET:
            logger.error("SMS daily budget of %s reached: one-time codes by SMS are paused.", settings.SMS_DAILY_BUDGET)
            return "blocked_budget", DomainError(
                "Codes by SMS are paused for today. Try again later.", code="sms_budget_exceeded", status_code=503
            )
    return None


# Text of the code SMS per language (kept short: one SMS part; Arabic costs more per character).
CODE_MESSAGES = {
    "fr": "BLADUS : {code} est votre code. Il expire dans {minutes} minutes. Ne le partagez avec personne.",
    "en": "BLADUS: {code} is your code. It expires in {minutes} minutes. Never share it.",
    "ar": "BLADUS: رمزك هو {code}. ينتهي خلال {minutes} دقائق. لا تشاركه مع أحد.",
}


def code_message(code: str, locale: str = "fr") -> str:
    """The SMS or email text carrying a one-time code, in ``locale`` (French when unknown)."""
    template = CODE_MESSAGES.get(locale, CODE_MESSAGES["fr"])
    return template.format(code=code, minutes=settings.OTP_TTL_MINUTES)


def request_code(*, destination: str, purpose: str, ip: str | None = None, locale: str = "fr") -> None:
    """
    Send a 6-digit code to a phone (SMS) or an email (BR-ACC-02, R9).

    Limits (settings, from the environment): per destination
    ``OTP_MAX_SENDS_PER_HOUR`` (3) per hour and ``OTP_MAX_SENDS_PER_DAY`` (10)
    per day, per IP ``OTP_MAX_SENDS_PER_IP_PER_HOUR`` (10) per hour, raising
    ``otp_rate_limited`` (429); for SMS a platform budget of
    ``SMS_DAILY_BUDGET`` (5,000) per day, raising ``sms_budget_exceeded``
    (503). A refused request sends nothing and is logged. The function never
    tells the caller whether the destination has an account.
    """
    destination_hash = hash_secret(destination.lower())
    channel = "email" if "@" in destination else "sms"
    refused = _check_send_limits(destination_hash=destination_hash, ip=ip, channel=channel)
    if refused is not None:
        log_status, error = refused
        OtpSendLog.objects.create(destination_hash=destination_hash, ip=ip, purpose=purpose, channel=channel, status=log_status)
        raise error

    code = f"{secrets.randbelow(1_000_000):06d}"
    # A new code replaces older unused ones for the same destination and purpose.
    OneTimeCode.objects.filter(destination=destination, purpose=purpose, used_at__isnull=True).update(used_at=timezone.now())
    OneTimeCode.objects.create(
        destination=destination,
        purpose=purpose,
        code_hash=hash_secret(code),
        expires_at=timezone.now() + timedelta(minutes=settings.OTP_TTL_MINUTES),
    )

    status = "sent"
    try:
        text = code_message(code, locale)
        if channel == "sms":
            get_sms_backend().send(destination, text)
        else:
            send_email(destination, "BLADUS code", text)
    except Exception as exc:  # provider down or not set up: log the reason (never the code), the user can ask again
        logger.error("Sending the %s code failed (%s): %s", channel, purpose, exc)
        status = "failed"
    OtpSendLog.objects.create(destination_hash=destination_hash, ip=ip, purpose=purpose, channel=channel, status=status)
    if status == "failed":
        raise DomainError("The code could not be sent. Try again.", code="otp_send_failed", status_code=503)


def confirm_code(*, destination: str, purpose: str, code: str) -> None:
    """
    Check a one-time code. Raises ``InvalidCredentials`` when it is wrong,
    expired, already used, or was tried too many times.
    """
    otp = (
        OneTimeCode.objects.filter(destination=destination, purpose=purpose, used_at__isnull=True)
        .order_by("-created_at")
        .first()
    )
    if otp is None or otp.expires_at <= timezone.now() or otp.attempts >= settings.OTP_MAX_ATTEMPTS:
        raise InvalidCredentials("Wrong or expired code.", code="invalid_code")
    if not secrets.compare_digest(otp.code_hash, hash_secret(code)):
        OneTimeCode.objects.filter(pk=otp.pk).update(attempts=otp.attempts + 1)
        raise InvalidCredentials("Wrong or expired code.", code="invalid_code")
    otp.used_at = timezone.now()
    otp.save(update_fields=["used_at"])


def login_with_code(*, phone: str, code: str, ip: str | None = None, user_agent: str = "") -> tuple[User, SessionToken, str]:
    """
    Sign in with a phone one-time code. Also marks the phone as verified.

    Returns ``(user, session, raw_token)``; the session waits for the second
    factor when the user has one (BR-ACC-04).

    A phone that has no account yet gets one (phone-only account).
    """
    confirm_code(destination=phone, purpose=CodePurpose.LOGIN, code=code)
    user = User.objects.filter(phone_e164=phone).first()
    if user is None:
        user = User.objects.create_user(phone_e164=phone)
    if not user.is_active:
        raise InvalidCredentials("This account is not active.")
    if user.phone_verified_at is None:
        user.phone_verified_at = timezone.now()
        user.save(update_fields=["phone_verified_at"])
    session, raw = open_login_session(user, ip=ip, user_agent=user_agent)
    return user, session, raw


def set_phone(user: User, phone: str, *, ip: str | None = None) -> None:
    """
    Store a new (unverified) phone on the account and send the verification code.

    Raises ``ConflictError(code="phone_taken")`` if another account has it.
    """
    if User.objects.filter(phone_e164=phone).exclude(pk=user.pk).exists():
        raise ConflictError("This phone number is already used.", code="phone_taken")
    user.phone_e164 = phone
    user.phone_verified_at = None
    user.save(update_fields=["phone_e164", "phone_verified_at"])
    if not settings.PHONE_OTP_REQUIRED:
        return  # codes are switched off for now: the number is saved, nothing is sent
    request_code(destination=phone, purpose=CodePurpose.VERIFY_PHONE, ip=ip, locale=user.preferred_locale)


def verify_phone(user: User, code: str) -> None:
    """Confirm the code sent to the user's phone and mark the phone as verified (DEC-012)."""
    if not user.phone_e164:
        raise DomainError("Add a phone number first.", code="phone_missing")
    confirm_code(destination=user.phone_e164, purpose=CodePurpose.VERIFY_PHONE, code=code)
    user.phone_verified_at = timezone.now()
    user.save(update_fields=["phone_verified_at"])


# ---------------------------------------------------------------------------
# Password and profile
# ---------------------------------------------------------------------------
def change_password(user: User, *, current_password: str, new_password: str, keep_session: SessionToken | None = None) -> None:
    """
    Change the password after checking the current one, then sign out every other device (ACC-04, BR-ACC-03).

    A wrong current password raises 400 ``invalid_current_password`` (openapi ``authChangePassword``).
    """
    if not user.check_password(current_password):
        raise DomainError("The current password is wrong.", code="invalid_current_password")
    validate_password(new_password, user)
    user.set_password(new_password)
    user.save(update_fields=["password"])
    revoke_all_sessions(user, keep=keep_session)


def _checked_handle(user: User, value) -> str:
    """
    A new profile handle (ACC-06): lower-cased, 422 ``invalid_handle`` when the
    shape is wrong or the word is reserved, 409 ``handle_taken`` when someone
    else has it.
    """
    from .handles import is_valid

    handle = str(value or "").strip().lower()
    if not is_valid(handle):
        raise DomainError(
            "A profile link name has 3 to 30 lower-case letters, digits or hyphens.",
            code="invalid_handle", errors={"handle": ["3 to 30 characters: a-z, 0-9 and single hyphens."]},
        )
    if User.objects.exclude(pk=user.pk).filter(handle=handle).exists():
        raise ConflictError("This profile link name is already taken.", code="handle_taken")
    return handle


# 'Complete your profile' after sign-up (ACC-11).
MIN_AGE_YEARS = 18  # bookings are contracts: the person must be an adult
MAX_AGE_YEARS = 120


def _age_on(birth, today) -> int:
    """Full years between ``birth`` and ``today``."""
    return today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))


def _checked_birth_date(value):
    """A birth date that makes the person an adult, else 422 ``underage`` / ``invalid_birth_date``."""
    if value is None:
        raise DomainError("Give your date of birth.", code="invalid_birth_date")
    age = _age_on(value, business_today())
    if age < 0 or age > MAX_AGE_YEARS:
        raise DomainError("This date of birth is not possible.", code="invalid_birth_date",
                          errors={"date_of_birth": ["Check the date."]})
    if age < MIN_AGE_YEARS:
        raise DomainError(f"You must be at least {MIN_AGE_YEARS} to use BLADUS.", code="underage",
                          errors={"date_of_birth": [f"At least {MIN_AGE_YEARS} years old."]})
    return value


def profile_missing_steps(user: User) -> list[str]:
    """
    Required steps still to do before the profile counts as complete (ACC-11):
    ``name`` (first name), ``phone`` (verified by SMS code) and ``date_of_birth``.
    Languages, home commune and bio are optional.
    """
    missing = []
    if not (user.first_name_latin or user.full_name_ar):
        missing.append("name")
    if not user.phone_ok:
        missing.append("phone")
    if user.date_of_birth is None:
        missing.append("date_of_birth")
    return missing


def complete_profile(user: User) -> User:
    """
    Finish 'complete your profile' (ACC-11): 422 ``profile_incomplete`` with the
    missing steps, else stamp ``profile_completed_at`` (running it again is harmless).
    """
    missing = profile_missing_steps(user)
    if missing:
        raise DomainError("Some required steps are not done yet.", code="profile_incomplete",
                          status_code=422, errors={"missing": missing})
    if user.profile_completed_at is None:
        user.profile_completed_at = timezone.now()
        user.save(update_fields=["profile_completed_at"])
    return user


def update_profile(user: User, **fields) -> User:
    """
    Update the editable profile fields (ACC-06).

    Email and phone are not changed here: they need verification and have
    their own functions. Unknown field names are ignored on purpose
    (protection against mass assignment, OWASP API3).
    """
    allowed = {
        "first_name_latin", "last_name_latin", "full_name_ar", "bio",
        "spoken_languages", "home_commune", "address_line", "preferred_locale", "handle", "date_of_birth",
    }
    if "date_of_birth" in fields:
        fields = {**fields, "date_of_birth": _checked_birth_date(fields["date_of_birth"])}
    if "handle" in fields:
        fields = {**fields, "handle": _checked_handle(user, fields["handle"])}
    changed = []
    if "avatar_media_id" in fields:
        changed += _set_avatar(user, fields["avatar_media_id"])
    for name, value in fields.items():
        if name in allowed:
            setattr(user, name, value)
            changed.append(name)
    if changed:
        user.save(update_fields=changed)
    return user


# ---------------------------------------------------------------------------
# Email verification (ACC-01, ACC-06)
# ---------------------------------------------------------------------------
EMAIL_VERIFY_SALT = "accounts.verify_email"
# TODO(config): move to platform settings. Life of an emailed verification link.
EMAIL_VERIFY_MAX_AGE = timedelta(days=3)


def email_verification_key(user: User) -> str:
    """
    Signed key for the verification link: the user id and a hash of the email, never the email itself.

    The key stops working when the email changes (the hash no longer matches)
    or after :data:`EMAIL_VERIFY_MAX_AGE`.
    """
    return signing.dumps({"u": str(user.pk), "h": hash_secret((user.email or "").lower())[:24]}, salt=EMAIL_VERIFY_SALT)


def send_email_verification(user: User) -> None:
    """Email the verification link (verify_email flow). A provider error is logged, never raised."""
    if not user.email or user.email_verified_at is not None:
        return
    link = frontend_url(f"verify-email?key={email_verification_key(user)}")
    _send_quietly(user.email, "BLADUS: confirm your email", f"Confirm your email address: {link}")


def verify_email(key: str) -> User:
    """
    Mark the email as verified with the key from the emailed link (authVerifyEmail).

    Raises 400 ``invalid_key`` when the key is altered, expired, or was made
    for another email address.
    """
    invalid = DomainError("This link is invalid or expired.", code="invalid_key")
    try:
        data = signing.loads(key, salt=EMAIL_VERIFY_SALT, max_age=EMAIL_VERIFY_MAX_AGE)
    except signing.BadSignature as exc:
        raise invalid from exc
    user = User.objects.filter(pk=data.get("u")).first()
    if user is None or not user.is_active or not user.email:
        raise invalid
    if not secrets.compare_digest(hash_secret(user.email.lower())[:24], str(data.get("h", ""))):
        raise invalid
    if user.email_verified_at is None:
        user.email_verified_at = timezone.now()
        user.save(update_fields=["email_verified_at"])
    return user


def _send_quietly(to: str, subject: str, body: str) -> None:
    """Send an email; a provider error is logged, never raised (the person can ask again)."""
    try:
        send_email(to, subject, body)
    except Exception:
        logger.exception("Email %r could not be sent.", subject)


# ---------------------------------------------------------------------------
# Password reset (ACC-04)
# ---------------------------------------------------------------------------
RESET_KEY_SEPARATOR = ":"


def _reset_link_key(user: User) -> str:
    """Key of the emailed reset link: ``<user id base64>:<Django reset token>`` (single use)."""
    return f"{urlsafe_base64_encode(force_bytes(user.pk))}{RESET_KEY_SEPARATOR}{default_token_generator.make_token(user)}"


def _log_send(destination_hash: str, ip: str | None, channel: str, status: str) -> None:
    """One row of the code send log for a password reset request (BR-ACC-02, R9)."""
    OtpSendLog.objects.create(
        destination_hash=destination_hash, ip=ip, purpose=CodePurpose.RESET_PASSWORD, channel=channel, status=status
    )


def request_password_reset(*, email: str | None = None, phone: str | None = None, ip: str | None = None) -> None:
    """
    Send a reset link by email or a 6-digit code by SMS (authRequestPasswordReset, ACC-04, BR-ACC-02).

    Same answer whether the account exists or not. The one-time code limits
    apply to both channels (429 ``otp_rate_limited``); an unknown phone is
    logged without sending, so it costs no SMS but counts against the limits.
    Django's reset token embeds the password hash and last login, so a link
    stops working once used.
    """
    if not email and not phone:
        raise DomainError("Give an email or a phone number.", code="email_or_phone_required")
    if phone and not email and User.objects.filter(phone_e164=phone, status=UserStatus.ACTIVE, deleted_at__isnull=True).exists():
        request_code(destination=phone, purpose=CodePurpose.RESET_PASSWORD, ip=ip)
        return
    destination = (email or phone).lower()
    channel = "email" if email else "none"
    destination_hash = hash_secret(destination)
    refused = _check_send_limits(destination_hash=destination_hash, ip=ip, channel=channel)
    if refused is not None:
        _log_send(destination_hash, ip, channel, refused[0])
        raise refused[1]
    user = User.objects.filter(email__iexact=email).first() if email else None
    if user is not None and user.is_active:
        link = frontend_url(f"reset-password?key={_reset_link_key(user)}")
        _send_quietly(user.email, "BLADUS: reset your password", f"Choose a new password: {link}")
    _log_send(destination_hash, ip, channel, "sent")


def _user_from_reset_code(code: str, phone: str | None) -> User | None:
    """
    Find the user of a 6-digit SMS reset code.

    With ``phone`` the normal code check runs (5 tries per code). Without it,
    the code must match exactly one live reset code; guessing is slowed by
    the lock of :func:`reset_password`.
    """
    if phone:
        try:
            confirm_code(destination=phone, purpose=CodePurpose.RESET_PASSWORD, code=code)
        except InvalidCredentials:
            return None
        return User.objects.filter(phone_e164=phone).first()
    rows = list(
        OneTimeCode.objects.filter(
            purpose=CodePurpose.RESET_PASSWORD,
            code_hash=hash_secret(code),
            used_at__isnull=True,
            expires_at__gt=timezone.now(),
            attempts__lt=settings.OTP_MAX_ATTEMPTS,
        )[:2]
    )
    if len(rows) != 1:
        return None
    OneTimeCode.objects.filter(pk=rows[0].pk).update(used_at=timezone.now())
    return User.objects.filter(phone_e164=rows[0].destination).first()


def _user_from_reset_link(key: str) -> User | None:
    """Find the user of an emailed reset key, or ``None`` when it is wrong, used or expired."""
    uid_b64, _, token = key.partition(RESET_KEY_SEPARATOR)
    try:
        user = User.objects.filter(pk=force_str(urlsafe_base64_decode(uid_b64))).first()
    except (ValueError, ValidationError, UnicodeDecodeError):
        return None
    if user is None or not default_token_generator.check_token(user, token):
        return None
    return user


def reset_password(
    *, key: str, password: str, phone: str | None = None, ip: str | None = None, user_agent: str = ""
) -> tuple[User, SessionToken, str]:
    """
    Set a new password with the reset key or SMS code, revoke every session and sign in (authResetPassword, BR-ACC-03).

    Returns ``(user, session, raw_token)``; the session waits for the second
    factor when the user has one (BR-ACC-04). Wrong keys raise 400
    ``invalid_key`` and count towards the lock of BR-ACC-05.
    """
    is_code = bool(re.fullmatch(r"[0-9]{6}", key))
    # Who a wrong key counts against (security audit, 2026-12-11). An emailed link key cannot be
    # guessed, so it counts per IP only: one shared lock let anybody block every reset. An SMS code
    # counts per phone; a code sent without its phone keeps one shared brake against guessing.
    lock_id = (f"reset:{phone}" if phone else "reset-code") if is_code else None
    _check_not_locked(lock_id, ip)
    validate_password(password)
    user = _user_from_reset_code(key, phone) if is_code else _user_from_reset_link(key)
    if user is None or not user.is_active:
        _record_failure(lock_id, ip)
        raise DomainError("This reset key is invalid or expired.", code="invalid_key")
    validate_password(password, user)
    with transaction.atomic():
        user.set_password(password)
        fields = ["password"]
        if not phone and user.email_verified_at is None:
            # The reset link reached the mailbox, so the email is confirmed (ACC-01). The new
            # password also replaces one a stranger may have chosen when signing up with it.
            user.email_verified_at = timezone.now()
            fields.append("email_verified_at")
        user.save(update_fields=fields)
        revoke_all_sessions(user)
    session, raw = open_login_session(user, ip=ip, user_agent=user_agent)
    return user, session, raw


# ---------------------------------------------------------------------------
# Second factor: TOTP and recovery codes (BR-ACC-04, ACC-05)
# ---------------------------------------------------------------------------
TOTP_ISSUER = "BLADUS"
RECOVERY_CODE_COUNT = 10


def _totp_label(user: User) -> str:
    """Account name shown in the authenticator app."""
    return user.email or user.phone_e164 or str(user.pk)


def totp_setup(user: User) -> dict:
    """
    Return ``{"secret", "totp_url"}`` to enrol an authenticator app (authGetTotpSetup).

    The secret is kept encrypted on an unconfirmed authenticator row until
    the first good code (:func:`enrol_totp`); asking again returns the same
    secret. 400 ``totp_already_enrolled`` once an app is enrolled.
    """
    if user_has_mfa(user):
        raise DomainError("An authenticator app is already enrolled.", code="totp_already_enrolled")
    row = MfaAuthenticator.objects.filter(user=user, type=AuthenticatorType.TOTP).first()
    if row is None:
        secret = pyotp.random_base32()
        MfaAuthenticator.objects.create(user=user, type=AuthenticatorType.TOTP, secret_encrypted=encrypt_secret(secret))
    else:
        secret = decrypt_secret(row.secret_encrypted)
    url = pyotp.TOTP(secret).provisioning_uri(name=_totp_label(user), issuer_name=TOTP_ISSUER)
    return {"secret": secret, "totp_url": url}


def _check_totp(row: MfaAuthenticator, code: str) -> bool:
    """
    True when ``code`` is the TOTP of the current, previous or next 30 s step.

    A step already accepted once is refused (no replay); the accepted step is
    stored on ``row`` (the caller saves it).
    """
    totp = pyotp.TOTP(decrypt_secret(row.secret_encrypted))
    now = timezone.now()
    for offset in (0, -1, 1):
        moment = now + timedelta(seconds=30 * offset)
        step = totp.timecode(moment)
        if row.last_totp_step is not None and step <= row.last_totp_step:
            continue
        if secrets.compare_digest(totp.at(moment), code):
            row.last_totp_step = step
            return True
    return False


def _normalise_recovery_code(code: str) -> str:
    """Recovery codes are compared without case, spaces or dashes."""
    return re.sub(r"[\s-]", "", code).lower()


def _new_recovery_codes(user: User) -> list[str]:
    """Replace the user's recovery codes with :data:`RECOVERY_CODE_COUNT` new ones; returns them once, in clear."""
    codes = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = secrets.token_hex(5)
        codes.append(f"{raw[:5]}-{raw[5:]}")
    now = timezone.now()
    MfaAuthenticator.objects.update_or_create(
        user=user,
        type=AuthenticatorType.RECOVERY_CODES,
        defaults={
            "recovery_code_hashes": [hash_secret(_normalise_recovery_code(code)) for code in codes],
            "confirmed_at": now,
            "created_at": now,
            "last_used_at": None,
        },
    )
    return codes


def _complete_session(session: SessionToken) -> None:
    """Mark a session second-factor verified and give it its full life (BR-ACC-03, BR-ACC-04)."""
    now = timezone.now()
    session.mfa_pending = False
    session.mfa_verified_at = now
    session.last_used_at = now
    session.expires_at = now + SessionToken.full_ttl(session.user, session.scope)
    session.save(update_fields=["mfa_pending", "mfa_verified_at", "last_used_at", "expires_at"])
    User.objects.filter(pk=session.user_id).update(last_login=now)


@transaction.atomic
def enrol_totp(
    user: User, code: str, *, session: SessionToken | None = None, ip: str | None = None
) -> tuple[MfaAuthenticator, list[str]]:
    """
    Confirm the authenticator app with its first code (authEnrolTotp, adminEnrolTotp, BR-ACC-04).

    Creates 10 single-use recovery codes, returned once. When called from a
    session still waiting for its second factor (first staff sign-in, or
    after a reset), that session becomes verified, and an invited staff
    member becomes active (staff_profile: MFA before active). Audited.
    Errors: 409 ``totp_already_enrolled``, 400 ``totp_setup_missing``, 400 ``invalid_code``.
    """
    row = MfaAuthenticator.objects.select_for_update().filter(user=user, type=AuthenticatorType.TOTP).first()
    if row is not None and row.confirmed_at is not None:
        raise ConflictError("An authenticator app is already enrolled.", code="totp_already_enrolled")
    if row is None:
        raise DomainError("Ask for a TOTP secret first.", code="totp_setup_missing")
    if not _check_totp(row, code):
        raise DomainError("Wrong or expired code.", code="invalid_code")
    now = timezone.now()
    row.confirmed_at = now
    row.last_used_at = now
    row.save(update_fields=["confirmed_at", "last_used_at", "last_totp_step"])
    codes = _new_recovery_codes(user)
    if session is not None and session.mfa_pending:
        _complete_session(session)
    profile = StaffProfile.objects.filter(user=user).first() if user.is_staff else None
    if profile is not None and profile.status == StaffStatus.INVITED and not profile.invitation_token_hash:
        profile.status = StaffStatus.ACTIVE
        profile.activated_at = now
        profile.save(update_fields=["status", "activated_at"])
    audit.record(actor=user, action="MFA_ENROL", obj=row, after={"type": AuthenticatorType.TOTP}, ip=ip)
    return row, codes


def verify_second_factor(user: User, code: str) -> bool:
    """
    Check a TOTP code (6 digits) or a recovery code; a recovery code works once (BR-ACC-04).

    Updates ``last_used_at`` of the authenticator that matched. Call inside a transaction.
    """
    code = (code or "").strip()
    now = timezone.now()
    if re.fullmatch(r"[0-9]{6}", code):
        row = MfaAuthenticator.objects.select_for_update().filter(
            user=user, type=AuthenticatorType.TOTP, confirmed_at__isnull=False
        ).first()
        if row is None or not _check_totp(row, code):
            return False
        row.last_used_at = now
        row.save(update_fields=["last_used_at", "last_totp_step"])
        return True
    row = MfaAuthenticator.objects.select_for_update().filter(user=user, type=AuthenticatorType.RECOVERY_CODES).first()
    hashed = hash_secret(_normalise_recovery_code(code))
    if row is None or hashed not in row.recovery_code_hashes:
        return False
    row.recovery_code_hashes = [h for h in row.recovery_code_hashes if h != hashed]
    row.last_used_at = now
    row.save(update_fields=["recovery_code_hashes", "last_used_at"])
    return True


def pending_session(raw_token: str | None, *, scope: str) -> SessionToken:
    """
    The session waiting for its second factor, from the token of step 1.

    Raises 400 ``invalid_session`` when the token is unknown, expired,
    already complete, of the other surface, or its user can no longer sign in.
    """
    session = None
    if raw_token:
        session = (
            SessionToken.objects.select_related("user", "user__staff_profile")
            .filter(token_hash=hash_secret(raw_token))
            .first()
        )
    if (
        session is None
        or not session.is_valid
        or not session.mfa_pending
        or session.scope != scope
        or not session.user.is_active
        or (scope == SessionScope.STAFF and not staff_can_sign_in(session.user))
    ):
        raise DomainError("This sign-in expired. Sign in again.", code="invalid_session")
    return session


def complete_mfa(raw_token: str | None, code: str, *, scope: str, ip: str | None = None) -> SessionToken:
    """
    Second step of sign-in: check the TOTP or recovery code and complete the session (BR-ACC-04).

    Wrong codes raise 400 ``invalid_code`` and count towards the lock of
    BR-ACC-05 (5 failures lock 15 minutes). A staff sign-in is audited.
    """
    session = pending_session(raw_token, scope=scope)
    lock_id = f"mfa:{session.pk}"
    _check_not_locked(lock_id, ip)
    with transaction.atomic():
        ok = verify_second_factor(session.user, code)
        if ok:
            _complete_session(session)
            if scope == SessionScope.STAFF:
                audit.record(actor=session.user, action="STAFF_LOGIN", obj=session.user, object_type="staff_session", ip=ip)
    if not ok:
        _record_failure(lock_id, ip, staff_account=(session.user.email or session.user.display_name) if scope == SessionScope.STAFF else None)
        raise DomainError("Wrong or expired code.", code="invalid_code")
    _clear_failures(lock_id)
    return session


# ---------------------------------------------------------------------------
# Staff sign-in and invitations (STF-02, STF-05, BR-ACC-04)
# ---------------------------------------------------------------------------
# TODO(config): move to platform settings. openapi says 72 h; 08-security-privacy.md 4.3 says 48 h.
STAFF_INVITATION_TTL_HOURS = 72
# Deactivating or removing a super admin keeps at least this many active super admins (08-security-privacy.md 5.2).
MIN_ACTIVE_SUPER_ADMINS = 2


def _staff_mfa_required() -> bool:
    """``settings.STAFF_MFA_REQUIRED``: do staff need the authenticator step (BR-ACC-04)? Off for now."""
    return getattr(settings, "STAFF_MFA_REQUIRED", True)


def _activate_without_mfa(profile: StaffProfile) -> None:
    """
    With the authenticator step switched off, an accepted invitation (or a
    reactivation) makes the staff account active at once; with it on, the
    enrolment does that.
    """
    if profile.status == StaffStatus.INVITED and not profile.invitation_token_hash:
        profile.status = StaffStatus.ACTIVE
        profile.activated_at = timezone.now()
        profile.save(update_fields=["status", "activated_at"])


def staff_can_sign_in(user: User) -> bool:
    """True for a staff user whose profile is active, or invited with the invitation already accepted."""
    profile = StaffProfile.objects.filter(user=user).first()
    if not user.is_staff or profile is None or not user.is_active:
        return False
    if profile.status == StaffStatus.ACTIVE:
        return True
    return profile.status == StaffStatus.INVITED and not profile.invitation_token_hash and user.has_usable_password()


def staff_login(
    *, password: str, email: str | None = None, phone: str | None = None, username: str | None = None,
    ip: str | None = None, user_agent: str = "", country: str = "",
) -> tuple[User, SessionToken, str]:
    """
    Staff sign-in, step 1: the password (adminLogin, STF-05), with an email, a phone or a staff username.

    With ``settings.STAFF_MFA_REQUIRED`` on, opens a ``staff`` session
    waiting for the second factor: the authenticator code, or the enrolment
    of one when the staff member has none yet (BR-ACC-04). With it off (the
    current decision, while the team is small), the password alone opens a
    complete staff session. Non-staff accounts and every other failure get
    the same 400 ``invalid_credentials``; failures count towards BR-ACC-05.
    """
    username = username.lower() if username else None
    identifier = email or phone or username or ""
    _check_not_locked(identifier, ip)
    if email:
        lookup = {"email__iexact": email}
    elif phone:
        lookup = {"phone_e164": phone}
    else:
        lookup = {"staff_profile__username": username}
    user = User.objects.filter(**lookup).first() if identifier else None
    if user is None:
        User().set_password(password)  # same response time for unknown accounts
    if user is None or not user.check_password(password) or not staff_can_sign_in(user):
        is_staff = user is not None and user.is_staff
        _record_failure(identifier, ip, staff_account=identifier if is_staff else None)
        raise DomainError("Wrong email or password.", code="invalid_credentials")
    _clear_failures(identifier)
    mfa_required = _staff_mfa_required()
    session, raw = SessionToken.issue(
        user, ip=ip, user_agent=user_agent, scope=SessionScope.STAFF, mfa_pending=mfa_required, country=country
    )
    _alert_on_staff_sign_in(user, session)
    if not mfa_required:
        profile = StaffProfile.objects.filter(user=user).first()
        if profile is not None:
            _activate_without_mfa(profile)
        User.objects.filter(pk=user.pk).update(last_login=timezone.now())
        audit.record(actor=user, action="STAFF_LOGIN", obj=user, object_type="staff_session", ip=ip)
    return user, session, raw


_OS = (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"),
       ("Mac OS", "Mac"), ("CrOS", "ChromeOS"), ("Linux", "Linux"))
_BROWSERS = (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari"))


def device_label(user_agent: str) -> str:
    """Browser and system of a user agent, without versions ("Chrome on Windows"), so updates do not count as new devices."""
    agent = user_agent or ""
    system = next((name for token, name in _OS if token in agent), "unknown system")
    browser = next((name for token, name in _BROWSERS if token in agent), "unknown browser")
    return f"{browser} on {system}"


def _alert_on_staff_sign_in(user: User, session: SessionToken) -> None:
    """
    Security alert when the right admin password is used for the first time on an account,
    from a country this account never signed in from, or from a new device (security audit 2026-12-11).
    Sent at the password step, before any second factor: the password itself was used.
    """
    earlier = list(
        SessionToken.objects.filter(user=user, scope=SessionScope.STAFF)
        .exclude(pk=session.pk)
        .order_by("-created_at")
        .values_list("country", "user_agent")[:500]
    )
    device = device_label(session.user_agent)
    details = {"account": user.email or user.display_name, "ip": session.ip or "", "country": session.country or "unknown", "device": device}
    known_countries = {country for country, _agent in earlier if country}
    if not earlier:
        kind, title = "staff_first_sign_in", "First admin sign-in on this account"
    elif session.country and known_countries and session.country not in known_countries:
        kind, title = "staff_new_country", "Admin signed in from a new country"
    elif device not in {device_label(agent) for _country, agent in earlier}:
        kind, title = "staff_new_device", "Admin signed in from a new device"
    else:
        return
    alerts.security_alert(kind, title, details, dedupe=f"{user.pk}:{session.country}:{device}")


def _staff_profile_for_update(staff_id) -> StaffProfile:
    """Lock and return a staff profile, or raise 404 (also for a removed one)."""
    profile = (
        StaffProfile.objects.select_for_update().select_related("user")
        .filter(user_id=staff_id, removed_at__isnull=True).first()
    )
    if profile is None:
        raise NotFoundError("Staff member not found.")
    return profile


@transaction.atomic
def create_staff(*, actor: User, username: str, password: str, ip: str | None = None) -> StaffProfile:
    """
    Create an active admin who signs in with a username and a password (super admins only). Audited.

    The role is always ``admin``: a super admin is never made from the panel.
    409 ``username_taken`` when another staff account uses the name.
    """
    username = username.lower()
    if StaffProfile.objects.filter(username=username).exists():
        raise ConflictError("This username is already used.", code="username_taken")
    validate_password(password, User(first_name_latin=username))
    now = timezone.now()
    try:
        with transaction.atomic():
            # The username is also the display name, so past actions keep a name after a removal.
            user = User.objects.create_user(password=password, first_name_latin=username, is_staff=True)
            profile = StaffProfile.objects.create(
                user=user, username=username, role=StaffRole.ADMIN, status=StaffStatus.ACTIVE,
                invited_by=actor, activated_at=now,
            )
    except IntegrityError as exc:  # two super admins picked the same name at the same moment
        raise ConflictError("This username is already used.", code="username_taken") from exc
    audit.record(actor=actor, action="STAFF_CREATE", obj=profile, object_type="staff_profile",
                 after={"username": username, "role": profile.role}, ip=ip)
    return profile


@transaction.atomic
def set_staff_password(*, actor: User, staff_id, password: str, ip: str | None = None) -> StaffProfile:
    """
    Give an admin a new password and sign them out everywhere (super admins only). Audited, never with the password.

    403 ``super_admin_protected`` for a super admin: they change their own password.
    """
    profile = _staff_profile_for_update(staff_id)
    if profile.role == StaffRole.SUPER_ADMIN:
        raise ForbiddenError("The password of a super admin cannot be set by someone else.", code="super_admin_protected")
    user = profile.user
    validate_password(password, user)
    user.set_password(password)
    user.save(update_fields=["password"])
    revoke_all_sessions(user)
    audit.record(actor=actor, action="STAFF_PASSWORD_RESET", obj=profile, object_type="staff_profile", ip=ip)
    return profile


@transaction.atomic
def remove_staff(*, actor: User, staff_id, ip: str | None = None) -> StaffProfile:
    """
    Remove a staff account for good (super admins only). Audited.

    Their sessions end at once, the password and authenticator are wiped and
    the username is free again. The row stays (hidden from the team) because
    the audit log keeps pointing at the person. 409 ``cannot_remove_self`` or
    ``last_admin`` (see :func:`_keep_enough_super_admins`).
    """
    profile = _staff_profile_for_update(staff_id)
    if profile.user_id == actor.pk:
        raise ConflictError("You cannot remove yourself.", code="cannot_remove_self")
    _keep_enough_super_admins(profile)
    before = {"username": profile.username, "role": profile.role, "status": profile.status}
    now = timezone.now()
    profile.status = StaffStatus.DEACTIVATED
    profile.deactivated_at = profile.deactivated_at or now
    profile.removed_at = now
    profile.username = None
    profile.invitation_token_hash = ""
    profile.invitation_expires_at = None
    profile.save(update_fields=[
        "status", "deactivated_at", "removed_at", "username", "invitation_token_hash", "invitation_expires_at"])
    user = profile.user
    user.set_unusable_password()
    user.status = UserStatus.DELETED
    user.deleted_at = now
    user.save(update_fields=["password", "status", "deleted_at"])
    MfaAuthenticator.objects.filter(user=user).delete()
    revoke_all_sessions(user)
    audit.record(actor=actor, action="STAFF_REMOVE", obj=profile, object_type="staff_profile", before=before,
                 after={"removed": True}, ip=ip)
    return profile


@transaction.atomic
def invite_staff(*, actor: User, email: str, display_name: str, role: str, ip: str | None = None) -> StaffProfile:
    """
    Invite a staff member: create the account and email a one-time link (adminInviteStaff, STF-02, BR-STF-01).

    The link is valid :data:`STAFF_INVITATION_TTL_HOURS`; only its HMAC is
    stored. Staff accounts are separate from website accounts, so an email
    already used by any account gives 409 ``email_taken``. Audited.
    """
    if User.objects.filter(email__iexact=email).exists():
        raise ConflictError("This email is already used by an account.", code="email_taken")
    first, _, last = display_name.strip().partition(" ")
    user = User.objects.create_user(email=email, password=None, first_name_latin=first[:80], last_name_latin=last.strip()[:80])
    user.is_staff = True
    user.save(update_fields=["is_staff"])
    token = secrets.token_urlsafe(32)
    now = timezone.now()
    profile = StaffProfile.objects.create(
        user=user,
        role=role,
        status=StaffStatus.INVITED,
        invited_by=actor,
        invited_at=now,
        invitation_token_hash=hash_secret(token),
        invitation_expires_at=now + timedelta(hours=STAFF_INVITATION_TTL_HOURS),
    )
    audit.record(actor=actor, action="STAFF_INVITE", obj=profile, object_type="staff_profile", after={"role": role}, ip=ip)
    link = frontend_url(f"admin/invitations/accept?token={token}")
    body = f"Set your BLADUS staff password within {STAFF_INVITATION_TTL_HOURS} hours: {link}"
    transaction.on_commit(lambda: _send_quietly(user.email, "BLADUS: your staff invitation", body))
    return profile


@transaction.atomic
def accept_staff_invitation(
    *, token: str, password: str, ip: str | None = None, user_agent: str = ""
) -> tuple[User, SessionToken, str]:
    """
    Accept a staff invitation and set the password (adminAcceptInvitation, STF-02).

    With ``STAFF_MFA_REQUIRED`` on, opens a ``staff`` session waiting for the
    second factor: the next step is the TOTP enrolment, which activates the
    account (BR-ACC-04). With it off, the account is active and the session
    complete at once. Errors: 400
    ``invalid_token`` (unknown or expired), 409 ``invitation_used``.
    """
    profile = None
    if token:
        profile = (
            StaffProfile.objects.select_for_update()
            .select_related("user")
            .filter(invitation_token_hash=hash_secret(token))
            .first()
        )
    if profile is None:
        raise DomainError("This invitation link is invalid or expired.", code="invalid_token")
    if profile.status != StaffStatus.INVITED or profile.user.has_usable_password():
        raise ConflictError("This invitation was already used.", code="invitation_used")
    if profile.invitation_expires_at is None or profile.invitation_expires_at <= timezone.now():
        raise DomainError("This invitation link is invalid or expired.", code="invalid_token")
    user = profile.user
    validate_password(password, user)
    user.set_password(password)
    user.save(update_fields=["password"])
    profile.invitation_token_hash = ""
    profile.invitation_expires_at = None
    profile.save(update_fields=["invitation_token_hash", "invitation_expires_at"])
    audit.record(actor=user, action="STAFF_INVITE_ACCEPT", obj=profile, object_type="staff_profile", ip=ip)
    mfa_required = _staff_mfa_required()
    if not mfa_required:
        _activate_without_mfa(profile)
    session, raw = SessionToken.issue(user, ip=ip, user_agent=user_agent, scope=SessionScope.STAFF, mfa_pending=mfa_required)
    return user, session, raw


def _active_super_admin_count(*, excluding=()) -> int:
    """Number of active super admins, leaving out the given user ids."""
    return (
        StaffProfile.objects.filter(status=StaffStatus.ACTIVE, role=StaffRole.SUPER_ADMIN, user__is_staff=True)
        .exclude(user_id__in=list(excluding))
        .count()
    )


def _keep_enough_super_admins(profile: StaffProfile) -> None:
    """
    409 ``last_admin`` when switching ``profile`` off would leave fewer than
    :data:`MIN_ACTIVE_SUPER_ADMINS` active super admins. Plain admins can always go.
    """
    if profile.role != StaffRole.SUPER_ADMIN or profile.status != StaffStatus.ACTIVE:
        return
    if _active_super_admin_count(excluding=[profile.user_id]) < MIN_ACTIVE_SUPER_ADMINS:
        raise ConflictError("BLADUS must keep at least two active super admins.", code="last_admin")


@transaction.atomic
def change_staff_role(*, actor: User, staff_id, role: str, ip: str | None = None) -> StaffProfile:
    """
    Change a staff role (adminUpdateStaffRole, BR-STF-01). Audited.

    409 ``last_super_admin`` when it would leave no active super admin. The
    serializer only accepts ``admin``: nobody is promoted from the panel.
    """
    profile = _staff_profile_for_update(staff_id)
    before = profile.role
    if before == StaffRole.SUPER_ADMIN and role != StaffRole.SUPER_ADMIN and profile.status == StaffStatus.ACTIVE:
        if _active_super_admin_count(excluding=[profile.user_id]) == 0:
            raise ConflictError("BLADUS needs at least one super admin.", code="last_super_admin")
    profile.role = role
    profile.save(update_fields=["role"])
    audit.record(actor=actor, action="STAFF_ROLE_CHANGE", obj=profile, object_type="staff_profile",
                 before={"role": before}, after={"role": role}, ip=ip)
    return profile


@transaction.atomic
def deactivate_staff(*, actor: User, staff_id, ip: str | None = None) -> StaffProfile:
    """
    Deactivate a staff member and revoke their sessions at once (adminDeactivateStaff, BR-ACC-03). Audited.

    409 ``cannot_deactivate_self``, ``already_deactivated``, or ``last_admin``
    (see :func:`_keep_enough_super_admins`, 08-security-privacy.md 5.2).
    """
    profile = _staff_profile_for_update(staff_id)
    if profile.user_id == actor.pk:
        raise ConflictError("You cannot deactivate yourself.", code="cannot_deactivate_self")
    if profile.status == StaffStatus.DEACTIVATED:
        raise ConflictError("This staff member is already deactivated.", code="already_deactivated")
    _keep_enough_super_admins(profile)
    before = profile.status
    profile.status = StaffStatus.DEACTIVATED
    profile.deactivated_at = timezone.now()
    profile.invitation_token_hash = ""
    profile.invitation_expires_at = None
    profile.save(update_fields=["status", "deactivated_at", "invitation_token_hash", "invitation_expires_at"])
    revoke_all_sessions(profile.user)
    audit.record(actor=actor, action="STAFF_DEACTIVATE", obj=profile, object_type="staff_profile",
                 before={"status": before}, after={"status": profile.status}, ip=ip)
    return profile


@transaction.atomic
def activate_staff(*, actor: User, staff_id, ip: str | None = None) -> StaffProfile:
    """
    Reactivate a deactivated staff member (adminActivateStaff). Audited.

    Without an enrolled second factor the profile goes back to ``invited``
    and becomes active after the enrolment (BR-ACC-04). 409 ``not_deactivated``.
    """
    profile = _staff_profile_for_update(staff_id)
    if profile.status != StaffStatus.DEACTIVATED:
        raise ConflictError("This staff member is not deactivated.", code="not_deactivated")
    profile.status = (
        StaffStatus.ACTIVE if user_has_mfa(profile.user) or not _staff_mfa_required() else StaffStatus.INVITED
    )
    profile.deactivated_at = None
    if profile.status == StaffStatus.ACTIVE:
        profile.activated_at = timezone.now()
    profile.save(update_fields=["status", "deactivated_at", "activated_at"])
    audit.record(actor=actor, action="STAFF_ACTIVATE", obj=profile, object_type="staff_profile",
                 before={"status": StaffStatus.DEACTIVATED}, after={"status": profile.status}, ip=ip)
    return profile


@transaction.atomic
def reset_staff_mfa(*, actor: User, staff_id, ip: str | None = None) -> StaffProfile:
    """
    Remove a staff member's second factors and sessions (adminResetStaffMfa, BR-ACC-04). Audited.

    They enrol again at the next sign-in, before any admin endpoint works.
    """
    profile = _staff_profile_for_update(staff_id)
    removed = MfaAuthenticator.objects.filter(user=profile.user).delete()[0]
    revoke_all_sessions(profile.user)
    audit.record(actor=actor, action="STAFF_RESET_MFA", obj=profile, object_type="staff_profile",
                 after={"authenticators_removed": removed}, ip=ip)
    return profile


# ---------------------------------------------------------------------------
# Admin actions on users (ACC-03, STF-03, BR-STF-02)
# ---------------------------------------------------------------------------
# Admin user actions: action -> (allowed when, new status). See admin_set_user_status.
USER_ACTIONS = ("suspend", "unsuspend", "ban", "delete", "restore")


def _user_for_update(user_id) -> User:
    """Lock and return a user for an admin action; 404 when unknown, 409 for staff (managed under /admin/staff)."""
    user = User.objects.select_for_update().filter(pk=user_id).first()
    if user is None:
        raise NotFoundError("User not found.")
    if user.is_staff:
        raise ConflictError("Staff accounts are managed under /admin/staff.", code="staff_account")
    return user


# Details staff may correct with PATCH /admin/users/{id}. Anything else sent is ignored (OWASP API3).
ADMIN_EDITABLE_USER_FIELDS = frozenset({
    "first_name_latin", "last_name_latin", "full_name_ar", "email", "phone_e164", "bio",
    "spoken_languages", "home_commune", "address_line", "preferred_locale", "date_of_birth", "handle",
})


@transaction.atomic
def admin_update_user(*, actor: User, user_id, fields: dict, ip: str | None = None) -> User:
    """
    Correct a person's details on their behalf (support case, typo, wrong contact).

    Same checks as the person's own edits: handle shape and uniqueness, adult
    birth date, unique email and phone. A changed email or phone loses its
    verified mark, and a changed email gets a new verification link. Deleted
    users cannot be edited (409 ``invalid_status``). The audit row lists the
    changed field names only, never their values (BR-STF-02).
    """
    user = _user_for_update(user_id)
    if user.deleted_at is not None:
        raise ConflictError("A deleted user cannot be edited. Restore the account first.", code="invalid_status")

    changes: dict = {}
    for name, value in fields.items():
        if name not in ADMIN_EDITABLE_USER_FIELDS:
            continue
        if name == "handle":
            value = _checked_handle(user, value)
        elif name == "date_of_birth" and value is not None:
            value = _checked_birth_date(value)
        elif name == "email":
            value = (value or "").strip().lower() or None
            if value and User.objects.exclude(pk=user.pk).filter(email__iexact=value).exists():
                raise ConflictError("This email is already used by another account.", code="email_taken")
        elif name == "phone_e164":
            value = (value or "").strip() or None
            if value and User.objects.exclude(pk=user.pk).filter(phone_e164=value).exists():
                raise ConflictError("This phone number is already used.", code="phone_taken")
        if getattr(user, name) != value:
            changes[name] = value

    if not changes:
        return user
    update_fields = list(changes)
    for name, value in changes.items():
        setattr(user, name, value)
    if "email" in changes:
        user.email_verified_at = None
        update_fields.append("email_verified_at")
    if "phone_e164" in changes:
        user.phone_verified_at = None
        update_fields.append("phone_verified_at")
    user.save(update_fields=update_fields)
    if "email" in changes and user.email:
        transaction.on_commit(lambda: send_email_verification(user))
    audit.record(actor=actor, action="USER_UPDATE", obj=user, object_type="user",
                 after={"fields": sorted(changes)}, ip=ip)
    return user


@transaction.atomic
def admin_set_user_status(
    *, actor: User, user_id, action: str, reason: str = "", reason_code: str | None = None, ip: str | None = None
) -> User:
    """
    Suspend, unsuspend, ban, delete (soft) or restore a user (STF-03, BR-STF-02).

    Suspend, ban and delete revoke every session at once (BR-ACC-03).
    ``suspend`` needs an active user, ``unsuspend`` a suspended one, ``ban``
    an active or suspended one, ``delete`` one not yet deleted (personal data
    is erased by the deletion request flow, BR-PRV-02), ``restore`` a deleted
    one not yet anonymised. Otherwise 409 ``invalid_status`` (or
    ``anonymised``). The audit row keeps ids and statuses; the reason is the note.
    """
    user = _user_for_update(user_id)
    deleted = user.deleted_at is not None
    before = {"status": user.status, "deleted": deleted}
    rules = {
        "suspend": (not deleted and user.status == UserStatus.ACTIVE, UserStatus.SUSPENDED),
        "unsuspend": (not deleted and user.status == UserStatus.SUSPENDED, UserStatus.ACTIVE),
        "ban": (not deleted and user.status in (UserStatus.ACTIVE, UserStatus.SUSPENDED), UserStatus.BANNED),
        "delete": (not deleted, UserStatus.DELETED),
        "restore": (deleted and user.anonymised_at is None, UserStatus.ACTIVE),
    }
    allowed, new_status = rules[action]
    if not allowed:
        if action == "restore" and user.anonymised_at:
            raise ConflictError("This user was anonymised and cannot be restored.", code="anonymised")
        raise ConflictError("This action is not possible in the user's current state.", code="invalid_status")
    user.status = new_status
    fields = ["status"]
    if action == "delete":
        user.deleted_at = timezone.now()
        fields.append("deleted_at")
    elif action == "restore":
        user.deleted_at = None
        fields.append("deleted_at")
    user.save(update_fields=fields)
    if action in ("suspend", "ban", "delete"):
        revoke_all_sessions(user)
    after = {"status": user.status, "deleted": user.deleted_at is not None}
    if reason_code:
        after["reason_code"] = reason_code
    audit.record(actor=actor, action=f"USER_{action.upper()}", obj=user, object_type="user",
                 before=before, after=after, note=reason, ip=ip)
    return user


# ---------------------------------------------------------------------------
# Privacy: consents and data subject requests (BR-PRV-01, BR-PRV-02)
# ---------------------------------------------------------------------------
# TODO(config): move to platform settings. Legal answer time of a request (08-security-privacy.md 12.5, VERIFY).
DSR_DEADLINE_DAYS = 30


def record_consent(
    user: User, *, document: str, version: str, accepted: bool, ip: str | None = None, user_agent: str = ""
) -> ConsentRecord:
    """Append a consent row with time and IP; rows are never changed (recordMyConsent, BR-PRV-01)."""
    return ConsentRecord.objects.create(
        user=user, document=document, version=version, accepted=accepted, ip=ip, user_agent=user_agent
    )


@transaction.atomic
def create_data_request(user: User, *, kind: str, notes: str = "", ip: str | None = None) -> DataSubjectRequest:
    """
    Open a data protection request due in :data:`DSR_DEADLINE_DAYS` days (createMyDataRequest, BR-PRV-02). Audited.

    409 ``data_request_open`` when a request of the same kind is still open.
    """
    if DataSubjectRequest.objects.filter(user=user, kind=kind, status__in=DSR_OPEN_STATUSES).exists():
        raise ConflictError("A request of this kind is already open.", code="data_request_open")
    now = timezone.now()
    try:
        with transaction.atomic():
            request = DataSubjectRequest.objects.create(
                user=user, kind=kind, notes=notes, created_at=now, due_at=now + timedelta(days=DSR_DEADLINE_DAYS)
            )
    except IntegrityError as exc:  # two requests at the same instant
        raise ConflictError("A request of this kind is already open.", code="data_request_open") from exc
    audit.record(actor=user, action="DSR_CREATE", obj=request, object_type="data_subject_request",
                 after={"kind": kind}, ip=ip)
    return request


def anonymise_user(user: User) -> None:
    """
    Erase a user's personal data and keep the row as a pseudonymous id (BR-PRV-02).

    Bookings, ledger lines and invoices keep pointing at the same id. The
    email becomes a non-routable placeholder (the table needs an email or a
    phone). Sessions, second factors and favourites are removed.
    """
    now = timezone.now()
    user.email = f"deleted-{user.pk.hex}@anonymised.invalid"
    user.email_verified_at = None
    user.phone_e164 = None
    user.phone_verified_at = None
    user.first_name_latin = ""
    user.last_name_latin = ""
    user.full_name_ar = ""
    user.bio = ""
    user.spoken_languages = []
    user.home_commune = None
    user.address_line = ""
    user.set_unusable_password()
    user.status = UserStatus.DELETED
    user.deleted_at = user.deleted_at or now
    user.anonymised_at = now
    user.save()
    revoke_all_sessions(user)
    MfaAuthenticator.objects.filter(user=user).delete()
    Favorite.objects.filter(user=user).delete()


@transaction.atomic
def complete_data_request(*, actor: User, request_id, outcome: str, notes: str, ip: str | None = None) -> DataSubjectRequest:
    """
    Close a data protection request as completed or rejected (adminCompleteDataRequest, BR-PRV-02). Audited.

    A completed deletion request anonymises the person at once
    (:func:`anonymise_user`). 409 ``data_request_closed`` when already closed.
    """
    request = DataSubjectRequest.objects.select_for_update().select_related("user").filter(pk=request_id).first()
    if request is None:
        raise NotFoundError("Request not found.")
    if request.status not in DSR_OPEN_STATUSES:
        raise ConflictError("This request is already closed.", code="data_request_closed")
    before = {"status": request.status}
    request.status = outcome
    request.handled_by = actor
    request.completed_at = timezone.now()
    request.resolution_notes = notes
    request.save(update_fields=["status", "handled_by", "completed_at", "resolution_notes"])
    if request.kind == DsrKind.DELETION and outcome == DsrStatus.COMPLETED:
        anonymise_user(request.user)
    audit.record(actor=actor, action="DSR_COMPLETE", obj=request, object_type="data_subject_request",
                 before=before, after={"status": outcome, "kind": request.kind}, ip=ip)
    return request


# ---------------------------------------------------------------------------
# Favourites (ACC-09)
# ---------------------------------------------------------------------------
def add_favorite(user: User, *, target_type: str, target_id) -> None:
    """
    Save a listing or trip; adding twice is fine (addMyFavorite).

    404 when the app owning the target type registered a check
    (:mod:`apps.accounts.extensions`) and the target does not exist.
    Without a registered check any id is accepted.
    """
    hooks = extensions.favorite_target(target_type)
    if hooks is not None and not hooks.exists(target_id):
        raise NotFoundError("This item does not exist.")
    try:
        with transaction.atomic():
            Favorite.objects.get_or_create(user=user, target_type=target_type, target_id=target_id)
    except IntegrityError:  # the same favourite added twice at the same instant
        pass


def remove_favorite(user: User, *, target_type: str, target_id) -> None:
    """Remove a favourite; removing a missing one is fine (removeMyFavorite)."""
    Favorite.objects.filter(user=user, target_type=target_type, target_id=target_id).delete()


# ---------------------------------------------------------------------------
# Continue with Google (ACC-10)
# ---------------------------------------------------------------------------
GOOGLE_LOCALES = {"en", "fr", "ar"}


@transaction.atomic
def google_sign_in(
    *,
    code: str,
    code_verifier: str,
    redirect_uri: str,
    accept_terms_version: str | None = None,
    locale: str = "fr",
    ip: str | None = None,
    user_agent: str = "",
) -> tuple[User, SessionToken, str, bool]:
    """
    Sign in (or sign up) with Google; returns ``(user, session, raw_token, created)``.

    1. The redirect address must be one registered for this app
       (``settings.GOOGLE_REDIRECT_URIS``), 400 ``invalid_redirect_uri``.
    2. The one-time code is traded and the ID token verified
       (:mod:`apps.accounts.google`).
    3. The account is, in order: the one already linked to this Google
       account; else the BLADUS account with the same email, linked now,
       only when Google says the email is verified; else a new account
       (email counted as verified, terms consent recorded, no password).
    4. A normal website session opens; with an authenticator app enrolled
       it waits for the code (BR-ACC-04), like a password sign-in.

    Staff accounts cannot use Google (403 ``google_staff_account``);
    suspended or banned ones are refused (403 ``account_disabled``).
    """
    from . import google
    from .models import SocialAccount, SocialProvider

    if not google.is_configured():
        raise DomainError("Sign in with Google is not available.", code="google_disabled")
    if redirect_uri not in settings.GOOGLE_REDIRECT_URIS:
        logger.warning("Google sign-in refused: %s is not in GOOGLE_REDIRECT_URIS", redirect_uri)
        raise DomainError("This sign-in address is not allowed.", code="invalid_redirect_uri")
    if not code or not code_verifier:
        raise DomainError("The Google sign-in is incomplete.", code="invalid")

    identity = google.verify_id_token(
        google.exchange_code(code=code, code_verifier=code_verifier, redirect_uri=redirect_uri)
    )
    now = timezone.now()
    link = (
        SocialAccount.objects.select_for_update()
        .select_related("user")
        .filter(provider=SocialProvider.GOOGLE, subject=identity.subject)
        .first()
    )
    created = False
    if link is not None:
        user = link.user
    else:
        if not identity.email or not identity.email_verified:
            raise DomainError("Your Google email is not verified.", code="google_email_unverified")
        user = User.objects.select_for_update().filter(email__iexact=identity.email).first()
        if user is None:
            user = User.objects.create_user(
                email=identity.email,
                password=None,
                first_name_latin=identity.given_name,
                last_name_latin=identity.family_name,
                preferred_locale=locale if locale in GOOGLE_LOCALES else "fr",
            )
            user.email_verified_at = now
            user.save(update_fields=["email_verified_at"])
            if accept_terms_version:
                for document in ("terms", "privacy"):
                    ConsentRecord.objects.create(
                        user=user, document=document, version=accept_terms_version, accepted=True,
                        ip=ip, user_agent=user_agent,
                    )
            created = True
        else:
            if user.is_staff:
                raise ForbiddenError("Staff accounts sign in with their password.", code="google_staff_account")
            if user.email_verified_at is None:
                # Someone may have registered this email without owning it (account
                # pre-hijacking). Google proves the real owner: close the old way in.
                user.set_unusable_password()
                user.email_verified_at = now
                user.save(update_fields=["password", "email_verified_at"])
                revoke_all_sessions(user)
                audit.record(actor=user, action="ACCOUNT_RECLAIMED_WITH_GOOGLE", obj=user, ip=ip)
        link = SocialAccount.objects.create(
            user=user, provider=SocialProvider.GOOGLE, subject=identity.subject, email=identity.email
        )
        audit.record(actor=user, action="SOCIAL_ACCOUNT_LINK", obj=user, after={"provider": "google"}, ip=ip)

    if not user.is_active:
        raise ForbiddenError("This account cannot sign in.", code="account_disabled")
    _take_google_picture(user, identity.picture)
    link.email = identity.email or link.email
    link.last_login_at = now
    link.save(update_fields=["email", "last_login_at"])
    session, raw = open_login_session(user, ip=ip, user_agent=user_agent)
    return user, session, raw, created


def _google_picture_url(picture: str) -> str:
    """
    Google's photo link at 256 px instead of the default 96 px (sharper on
    profile pages). Google links end with a size option such as ``=s96-c``.
    """
    if not picture.startswith("https://"):
        return ""
    base = re.sub(r"=s\d+(-c)?$", "", picture)
    return f"{base}=s256-c" if "googleusercontent.com" in base else picture


def _set_avatar(user: User, media_id) -> list[str]:
    """
    Use an uploaded picture as the profile picture, or remove it (``media_id`` None).

    The upload must be the user's own, purpose ``avatar`` and ready (checked
    and compressed). The previous uploaded picture is deleted from storage so
    only one is kept. Returns the changed field names.
    """
    from apps.media import services as media

    old = user.avatar_media_id
    if media_id is None:
        user.avatar_url, user.avatar_source, user.avatar_media_id = "", "", None
    else:
        asset = media.claim_media(user, media_id, purposes={"avatar"}, field="avatar_media_id")
        user.avatar_url = media.public_url(asset, "card")
        user.avatar_source, user.avatar_media_id = "upload", asset.id
    if old and old != user.avatar_media_id:
        media.discard_media(old)
    return ["avatar_url", "avatar_source", "avatar_media_id"]


def _take_google_picture(user: User, picture: str) -> None:
    """
    Use the Google account photo as the profile picture (ACC-10): when the
    person has none, or when the current one already came from Google (so a
    new Google photo shows up at the next sign-in). A picture set another way
    is never replaced.
    """
    url = _google_picture_url(picture or "")
    if not url or (user.avatar_url and user.avatar_source != "google") or user.avatar_url == url:
        return
    user.avatar_url = url
    user.avatar_source = "google"
    user.save(update_fields=["avatar_url", "avatar_source"])


@transaction.atomic
def unlink_social_account(user: User, account_id) -> None:
    """
    Disconnect Google from the account (ACC-10). Refused with 409
    ``last_sign_in_method`` when the account has no password: the person
    would lock themselves out (they can set a password with "forgot password" first).
    """
    from .models import SocialAccount

    link = SocialAccount.objects.select_for_update().filter(pk=account_id, user=user).first()
    if link is None:
        raise NotFoundError("This connected account does not exist.")
    if not user.has_usable_password():
        raise ConflictError(
            "Set a password before disconnecting Google, or you could not sign in any more.",
            code="last_sign_in_method",
        )
    link.delete()
    audit.record(actor=user, action="SOCIAL_ACCOUNT_UNLINK", obj=user, after={"provider": link.provider})
