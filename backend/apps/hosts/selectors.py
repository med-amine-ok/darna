"""Read-only queries of the hosts app (no writes here)."""

import uuid

from django.apps import apps
from django.db.models import Case, F, OuterRef, Prefetch, Q, QuerySet, Subquery, When

from .models import (
    HostAccount,
    HostDocument,
    Invitation,
    Membership,
    MembershipRole,
    Organization,
    VerificationStatus,
)


def user_is_host(user) -> bool:
    """True when the user has a solo host account or an active membership."""
    if not user or not user.is_authenticated:
        return False
    return (
        HostAccount.objects.alive().filter(user=user).exists()
        or Membership.objects.filter(user=user, is_active=True).exists()
    )


def host_accounts_for(user) -> list[tuple[HostAccount, Membership | None]]:
    """
    Every workspace the user can act for (workspace switcher, ORG-02).

    Returns ``(host_account, membership)`` pairs; ``membership`` is ``None``
    for the user's own solo host account.
    """
    result: list[tuple[HostAccount, Membership | None]] = []
    solo = HostAccount.objects.alive().filter(user=user).first()
    if solo:
        result.append((solo, None))
    memberships = (
        Membership.objects.filter(user=user, is_active=True, organization__deleted_at__isnull=True)
        .select_related("organization", "organization__host_account")
        .order_by("joined_at")
    )
    for membership in memberships:
        account = getattr(membership.organization, "host_account", None)
        if account and account.deleted_at is None:
            result.append((account, membership))
    return result


def public_organization(slug: str) -> Organization | None:
    """
    An organisation visitors may see, by slug, or ``None``.

    Only organisations that are not deleted and whose host account is
    approved (BR-SRC-01: unapproved or suspended hosts are hidden). When
    no slug matches and ``slug`` is a UUID, the organisation id or its host
    account id is also accepted (links built from ids keep working).
    """
    visible = (
        Organization.objects.alive()
        .select_related("host_account", "commune", "commune__wilaya")
        .filter(host_account__verification_status=VerificationStatus.APPROVED,
                host_account__deleted_at__isnull=True)
    )
    org = visible.filter(slug=slug).first()
    if org is not None:
        return org
    try:
        key = uuid.UUID(str(slug))
    except ValueError:
        return None
    return visible.filter(Q(id=key) | Q(host_account__id=key)).first()


def members_of(org: Organization) -> QuerySet[Membership]:
    """Active team members of an organisation, owner first then by join date."""
    return (
        Membership.objects.filter(organization=org, is_active=True)
        .select_related("user")
        .order_by(Case(When(role=MembershipRole.OWNER, then=0), default=1), "joined_at")
    )


def invitations_of(org: Organization) -> QuerySet[Invitation]:
    """Every invitation of an organisation, newest first."""
    return Invitation.objects.filter(organization=org).order_by("-created_at")


def documents_of(account: HostAccount) -> QuerySet[HostDocument]:
    """Verification documents of a host account that were not withdrawn, newest first."""
    return HostDocument.objects.alive().filter(host_account=account).order_by("-created_at")


def with_owner(accounts: QuerySet[HostAccount]) -> QuerySet[HostAccount]:
    """
    Prefetch the active owner membership (and its user) of organisation accounts.

    One query for the whole page instead of two per row; read it with
    ``account.organization.owner_memberships`` (a list, empty when none).
    """
    return accounts.prefetch_related(owner_prefetch("organization"))


def owner_prefetch(organization_path: str) -> Prefetch:
    """``Prefetch`` of the active owner (with user) of the organisation at ``organization_path``, as ``owner_memberships``."""
    owners = Membership.objects.filter(role=MembershipRole.OWNER, is_active=True).select_related("user")
    return Prefetch(f"{organization_path}__memberships", queryset=owners, to_attr="owner_memberships")


def _admin_accounts() -> QuerySet[HostAccount]:
    """
    Host accounts with what each admin row reads: owner, user and organisation,
    their communes, and the wilaya of the first listing (``first_listing_wilaya``),
    so ``wilaya_code`` costs no query per row.
    """
    # Reverse relation of catalog.Listing, looked up by name: hosts sits below catalog.
    listing_model = apps.get_model("catalog", "Listing")
    first_listing_wilaya = (
        listing_model.objects.filter(host_account=OuterRef("pk"), commune__isnull=False)
        .order_by("created_at").values("commune__wilaya_id")[:1]
    )
    return with_owner(
        HostAccount.objects.alive()
        .select_related("user", "organization", "organization__commune", "user__home_commune")
        .annotate(first_listing_wilaya=Subquery(first_listing_wilaya))
    )


def admin_host_accounts(*, verification_status: str = "", host_type: str = "") -> QuerySet[HostAccount]:
    """
    Host accounts for the admin list, newest submissions first.

    ``host_type`` is ``individual``, ``agency``, ``hotel`` or ``hostel``.
    """
    accounts = _admin_accounts()
    if verification_status:
        accounts = accounts.filter(verification_status=verification_status)
    if host_type == "individual":
        accounts = accounts.filter(kind="individual")
    elif host_type:
        accounts = accounts.filter(organization__business_category=host_type)
    return accounts.order_by(F("submitted_at").desc(nulls_last=True), "-created_at")


def admin_host_account(host_account_id) -> HostAccount | None:
    """One host account (not deleted) for the admin detail page, or ``None``."""
    return _admin_accounts().filter(pk=host_account_id).first()


def public_organizations(*, business_category: str = "") -> QuerySet[Organization]:
    """
    Organisations of the public directory and sitemap (ORG-07, BR-SRC-01).

    Same visibility as :func:`public_organization`: not deleted, host
    approved. Ordered by id (UUIDv7, so by creation) for stable cursor pages.
    """
    orgs = (
        Organization.objects.alive()
        .select_related("host_account", "commune", "commune__wilaya")
        .filter(host_account__verification_status=VerificationStatus.APPROVED, host_account__deleted_at__isnull=True)
    )
    if business_category:
        orgs = orgs.filter(business_category=business_category)
    return orgs.order_by("id")


def admin_host_account_any(host_account_id) -> HostAccount | None:
    """One host account for an admin answer, deleted or not, or ``None``."""
    return HostAccount.objects.select_related("user", "organization").filter(pk=host_account_id).first()
