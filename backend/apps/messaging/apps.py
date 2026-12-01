"""Django app configuration for ``apps.messaging``."""

from django.apps import AppConfig


class MessagingConfig(AppConfig):
    """Conversations between guests and hosts, messages, contact masking and cursor sync (BR-MSG-01)."""

    name = "apps.messaging"
    label = "messaging"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self) -> None:
        """Open the booking thread when a booking is created (``bookings`` may not import messaging)."""
        from apps.bookings.hooks import register_booking_created

        from .services import on_booking_created

        register_booking_created(on_booking_created)
