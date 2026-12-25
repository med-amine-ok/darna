"""
Messages as BLADUS staff see and write them (admin panel, Messages page).

Two parts:
- reading: the private threads of one profile, as a guest and as a host. The
  original text is shown, and every opened thread is audited
  (``CONVERSATION_VIEW``), like identity documents;
- writing: one ``support`` thread per person, between them and BLADUS. The
  staff answer as one team: the person sees "BLADUS", never the name of the
  admin, and a message read by one admin is read for all.
"""

import uuid

from django.db import transaction
from django.db.models import Count, Exists, F, OuterRef, Q, QuerySet, Subquery, UUIDField, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.accounts import extensions
from apps.accounts import selectors as account_selectors
from apps.accounts.models import User
from apps.audit import services as audit
from apps.core.errors import DomainError, NotFoundError
from apps.hosts.models import Membership

from . import services
from .models import Conversation, ConversationKind, ConversationParticipant, Message, ParticipantRole, SenderRole
from .selectors import ZERO_UUID

PREVIEW_LENGTH = 120
MAX_SEARCH_WORDS = 5


# ---------------------------------------------------------------------------
# People
# ---------------------------------------------------------------------------
def _people(q: str) -> QuerySet[User]:
    """Guests and hosts who were not deleted; every word of ``q`` must be in a name, the email or the phone."""
    rows = account_selectors.admin_users().filter(deleted_at__isnull=True)
    for word in q.split()[:MAX_SEARCH_WORDS]:
        rows = rows.filter(pk__in=account_selectors.admin_users(q=word).order_by().values("pk"))
    return rows


def person(user_id) -> User:
    """A guest or host by id, else 404 (staff accounts are not profiles)."""
    user = account_selectors.admin_user(user_id)
    if user is None:
        raise NotFoundError("User not found.")
    return user


def full_name(user: User) -> str:
    """The whole name: staff already see it on the users pages."""
    return f"{user.first_name_latin} {user.last_name_latin}".strip() or user.full_name_ar or user.email or user.phone_e164 or ""


# ---------------------------------------------------------------------------
# Private threads of a profile
# ---------------------------------------------------------------------------
def _threads(user_ref, member_ref) -> QuerySet[Conversation]:
    """
    Threads with at least one message where a person is the guest, the solo host or in the host team.

    ``user_ref`` is the person (a user, or an ``OuterRef``); ``member_ref``
    is the same person seen from one query deeper.
    """
    teams = Membership.objects.filter(user=member_ref, is_active=True).values("organization_id")
    written = Message.objects.filter(conversation=OuterRef("pk"), deleted_at__isnull=True)
    return (Conversation.objects.exclude(kind=ConversationKind.SUPPORT)
            .filter(Q(guest=user_ref) | Q(host_account__user=user_ref) | Q(host_account__organization__in=teams))
            .filter(Exists(written)))


def profiles(q: str = "") -> QuerySet[User]:
    """People who chatted with someone, latest activity first, with ``thread_count`` and ``last_activity_at``."""
    mine = _threads(OuterRef("pk"), OuterRef(OuterRef("pk")))
    count = mine.order_by().annotate(one=Value(1)).values("one").annotate(n=Count("pk")).values("n")
    return (_people(q).annotate(thread_count=Coalesce(Subquery(count), 0),
                                last_activity_at=Subquery(mine.order_by("-last_message_at").values("last_message_at")[:1]))
            .filter(thread_count__gt=0).order_by("-last_activity_at", "-id"))


def _with_last_message(conversations: QuerySet) -> QuerySet:
    """Add the text, side and date of the newest message, without one query per row."""
    last = Message.objects.filter(conversation=OuterRef("pk"), deleted_at__isnull=True).order_by("-id")
    return conversations.annotate(last_body=Subquery(last.values("body")[:1]),
                                  last_role=Subquery(last.values("sender_role")[:1]),
                                  last_at=Subquery(last.values("created_at")[:1]))


def threads_of(user: User) -> QuerySet[Conversation]:
    """Every private thread of one person, latest activity first."""
    return (_with_last_message(_threads(user, user))
            .select_related("guest", "host_account__user", "host_account__organization", "listing", "trip", "booking")
            .order_by("-last_message_at", "-id"))


def private_thread(conversation_id) -> Conversation:
    """A guest and host thread by id, else 404. Support threads are read through their person."""
    conversation = (Conversation.objects.exclude(kind=ConversationKind.SUPPORT)
                    .select_related("guest", "host_account", "booking").filter(pk=conversation_id).first())
    if conversation is None:
        raise NotFoundError("Conversation not found.")
    return conversation


def record_view(*, admin: User, conversation: Conversation, ip: str | None) -> None:
    """Audit that an admin opened a private thread."""
    audit.record(actor=admin, action="CONVERSATION_VIEW", obj=conversation, ip=ip)


# ---------------------------------------------------------------------------
# Support threads (BLADUS and one person)
# ---------------------------------------------------------------------------
def support_thread(user: User) -> Conversation | None:
    """The thread between BLADUS and a person, or ``None`` before the first message."""
    return Conversation.objects.filter(kind=ConversationKind.SUPPORT, guest=user).order_by("created_at").first()


