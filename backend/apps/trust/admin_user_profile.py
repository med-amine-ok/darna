"""
Full profile of one user for BLADUS staff (``GET /admin/users/{user_id}/profile``).

``accounts`` (layer L2) answers ``GET /admin/users/{id}`` with the user row
only; it may not read host accounts, listings, bookings, reviews, the
ledger or moderation cases. ``trust`` is the oversight layer (L6) and may
read all of them, so the aggregated read model lives here.

Access: an active admin with ``users.view``. Each section that needs its
own permission (``hosts.view`` for verification documents, ``bookings.view``
for bookings, ``wallets.view`` for wallets, ``audit.view`` for the activity
log) is ``null`` when the caller lacks it, so the page shows what the staff
member may see and nothing more (BR-STF-01). Nothing here is written, so
reading a profile is not audited.
"""

from django.db.models import Count, Q, Sum
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts import selectors as account_selectors
from apps.accounts.models import SocialAccount
from apps.accounts.permissions import IsAdmin
from apps.audit.models import AuditEvent
from apps.bookings.models import Booking, BookingStatus
from apps.catalog.models import Listing
from apps.core.errors import NotFoundError
from apps.core.money import money_dict
from apps.hosts.models import HostAccount, HostDocument, Membership
from apps.ledger import selectors as ledger_selectors
from apps.reviews.models import Review

from .models import CaseStatus, ModerationCase, SubjectType

RECENT = 10  # rows per list section; counts give the totals
SPENT_STATUSES = (BookingStatus.CONFIRMED, BookingStatus.COMPLETED)


def _iso(value):
    """ISO text of a date or datetime, or ``None``."""
    return value.isoformat() if value else None


def _host_accounts(user) -> list[tuple[HostAccount, Membership | None]]:
    """Every host account of the user, deleted ones included: own solo account and organisation memberships."""
    rows: list[tuple[HostAccount, Membership | None]] = []
    solo = HostAccount.objects.filter(user=user).select_related("organization", "user").first()
    if solo is not None:
        rows.append((solo, None))
    memberships = (Membership.objects.filter(user=user).select_related("organization", "organization__host_account")
                   .order_by("-is_active", "joined_at"))
    for membership in memberships:
        account = getattr(membership.organization, "host_account", None)
        if account is not None:
            rows.append((account, membership))
    return rows


def _booking_row(booking: Booking, *, side: str) -> dict:
    """One booking line (the other side named, never their contact details)."""
    return {
        "id": str(booking.id), "reference": booking.reference, "title": booking.title, "status": booking.status,
        "check_in": _iso(booking.check_in), "check_out": _iso(booking.check_out), "guests": booking.guests,
        "total": money_dict(booking.total_minor, booking.currency), "created_at": _iso(booking.created_at),
        "listing_id": str(booking.listing_id) if booking.listing_id else None,
        "counterpart": (
            {"id": str(booking.host_account_id), "display_name": booking.host_account.display_name, "kind": "host"}
            if side == "guest" else
            {"id": str(booking.guest_id) if booking.guest_id else None,
             "display_name": booking.guest.display_name if booking.guest_id else "", "kind": "guest"}
        ),
    }


def _review_row(review: Review) -> dict:
    """One review line."""
    return {
        "id": str(review.id), "author_role": review.author_role, "rating": review.rating_overall,
        "comment": review.comment[:280], "status": review.status, "submitted_at": _iso(review.submitted_at),
        "listing_id": str(review.listing_id) if review.listing_id else None,
        "host_account_id": str(review.host_account_id),
        "author": {"id": str(review.author_id), "display_name": review.author.display_name},
    }


