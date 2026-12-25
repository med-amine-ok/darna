"""
Notifications an admin writes and sends to people (admin panel, "Send a notification").

Each person gets one in-app ``announcement`` with the text as the admin wrote
it. Nothing goes by email or SMS. Every send is one audit row
(``NOTIFICATION_SEND``) holding the text, the audience and the number of
people; the list of sent notifications reads those rows.
"""

import uuid

from django.db import transaction
from django.db.models import Q, QuerySet

from apps.accounts.models import StaffStatus, User, UserStatus
from apps.audit import services as audit
from apps.audit.models import AuditEvent
from apps.catalog.models import Listing, Vertical
from apps.core.errors import DomainError
from apps.hosts.models import BusinessCategory, HostAccount, Membership, VerificationStatus
from apps.notifications.models import Notification

from . import staff

ACTION = "NOTIFICATION_SEND"
OBJECT_TYPE = "notification"
KIND = "announcement"
BATCH_SIZE = 1000

EVERYONE, PROVIDERS, HOME_HOSTS, AGENCIES = "all_users", "all_providers", "home_hosts", "agencies"
PERSON, ME = "person", "me"
GROUPS = (EVERYONE, PROVIDERS, HOME_HOSTS, AGENCIES)
AUDIENCES = (*GROUPS, PERSON, ME)


def _hosting(accounts: QuerySet) -> Q:
    """People behind these host accounts: the solo host, or the active team of the organisation."""
    teams = Membership.objects.filter(is_active=True, organization__in=accounts.filter(organization__isnull=False)
                                      .values("organization_id"))
    return Q(pk__in=accounts.filter(user__isnull=False).values("user_id")) | Q(pk__in=teams.values("user_id"))


def recipients(audience: str) -> QuerySet[User]:
    """
    Active accounts of a group.

    ``all_users`` is everyone who can sign in, active admins included. The
    others are approved hosts: all of them, those with accommodation (hotels,
    hostels, solo hosts with a home) or travel agencies.
    """
    people = User.objects.filter(status=UserStatus.ACTIVE, deleted_at__isnull=True)
    if audience == EVERYONE:
        return people.filter(Q(is_staff=False) | Q(staff_profile__status=StaffStatus.ACTIVE))
    accounts = HostAccount.objects.filter(verification_status=VerificationStatus.APPROVED, deleted_at__isnull=True)
    if audience == HOME_HOSTS:
        homes = Listing.objects.filter(vertical=Vertical.HOME, deleted_at__isnull=True).values("host_account_id")
        accounts = accounts.filter(
            Q(organization__business_category__in=[BusinessCategory.HOTEL, BusinessCategory.HOSTEL]) | Q(pk__in=homes))
    elif audience == AGENCIES:
        accounts = accounts.filter(organization__business_category=BusinessCategory.AGENCY)
    return people.filter(_hosting(accounts))


def audience_counts() -> dict[str, int]:
    """How many people each group reaches now."""
    return {audience: recipients(audience).count() for audience in GROUPS}


def _recipient_ids(admin: User, audience: str, user_id) -> list:
    """Ids of the people to notify. 422 ``user_deleted`` for one deleted person, ``no_recipients`` for an empty group."""
    if audience == ME:
        return [admin.pk]
    if audience == PERSON:
        user = staff.person(user_id)
        if user.deleted_at is not None:
            raise DomainError("This account was deleted.", code="user_deleted", status_code=422)
        return [user.pk]
    ids = list(recipients(audience).values_list("pk", flat=True))
    if not ids:
        raise DomainError("Nobody is in this group.", code="no_recipients", status_code=422)
    return ids


@transaction.atomic
def send(*, admin: User, send_id: uuid.UUID, audience: str, title: str, body: str, user_id=None,
         ip: str | None = None) -> AuditEvent:
    """
    Notify every person of ``audience`` at once, or nobody when something fails.

    A retry with the same ``send_id`` returns the first send and notifies nobody again.
    """
    User.objects.select_for_update().get(pk=admin.pk)  # a double click waits here, then finds the first send
    done = AuditEvent.objects.filter(action=ACTION, object_type=OBJECT_TYPE, object_id=str(send_id), actor=admin).first()
    if done is not None:
        return done
    ids = _recipient_ids(admin, audience, user_id)
    params = {"title": title, "body": body}
    Notification.objects.bulk_create([Notification(user_id=pk, kind=KIND, params=params) for pk in ids],
                                     batch_size=BATCH_SIZE)
    return audit.record(actor=admin, action=ACTION, object_type=OBJECT_TYPE, object_id=str(send_id), ip=ip, after={
        **params, "audience": audience, "recipients": len(ids),
        "user_id": str(ids[0]) if audience == PERSON else None,
    })


def sent() -> QuerySet[AuditEvent]:
    """Every notification sent by an admin, newest first."""
    return (AuditEvent.objects.filter(action=ACTION, object_type=OBJECT_TYPE).select_related("actor")
            .order_by("-occurred_at", "-id"))


def sent_bodies(events: list[AuditEvent]) -> list[dict]:
    """The sends of one page, with the name of the person for the ones sent to one person."""
    ids = {event.after["user_id"] for event in events if event.after.get("user_id")}
    names = {str(user.pk): staff.full_name(user) for user in User.objects.filter(pk__in=ids)}
    return [{
        "id": event.object_id, "sent_at": event.occurred_at, "title": event.after["title"], "body": event.after["body"],
        "audience": event.after["audience"], "recipients": event.after["recipients"],
        "person_name": names.get(event.after.get("user_id") or ""),
        "sent_by": staff.full_name(event.actor) if event.actor else "",
    } for event in events]
