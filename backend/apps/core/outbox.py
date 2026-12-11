"""
Transactional outbox (review R14).

Write side::

    outbox.enqueue("inventory.push", {"room_type_id": "...", "nights": [...]})

Call it inside the same ``transaction.atomic`` block as the change it
announces. Right after that transaction commits, the message is handed to a
small thread pool of the same process (``OUTBOX_DELIVER_AFTER_COMMIT``), so
an email or SMS leaves within seconds and the visitor never waits for it.
The worker (management command ``run_outbox``) delivers whatever is still
due: retries after a failure, and messages of a process that stopped first.

Retry policy: after a failure the next attempt waits 1 min, 5 min, 15 min,
1 h, 6 h, 24 h, 24 h; after the 8th failed attempt the message is ``dead``
and shows in the admin queue (``GET /admin/outbox?status=dead``), where an
admin can retry it. Handlers must be idempotent.
"""

import logging
import os
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.conf import settings
from django.db import connections, transaction
from django.utils import timezone

from .models import OutboxMessage, OutboxStatus

logger = logging.getLogger(__name__)

# Waiting time before attempt n + 1, after n failed attempts.
BACKOFF = [timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=15), timedelta(hours=1),
           timedelta(hours=6), timedelta(hours=24), timedelta(hours=24)]
MAX_ATTEMPTS = len(BACKOFF) + 1  # 8

_handlers: dict[str, Callable[[dict], None]] = {}


def register_handler(topic: str, handler: Callable[[dict], None]) -> None:
    """Say which function delivers messages of ``topic`` (called from an app's ``ready()``)."""
    _handlers[topic] = handler


def enqueue(topic: str, payload: dict) -> OutboxMessage:
    """Store a message to deliver after the current transaction commits."""
    message = OutboxMessage.objects.create(topic=topic, payload=payload)
    if getattr(settings, "OUTBOX_DELIVER_AFTER_COMMIT", False):
        transaction.on_commit(lambda: _submit(message.pk))
    return message


# One small pool per process, made after gunicorn forks (threads do not survive a fork).
_pool: ThreadPoolExecutor | None = None
_pool_pid: int | None = None
_pool_lock = threading.Lock()


def _executor() -> ThreadPoolExecutor:
    global _pool, _pool_pid
    with _pool_lock:
        if _pool is None or _pool_pid != os.getpid():
            workers = int(getattr(settings, "OUTBOX_WORKER_THREADS", 2))
            _pool, _pool_pid = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="outbox"), os.getpid()
        return _pool


def _submit(message_id) -> None:
    """Deliver one message in the background (called once the transaction has committed)."""
    try:
        _executor().submit(_deliver_in_background, message_id)
    except RuntimeError:  # the process is shutting down: the worker command sends it later
        logger.info("Outbox message %s left for the worker (process stopping).", message_id)


def _deliver_in_background(message_id) -> None:
    try:
        message = OutboxMessage.objects.filter(pk=message_id, status=OutboxStatus.PENDING).first()
        if message is not None:
            deliver(message)
    except Exception:  # never crash the pool; the message stays pending for run_outbox
        logger.exception("Background delivery of outbox message %s failed.", message_id)
    finally:
        connections.close_all()  # this thread's own database connection


def next_delay(attempts: int) -> timedelta | None:
    """Delay before the next try after ``attempts`` failures, or ``None`` when it is time to give up."""
    if attempts >= MAX_ATTEMPTS:
        return None
    return BACKOFF[min(attempts - 1, len(BACKOFF) - 1)]


def deliver(message: OutboxMessage, now=None) -> bool:
    """
    Try one message under a row lock. Returns True when it was delivered.

    A missing handler counts as a failure (a configuration bug must be seen,
    not silently dropped).
    """
    now = now or timezone.now()
    with transaction.atomic():
        msg = OutboxMessage.objects.select_for_update().get(pk=message.pk)
        if msg.status != OutboxStatus.PENDING:
            return msg.status == OutboxStatus.SENT
        handler = _handlers.get(msg.topic)
        try:
            if handler is None:
                raise LookupError(f"No outbox handler for topic {msg.topic}.")
            handler(msg.payload)
        except Exception as exc:  # any failure is retried later
            msg.attempts += 1
            msg.last_error = f"{type(exc).__name__}: {exc}"[:2000]
            delay = next_delay(msg.attempts)
            if delay is None:
                msg.status = OutboxStatus.DEAD
                logger.error("Outbox message %s is dead: %s", msg.pk, msg.last_error)
            else:
                msg.next_attempt_at = now + delay
            msg.save(update_fields=["attempts", "last_error", "status", "next_attempt_at"])
            return False
        msg.attempts += 1
        msg.status, msg.sent_at, msg.last_error = OutboxStatus.SENT, now, ""
        msg.save(update_fields=["attempts", "status", "sent_at", "last_error"])
        return True


def run_due(now=None, limit: int = 200) -> tuple[int, int]:
    """Deliver due pending messages, oldest first. Returns ``(sent, failed)``."""
    now = now or timezone.now()
    due = list(OutboxMessage.objects.filter(status=OutboxStatus.PENDING, next_attempt_at__lte=now)[:limit])
    sent = failed = 0
    for message in due:
        if deliver(message, now):
            sent += 1
        else:
            failed += 1
    return sent, failed


@transaction.atomic
def retry(message_id) -> OutboxMessage:
    """Put a dead (or pending) message back in the queue for an immediate attempt (admin action)."""
    msg = OutboxMessage.objects.select_for_update().get(pk=message_id)
    if msg.status != OutboxStatus.SENT:
        msg.status, msg.next_attempt_at, msg.attempts = OutboxStatus.PENDING, timezone.now(), 0
        msg.save(update_fields=["status", "next_attempt_at", "attempts"])
    return msg
