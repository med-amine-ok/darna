"""
Host facts of the public profile (``GET /users/{id}``, getPublicUser).

``accounts`` (layer L2) declares ``host_rating_avg``, ``host_review_count``,
``identity_verified`` and ``organizations`` on the public profile but cannot
read host accounts or reviews, and nothing filled them: every profile showed
no rating and no organisation. Reviews (L5) may read ``hosts`` and owns the
rating, so it registers this provider from ``ReviewsConfig.ready``.

Only public facts: rating caches, approval badge, organisation names and
slugs (organisation pages are public already).
"""

from apps.hosts.models import HostAccount, Membership


def public_host_facts(user) -> dict:
    """``{host_rating_avg, host_review_count, identity_verified, organizations}`` for one person."""
    facts: dict = {}
    solo = HostAccount.objects.alive().filter(user=user).first()
    if solo is not None:
        facts["host_rating_avg"] = float(solo.rating_avg) if solo.rating_avg is not None else None
        facts["host_review_count"] = solo.review_count
        facts["identity_verified"] = solo.is_approved
    memberships = (Membership.objects.filter(user=user, is_active=True, organization__deleted_at__isnull=True)
                   .select_related("organization", "organization__host_account").order_by("joined_at"))
    organizations = []
    for membership in memberships:
        org = membership.organization
        account = getattr(org, "host_account", None)
        # Organisations whose host account is not approved have no public page (BR-SRC-01).
        if account is None or account.deleted_at is not None or not account.is_approved:
            continue
        organizations.append({"slug": org.slug, "display_name": org.display_name, "role": membership.role,
                              "business_category": org.business_category})
    facts["organizations"] = organizations
    return facts


def connect() -> None:
    """Register the provider with accounts."""
    from apps.accounts.extensions import register_public_profile_facts

    register_public_profile_facts(public_host_facts)
