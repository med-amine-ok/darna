"""
Security alerts: an instant message to the site owner on suspicious activity
(security audit, 2026-12-11).

    from apps.core import alerts
    alerts.security_alert("staff_new_device", "Admin signed in from a new device",
                          {"account": "a***@bladus.dz", "ip": "41.200.10.7"}, dedupe="user-id")

Where it goes:
- email to every address of ``SECURITY_ALERT_EMAILS`` (through the site mailbox),
- Telegram when ``TELEGRAM_BOT_TOKEN`` and ``TELEGRAM_CHAT_ID`` are set,
- always one ``SECURITY ALERT`` line in the server log (Render > Logs).

Limits, so an attack never turns into hundreds of messages:
- the same alert (kind + ``dedupe`` key) at most once per ``SECURITY_ALERT_DEDUPE_MINUTES``,
- at most ``SECURITY_ALERT_MAX_PER_HOUR`` alerts per hour in total; the first one
  over the limit sends a single "alerts paused" message instead.

Nothing secret is ever sent: keys that look like secrets are dropped, email
addresses are masked, values are cut short. Sending happens after the current
database transaction commits (a rolled back change alerts nobody), in a
background thread, so a slow mailbox or Telegram never slows a request.
Failures are logged, never raised.
"""

import logging
import re
import threading

from django.conf import settings
from django.core.cache import cache
from django.db import transaction

logger = logging.getLogger("bladus.alerts")

_SECRET_KEY = re.compile(r"(?i)(pass|secret|token|key|code|otp|pepper|session|cookie|authorization)")
_EMAIL = re.compile(r"([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+)")


def mask_email(value: str) -> str:
    """``admin@bladus.dz`` becomes ``a***@bladus.dz``: enough to recognise, not to harvest."""
    return _EMAIL.sub(lambda m: f"{m.group(1)}***@{m.group(2)}", value or "")


def _clean(details: dict | None) -> dict[str, str]:
    """Keep short, non-secret values only."""
    out = {}
    for key, value in (details or {}).items():
        if _SECRET_KEY.search(str(key)) or value is None or value == "":
            continue
        out[str(key)[:40]] = mask_email(str(value))[:200]
    return out


def _format(title: str, details: dict[str, str]) -> str:
    """Plain text body shared by email and Telegram."""
    site = getattr(settings, "FRONTEND_URL", "")
    lines = [f"BLADUS security alert: {title}", ""]
    lines += [f"{key}: {value}" for key, value in details.items()]
    lines += ["", f"Site: {site}", "Check the admin audit log and Render logs for details."]
    return "\n".join(lines)


def _channels_configured() -> bool:
    return bool(getattr(settings, "SECURITY_ALERT_EMAILS", None)) or bool(
        getattr(settings, "TELEGRAM_BOT_TOKEN", "") and getattr(settings, "TELEGRAM_CHAT_ID", "")
    )


def _deliver(subject: str, body: str) -> list[tuple[str, bool, str]]:
    """Send to every configured channel; log, never raise. Returns ``(channel, ok, problem)`` per channel."""
    results = []
    for address in getattr(settings, "SECURITY_ALERT_EMAILS", []) or []:
        try:
            from django.core.mail import send_mail

            send_mail(subject, body, None, [address], fail_silently=False)
            results.append((f"email {mask_email(address)}", True, ""))
        except Exception as exc:  # noqa: BLE001 (an alert must never break anything)
            logger.error("Security alert email failed: %s", type(exc).__name__)
            results.append((f"email {mask_email(address)}", False, type(exc).__name__))
    token = getattr(settings, "TELEGRAM_BOT_TOKEN", "")
    chat = getattr(settings, "TELEGRAM_CHAT_ID", "")
    if token and chat:
        try:
            import requests

            response = requests.post(
                f"https://api.telegram.org/bot{token}/sendMessage",
                json={"chat_id": chat, "text": body, "disable_web_page_preview": True},
                timeout=10,
            )
            if response.status_code != 200:
                logger.error("Security alert Telegram failed: HTTP %s", response.status_code)
                results.append(("telegram", False, f"HTTP {response.status_code}"))
            else:
                results.append(("telegram", True, ""))
        except Exception as exc:  # noqa: BLE001
            # The exception text could contain the bot token (it is in the URL): log its type only.
            logger.error("Security alert Telegram failed: %s", type(exc).__name__)
            results.append(("telegram", False, type(exc).__name__))
    return results


