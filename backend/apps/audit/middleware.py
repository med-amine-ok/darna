"""
Safety net of the activity log: no change made from the admin panel goes unrecorded.

Services write precise audit rows (``LISTING_APPROVE`` with before and after).
When a request on a staff session changed something and no service wrote a
row, this middleware adds a generic ``ADMIN_REQUEST`` row with the method and
the path, so a new endpoint whose author forgot the audit call still shows up.
Reads and refused requests are not recorded, nor is an admin marking their own
notifications as read.
"""

import logging

from . import services

logger = logging.getLogger("bladus.audit")

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# Route names that change nothing but the admin's own reading state, or nothing at all (link previews).
NOT_RECORDED = frozenset({"me-notifications-read-all", "me-notification-read", "link-previews"})


class StaffActivityMiddleware:
    """Records successful staff changes that no service audited (see module docstring)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        written: list = []
        token = services.request_events.set(written)
        try:
            response = self.get_response(request)
        finally:
            services.request_events.reset(token)
        if request.method not in SAFE_METHODS and response.status_code < 400 and not written:
            self._record(request)
        return response

    @staticmethod
    def _record(request) -> None:
        """Add the generic row; a failure is logged and never breaks an answer whose change is already saved."""
        from apps.accounts.models import SessionScope
        from apps.accounts.views import client_ip

        # REST framework copies the authenticated session and user onto the Django request.
        session = getattr(request, "auth", None)
        if getattr(session, "scope", None) != SessionScope.STAFF:
            return
        match = request.resolver_match
        if match and match.url_name in NOT_RECORDED:
            return
        object_id = next((str(value) for value in (match.kwargs if match else {}).values()), "")
        try:
            services.record(
                actor=request.user, action="ADMIN_REQUEST", object_type="request", object_id=object_id[:64],
                note=f"{request.method} {request.path}"[:500], ip=client_ip(request),
            )
        except Exception:
            logger.exception("staff activity not recorded: %s %s", request.method, request.path)