def build_profile(user, permissions: set[str]) -> dict:
    """Every section of the admin profile of ``user`` the caller may see (``permissions``: staff codes)."""
    accounts = _host_accounts(user)
    account_ids = [account.id for account, _ in accounts]
    commune = user.home_commune
    wilaya = commune.wilaya if commune else None

    identity = {
        "id": str(user.id), "display_name": user.display_name, "first_name": user.first_name_latin,
        "last_name": user.last_name_latin, "full_name_ar": user.full_name_ar, "handle": user.handle or None,
        "avatar_url": user.avatar_url or None, "bio": user.bio, "spoken_languages": user.spoken_languages or [],
        "preferred_locale": user.preferred_locale, "date_of_birth": _iso(user.date_of_birth),
        "date_joined": _iso(user.date_joined), "last_login_at": _iso(user.last_login),
        "profile_completed_at": _iso(user.profile_completed_at),
    }
    contact = {
        "email": user.email, "email_verified": user.email_verified_at is not None,
        "email_verified_at": _iso(user.email_verified_at), "phone_e164": user.phone_e164,
        "phone_verified": user.phone_verified, "phone_verified_at": _iso(user.phone_verified_at),
        "address_line": user.address_line or None,
        "commune": {"id": commune.id, "name_fr": commune.name_fr, "name_ar": commune.name_ar} if commune else None,
        "wilaya": ({"code": wilaya.code, "name_en": wilaya.name_en, "name_fr": wilaya.name_fr,
                    "name_ar": wilaya.name_ar} if wilaya else None),
        "social_accounts": [
            {"provider": row.provider, "email": row.email or None, "last_login_at": _iso(row.last_login_at)}
            for row in SocialAccount.objects.filter(user=user).order_by("provider")
        ],
    }
    account_status = {
        "status": user.status, "deleted_at": _iso(user.deleted_at), "anonymised_at": _iso(user.anonymised_at),
        "is_staff": user.is_staff,
    }

    host_accounts = []
    for account, membership in accounts:
        org = account.organization if account.organization_id else None
        host_accounts.append({
            "id": str(account.id), "kind": account.kind, "host_type": account.host_type,
            "display_name": account.display_name, "verification_status": account.verification_status,
            "is_approved": account.is_approved, "approved_at": _iso(account.approved_at),
            "submitted_at": _iso(account.submitted_at), "deleted_at": _iso(account.deleted_at),
            "rating_avg": float(account.rating_avg) if account.rating_avg is not None else None,
            "review_count": account.review_count,
            "organization": ({"id": str(org.id), "slug": org.slug, "display_name": org.display_name,
                              "business_category": org.business_category} if org else None),
            "membership": ({"role": membership.role, "is_active": membership.is_active,
                            "joined_at": _iso(membership.joined_at), "removed_at": _iso(membership.removed_at)}
                           if membership else None),
        })

    guest_bookings = Booking.objects.filter(guest=user).select_related("host_account", "host_account__user",
                                                                       "host_account__organization")
    guest_totals = guest_bookings.aggregate(
        count=Count("id"), spent=Sum("total_minor", filter=Q(status__in=SPENT_STATUSES)))
    roles = {
        "guest": guest_totals["count"] > 0,
        "host": any(m is None and a.deleted_at is None for a, m in accounts),
        "organization_member": any(m is not None and m.is_active for _, m in accounts),
        "staff": user.is_staff,
    }

    verification = None
    if "hosts.view" in permissions:
        documents = (HostDocument.objects.alive().filter(host_account_id__in=account_ids)
                     .order_by("-created_at"))
        verification = {
            "email_verified": contact["email_verified"], "phone_verified": contact["phone_verified"],
            "documents": [
                {"id": str(doc.id), "host_account_id": str(doc.host_account_id), "doc_type": doc.doc_type,
                 "status": doc.status, "file_url": doc.file_url, "rejection_reason": doc.rejection_reason or None,
                 "created_at": _iso(doc.created_at), "reviewed_at": _iso(doc.reviewed_at)}
                for doc in documents[:50]
            ],
        }

    listings_qs = Listing.objects.filter(host_account_id__in=account_ids).order_by("-created_at")
    listings = {
        "count": listings_qs.count(),
        "results": [
            {"id": str(row.id), "title": row.title, "status": row.status, "vertical": row.vertical,
             "host_account_id": str(row.host_account_id), "created_at": _iso(row.created_at),
             "deleted_at": _iso(row.deleted_at)}
            for row in listings_qs[:RECENT]
        ],
    }

    bookings = None
    if "bookings.view" in permissions:
        host_bookings = (Booking.objects.filter(host_account_id__in=account_ids)
                         .select_related("guest", "host_account", "host_account__user", "host_account__organization"))
        host_totals = host_bookings.aggregate(
            count=Count("id"), earned=Sum("total_minor", filter=Q(status__in=SPENT_STATUSES)))
        bookings = {
            "as_guest": {
                "count": guest_totals["count"], "total_spent": money_dict(guest_totals["spent"] or 0),
                "results": [_booking_row(b, side="guest") for b in guest_bookings.order_by("-created_at")[:RECENT]],
            },
            "as_host": {
                "count": host_totals["count"], "total_booked": money_dict(host_totals["earned"] or 0),
                "results": [_booking_row(b, side="host") for b in host_bookings.order_by("-created_at")[:RECENT]],
            },
        }

    written = Review.objects.filter(author=user).select_related("author").order_by("-submitted_at")
    received = Review.objects.filter(host_account_id__in=account_ids).select_related("author").order_by("-submitted_at")
    reviews = {
        "written_count": written.count(),
        "received_count": received.count(),
        "written": [_review_row(r) for r in written[:RECENT]],
        "received": [_review_row(r) for r in received[:RECENT]],
    }

    wallets = None
    if "wallets.view" in permissions:
        wallets = []
        for account_id in account_ids:
            row = ledger_selectors.wallet(account_id)
            if row is None:
                continue
            wallets.append({
                "host_account_id": str(row.id), "display_name": row.display_name,
                "balance": money_dict(row.balance_minor), "floor": money_dict(row.floor_minor),
                "state": row.wallet_state, "total_topups": money_dict(row.total_topups_minor),
                "total_commission": money_dict(row.total_commission_minor), "last_entry_at": _iso(row.last_entry_at),
            })

    cases = ModerationCase.objects.filter(
        Q(subject_type=SubjectType.USER, subject_id=user.id) | Q(host_account_id__in=account_ids)
    ).order_by("-submitted_at")
    moderation = {
        "open_count": cases.exclude(status=CaseStatus.RESOLVED).count(),
        "results": [
            {"id": str(c.id), "kind": c.kind, "status": c.status, "priority": c.priority,
             "subject_type": c.subject_type, "subject_title": c.subject_title, "submitted_at": _iso(c.submitted_at),
             "outcome": c.outcome or None}
            for c in cases[:RECENT]
        ],
    }

    activity = None
    if "audit.view" in permissions:
        events = (AuditEvent.objects.filter(
            Q(object_type="user", object_id=str(user.id)) | Q(actor=user)
            | Q(object_type="hostaccount", object_id__in=[str(i) for i in account_ids])
        ).select_related("actor").order_by("-occurred_at")[:20])
        activity = [
            {"id": event.pk, "occurred_at": _iso(event.occurred_at), "action": event.action,
             "actor_kind": event.actor_kind,
             "actor": {"id": str(event.actor_id), "display_name": event.actor.display_name} if event.actor_id else None,
             "object_type": event.object_type, "object_id": event.object_id, "note": event.note or None}
            for event in events
        ]

    return {
        "identity": identity, "contact": contact, "account": account_status, "roles": roles,
        "host_accounts": host_accounts, "verification": verification, "listings": listings,
        "bookings": bookings, "reviews": reviews, "wallets": wallets, "moderation": moderation,
        "activity": activity,
    }