def _unread(messages: QuerySet) -> QuerySet:
    """Messages people wrote to BLADUS that no admin has read; keeps only support threads."""
    pointer = (ConversationParticipant.objects
               .filter(conversation=OuterRef("conversation"), role=ParticipantRole.STAFF,
                       last_read_message_id__isnull=False)
               .order_by("-last_read_message_id").values("last_read_message_id")[:1])
    floor = Coalesce(Subquery(pointer, output_field=UUIDField()), Value(ZERO_UUID, output_field=UUIDField()))
    return (messages.filter(conversation__kind=ConversationKind.SUPPORT, sender_role=SenderRole.GUEST,
                            deleted_at__isnull=True)
            .annotate(staff_pointer=floor).filter(id__gt=F("staff_pointer")))


def unread_total() -> int:
    """How many messages wait for an answer from BLADUS (badge of the Messages link)."""
    return _unread(Message.objects.all()).count()


def contacts(q: str = "") -> QuerySet[User]:
    """Everyone BLADUS can write to: running support threads first, then the newest accounts."""
    thread = Conversation.objects.filter(kind=ConversationKind.SUPPORT, guest=OuterRef("pk"))
    last = (Message.objects.filter(conversation__kind=ConversationKind.SUPPORT, conversation__guest=OuterRef("pk"),
                                   deleted_at__isnull=True).order_by("-id"))
    unread = (_unread(Message.objects.filter(conversation__guest=OuterRef("pk"))).order_by()
              .annotate(one=Value(1)).values("one").annotate(n=Count("pk")).values("n"))
    return (_people(q).annotate(last_activity_at=Subquery(thread.values("last_message_at")[:1]),
                                last_body=Subquery(last.values("body")[:1]),
                                last_role=Subquery(last.values("sender_role")[:1]),
                                unread=Coalesce(Subquery(unread), 0))
            .order_by(F("last_activity_at").desc(nulls_last=True), "-date_joined", "-id"))


@transaction.atomic
def write_to(*, admin: User, user_id, body: str, client_message_id: str | None = None,
             ip: str | None = None) -> Message:
    """
    Send a message from BLADUS to a person, opening their support thread the first time. Audited without the text.

    422 ``user_deleted`` for a deleted account. A retry with the same
    ``client_message_id`` returns the first message.
    """
    user = person(user_id)
    if user.deleted_at is not None:
        raise DomainError("This account was deleted.", code="user_deleted", status_code=422)
    User.objects.select_for_update().get(pk=user.pk)  # two admins writing first at once share one thread
    conversation = support_thread(user)
    if conversation is None:
        now = timezone.now()
        conversation = Conversation.objects.create(kind=ConversationKind.SUPPORT, guest=user, created_at=now,
                                                   last_message_at=now)
    message, created = services.send_message(user=admin, conversation=conversation, role=ParticipantRole.STAFF,
                                             body=body, client_message_id=client_message_id)
    if created:
        audit.record(actor=admin, action="SUPPORT_MESSAGE_SEND", obj=user, ip=ip,
                     after={"conversation": str(conversation.pk)})
    return message


def mark_read(*, admin: User, conversation: Conversation, message_id: uuid.UUID) -> None:
    """Move the admin's read pointer forward; the thread is then read for the whole team."""
    services.move_pointer(services.participant(conversation, admin, ParticipantRole.STAFF), message_id)


# ---------------------------------------------------------------------------
# Bodies
# ---------------------------------------------------------------------------
def person_bodies(users: list[User]) -> list[dict]:
    """The people of one page, with who hosts looked up in one go."""
    facts = extensions.admin_user_facts([user.pk for user in users])
    return [{
        "id": str(user.pk), "name": full_name(user), "email": user.email, "phone": user.phone_e164,
        "avatar_url": user.avatar_url or None, "status": user.status,
        "is_host": bool(facts.get(user.pk, {}).get("is_host")), "last_activity_at": user.last_activity_at,
    } for user in users]


def _person_party(user: User | None) -> dict:
    """One side of a thread; no name and no id when the account is gone."""
    return {"name": full_name(user) if user else "", "avatar_url": (user.avatar_url or None) if user else None,
            "user_id": str(user.pk) if user else None, "is_organization": False}


def thread_body(conversation: Conversation, profile: User) -> dict:
    """One private thread seen from ``profile``: the other side, the subject and the newest message."""
    account = conversation.host_account
    if conversation.guest_id != profile.pk:
        side, other = "guest", _person_party(conversation.guest)
    elif account and account.organization_id:
        side, other = "host", {"name": account.organization.display_name, "avatar_url": None, "user_id": None,
                               "is_organization": True}
    else:
        side, other = "host", _person_party(account.user if account else None)
    booking, listing, trip = conversation.booking, conversation.listing, conversation.trip
    return {
        "id": str(conversation.pk), "profile_side": "host" if side == "guest" else "guest", "other": other,
        "title": booking.title if booking else listing.title if listing else trip.title if trip else "",
        "booking_reference": booking.reference if booking else None,
        "flagged": conversation.flagged_at is not None,
        "last_message": {"preview": (conversation.last_body or "")[:PREVIEW_LENGTH], "created_at": conversation.last_at,
                         "side": conversation.last_role},
    }


def message_body(message: Message, *, unlocked: bool = True) -> dict:
    """One message with its original text; ``hidden_from_other`` when the other side sees the contact details masked."""
    return {
        "id": str(message.pk), "side": message.sender_role,
        "sender_name": full_name(message.sender) if message.sender else "",
        "body": message.body, "hidden_from_other": message.contains_contact_info and not unlocked,
        "created_at": message.created_at,
    }
