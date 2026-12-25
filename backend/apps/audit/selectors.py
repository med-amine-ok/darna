"""Read-only queries of the audit log (BR-STF-02). Nothing here writes."""

import uuid

from django.db.models import Count, Max, QuerySet

from .models import AuditEvent


def list_events(*, action: str = "", object_type: str = "", object_id: str = "", actor: str = "",
                actor_kind: str = "") -> QuerySet[AuditEvent]:
    """
    Audit events, newest first, narrowed by the filters that were given.

    ``action`` and ``object_type`` match exactly (case-insensitive for the
    action, which is stored in upper case); ``actor`` is a user id;
    ``actor_kind`` is ``admin``, ``user`` or ``system``. ``object_type`` and
    ``actor_kind`` accept several values separated by commas. A malformed actor id matches nothing instead of failing.
    """
    events = AuditEvent.objects.select_related("actor__staff_profile")
    if action:
        events = events.filter(action__iexact=action)
    if object_type:
        events = events.filter(object_type__in=object_type.split(","))
    if object_id:
        events = events.filter(object_id=object_id)
    if actor_kind:
        events = events.filter(actor_kind__in=actor_kind.split(","))
    if actor:
        try:
            events = events.filter(actor_id=uuid.UUID(actor))
        except ValueError:
            return events.none()
    return events.order_by("-occurred_at", "-id")


def staff_activity() -> list[dict]:
    """
    One line per staff account, removed ones included: who they are, how many
    actions they made as staff and when the last one was. Most recent first.
    """
    from apps.accounts.models import StaffProfile  # local import: accounts imports this app

    totals = {
        row["actor_id"]: row
        for row in AuditEvent.objects.filter(actor_kind="admin").order_by().values("actor_id")
        .annotate(actions=Count("id"), last_action_at=Max("occurred_at"))
    }
    rows = [
        {
            "user_id": profile.user_id,
            "display_name": profile.user.display_name,
            "username": profile.username,
            "email": profile.user.email,
            "role": profile.role,
            "status": "removed" if profile.removed_at else profile.status,
            "actions": totals.get(profile.user_id, {}).get("actions", 0),
            "last_action_at": totals.get(profile.user_id, {}).get("last_action_at"),
        }
        for profile in StaffProfile.objects.select_related("user").order_by("user__date_joined")
    ]
    rows.sort(key=lambda row: row["last_action_at"].timestamp() if row["last_action_at"] else 0, reverse=True)
    return rows