class AdminUserProfileSerializer(serializers.Serializer):
    """Shape of ``GET /admin/users/{id}/profile`` (sections are ``null`` without their permission)."""

    identity = serializers.DictField()
    contact = serializers.DictField()
    account = serializers.DictField()
    roles = serializers.DictField()
    host_accounts = serializers.ListField(child=serializers.DictField())
    verification = serializers.DictField(allow_null=True)
    listings = serializers.DictField()
    bookings = serializers.DictField(allow_null=True)
    reviews = serializers.DictField()
    wallets = serializers.ListField(child=serializers.DictField(), allow_null=True)
    moderation = serializers.DictField()
    activity = serializers.ListField(child=serializers.DictField(), allow_null=True)


class AdminUserProfileView(APIView):
    """``GET /admin/users/{user_id}/profile``: everything staff need about one person, on one page."""

    permission_classes = [IsAdmin]
    staff_permission = "users.view"
    serializer_class = AdminUserProfileSerializer

    @extend_schema(responses={200: AdminUserProfileSerializer, 404: OpenApiResponse(description="Unknown user.")},
                   tags=["admin"])
    def get(self, request, user_id):
        """Deleted users included (the profile still explains what happened); staff are under /admin/staff (404)."""
        user = account_selectors.admin_user(user_id)
        if user is None:
            raise NotFoundError("User not found.")
        permissions = account_selectors.staff_permission_codes(request.user)
        return Response(build_profile(user, permissions))
