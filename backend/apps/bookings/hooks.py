"""
Hooks other apps register to hear about new bookings.

``bookings`` (layer L4) may not import ``messaging`` (L5). Messaging
registers :func:`register_booking_created` from its ``ready()`` so a new
booking opens its guest and host thread at once, carrying the note the
guest wrote with the request (it was dropped before).
"""

import logging
from collections.abc import Callable

logger = logging.getLogger(__name__)

_created_handlers: list[Callable] = []


def register_booking_created(handler: Callable) -> None:
    """Add ``handler(booking, guest_message)``, called after a booking is created."""
    if handler not in _created_handlers:
        _created_handlers.append(handler)


def booking_created(booking, guest_message: str | None = None) -> None:
    """
    Call every registered handler. A failing handler is logged and never
    undoes the booking: the thread can still be opened later from the booking.
    """
    for handler in _created_handlers:
        try:
            handler(booking, guest_message)
        except Exception:  # noqa: BLE001 - a side effect must not break the booking answer
            logger.exception("booking_created handler %s failed for booking %s", handler, booking.pk)