def _dispatch(subject: str, body: str) -> None:
    if getattr(settings, "SECURITY_ALERTS_SYNC", False):
        _deliver(subject, body)
    else:
        threading.Thread(target=_deliver, args=(subject, body), daemon=True, name="security-alert").start()


def _allowed(kind: str, dedupe: str | None) -> tuple[bool, bool]:
    """``(send, paused_notice)``: apply the duplicate and hourly limits."""
    window = max(int(getattr(settings, "SECURITY_ALERT_DEDUPE_MINUTES", 60)), 1) * 60
    if dedupe is not None and not cache.add(f"alert:seen:{kind}:{dedupe}", 1, window):
        return False, False
    cache.add("alert:hour", 0, 3600)
    try:
        sent = cache.incr("alert:hour")
    except ValueError:
        cache.set("alert:hour", 1, 3600)
        sent = 1
    limit = int(getattr(settings, "SECURITY_ALERT_MAX_PER_HOUR", 20))
    if sent <= limit:
        return True, False
    return False, sent == limit + 1


def security_alert(kind: str, title: str, details: dict | None = None, *, dedupe: str | None = None) -> None:
    """
    Raise one alert (see the module docstring). ``kind`` is a short stable name,
    ``dedupe`` what makes two alerts "the same" (for example the account or IP).
    Never raises.
    """
    try:
        clean = _clean(details)
        logger.warning("SECURITY ALERT %s: %s %s", kind, title, clean)
        send, paused = _allowed(kind, dedupe)
        if paused:
            title, clean = "alerts paused", {"reason": f"more than {settings.SECURITY_ALERT_MAX_PER_HOUR} alerts this hour"}
        elif not send:
            return
        if not _channels_configured():
            return
        subject, body = f"[BLADUS] {title}"[:120], _format(title, clean)
        transaction.on_commit(lambda: _dispatch(subject, body))
    except Exception as exc:  # noqa: BLE001
        logger.error("Security alert could not be prepared: %s", type(exc).__name__)


# ---------------------------------------------------------------------------
# Burst of server errors: a logging handler on django.request
# ---------------------------------------------------------------------------
class ErrorBurstHandler(logging.Handler):
    """
    Counts server errors (HTTP 500 and up, logged by ``django.request``) and
    raises one alert when ``SECURITY_ALERT_ERRORS_PER_5MIN`` are reached in a
    five minute window.
    """

    def emit(self, record: logging.LogRecord) -> None:
        try:
            if record.levelno < logging.ERROR:
                return
            window = "alert:errors"
            cache.add(window, 0, 300)
            try:
                count = cache.incr(window)
            except ValueError:
                cache.set(window, 1, 300)
                count = 1
            threshold = int(getattr(settings, "SECURITY_ALERT_ERRORS_PER_5MIN", 20))
            if count == threshold:
                security_alert(
                    "error_burst",
                    "Burst of server errors",
                    {"errors in 5 minutes": count, "last": record.getMessage()[:120]},
                    dedupe="window",
                )
        except Exception:  # noqa: BLE001 (logging must never fail a request)
            pass


# ---------------------------------------------------------------------------
# New backend version (Render redeploys: the "changed site files" signal)
# ---------------------------------------------------------------------------
def announce_deploy() -> None:
    """
    One alert per new commit running on the Render web service. Cron jobs and
    other commands start Django too, so only the web service announces.
    """
    import os

    commit = os.environ.get("RENDER_GIT_COMMIT", "")
    if not commit or os.environ.get("RENDER_SERVICE_TYPE", "") != "web":
        return
    if cache.add(f"alert:deploy:{commit}", 1, None):
        security_alert(
            "deploy",
            "New backend version is running",
            {"commit": commit[:12], "branch": os.environ.get("RENDER_GIT_BRANCH", "")},
            dedupe=commit,
        )


def send_test_alert() -> list[tuple[str, bool, str]]:
    """Send one test alert at once, past the limits; returns the result of each channel."""
    details = {"what": "This is a test. Alerts reach you here.", "sent by": "manage.py send_test_alert"}
    return _deliver("[BLADUS] Test security alert", _format("test alert", details))
