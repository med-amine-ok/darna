"""
Input and output shapes of the hosts API.

Private shapes (the host's own workspace, the admin views) and the public
organisation profile are kept apart on purpose: the public one never
carries legal numbers or contact details (BR-ORG-06, privacy).
"""

from django.utils import timezone
from rest_framework import serializers

from apps.core.validation import StrictFieldsMixin

from apps.accounts.models import phone_validator
from apps.config.services import commission_rate_bp, credit_limit_minor
from apps.core.money import money_dict
from apps.geo.models import Commune

from .models import (
    HOST_ALLOWED_OFFERS,
    ROLE_PERMISSIONS,
    ALL_HOST_PERMISSIONS,
    REQUIRED_DOCUMENTS,
    ApprovalMode,
    BusinessCategory,
    DocumentStatus,
    DocumentType,
    HostAccount,
    HostDocument,
    HostIdentity,
    IdentityDocumentType,
    IntegrationSyncLog,
    Invitation,
    InvitationStatus,
    Membership,
    MembershipRole,
    OnboardingDraft,
    Organization,
    PayoutAccount,
    PayoutAccountKind,
    PropertyIntegration,
    VerificationStatus,
)

# Roles a person can be invited to or moved to (owner only by transfer, BR-ORG-04).
ASSIGNABLE_ROLES = [role for role in MembershipRole.values if role != MembershipRole.OWNER]
# Organisation fields a host may write (create and edit); the rest is managed by BLADUS.
ORGANIZATION_WRITABLE_FIELDS = [
    "display_name", "legal_name", "description", "source_language", "business_email", "business_phone_e164",
    "commune", "address_line", "rc_number", "nif", "nis", "tourism_licence_number", "star_rating",
    "check_in_time", "check_out_time", "policies",
]


# ---------------------------------------------------------------------------
# Workspaces and the active host account
# ---------------------------------------------------------------------------
def workspace_data(account: HostAccount, membership: Membership | None, active_id=None) -> dict:
    """
    One entry of the workspace switcher (ORG-02).

    ``role`` is ``None`` for the user's own solo host account, which holds
    every permission (BR-ORG-05). ``is_active`` tells which workspace the
    session currently acts for.
    """
    permissions = membership.permissions if membership else ALL_HOST_PERMISSIONS
    org = account.organization
    return {
        "host_account_id": str(account.id),
        "kind": account.kind,
        "host_type": account.host_type,
        "organization_id": str(org.id) if org else None,
        "organization_slug": org.slug if org else None,
        "display_name": account.display_name,
        "role": membership.role if membership else None,
        "verification_status": account.verification_status,
        "is_active": active_id is not None and account.id == active_id,
        "permissions": sorted(permissions),
        "allowed_verticals": sorted(HOST_ALLOWED_OFFERS.get(account.host_type, set())),  # DEC-014
        "can_create_trips": account.may_offer("trip"),
    }


def required_documents_data(account: HostAccount) -> list[dict]:
    """
    For each required document type (table 3a), the best status reached so far.

    ``approved`` beats ``pending`` beats ``rejected``; ``missing`` when nothing was sent.
    """
    rank = {DocumentStatus.APPROVED: 3, DocumentStatus.PENDING: 2, DocumentStatus.REJECTED: 1}
    best: dict[str, str] = {}
    for doc in HostDocument.objects.alive().filter(host_account=account).only("doc_type", "status"):
        if rank[doc.status] > rank.get(best.get(doc.doc_type), 0):
            best[doc.doc_type] = doc.status
    return [
        {"doc_type": str(doc_type), "status": best.get(doc_type, "missing")}
        for doc_type in sorted(REQUIRED_DOCUMENTS.get(account.host_type, set()))
    ]


def host_account_data(account: HostAccount, membership: Membership | None, active_id=None) -> dict:
    """``GET /host/account``: the workspace entry plus settings, commission and document checklist."""
    return {
        **workspace_data(account, membership, active_id),
        "default_approval_mode": account.default_approval_mode,
        "commission_rate_bp": commission_rate_bp(account),
        "submitted_at": account.submitted_at,
        "approved_at": account.approved_at,
        "verification_note": account.verification_note,
        "required_documents": required_documents_data(account),
    }


class WorkspaceSerializer(serializers.Serializer):
    """
    OpenAPI shape of one workspace entry (``workspace_data``).

    Documentation only: the views build the dict with ``workspace_data`` and
    this class tells Swagger what it contains.
    """

    host_account_id = serializers.UUIDField()
    kind = serializers.CharField()
    host_type = serializers.CharField(allow_null=True)
    organization_id = serializers.UUIDField(allow_null=True)
    organization_slug = serializers.CharField(allow_null=True)
    display_name = serializers.CharField()
    role = serializers.CharField(allow_null=True, help_text="Null for the user's own solo host account.")
    verification_status = serializers.CharField()
    is_active = serializers.BooleanField()
    permissions = serializers.ListField(child=serializers.CharField())
    allowed_verticals = serializers.ListField(child=serializers.CharField())
    can_create_trips = serializers.BooleanField()


class WorkspaceSwitchSerializer(serializers.Serializer):
    """Body of ``PUT /me/workspaces/active``."""

    host_account_id = serializers.UUIDField()


class HostAccountUpdateSerializer(serializers.Serializer):
    """Body of ``PATCH /host/account``: only the default booking approval mode can change here."""

    default_approval_mode = serializers.ChoiceField(choices=ApprovalMode.choices)


# ---------------------------------------------------------------------------
# Organisations
# ---------------------------------------------------------------------------
class OrganizationWriteSerializer(serializers.ModelSerializer):
    """
    Body of ``PATCH /host/organization`` (every field optional).

    ``business_category`` and ``slug`` are not accepted: the category never
    changes (BR-ORG-02) and the slug is generated by BLADUS.
    """

    commune = serializers.PrimaryKeyRelatedField(queryset=Commune.objects.all(), required=False, allow_null=True)
    business_phone_e164 = serializers.CharField(
        required=False, allow_blank=True, max_length=16, validators=[phone_validator]
    )

    logo_media_id = serializers.UUIDField(
        required=False, allow_null=True,
        help_text="Logo: id of a ready upload with purpose logo; null removes the logo.",
    )

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = Organization
        fields = [*ORGANIZATION_WRITABLE_FIELDS, "logo_media_id"]
        extra_kwargs = {"star_rating": {"min_value": 1, "max_value": 5}}

    def validate(self, attrs):
        """Refuse a change of business category explicitly, instead of silently ignoring it (BR-ORG-02)."""
        if "business_category" in self.initial_data:
            raise serializers.ValidationError({"business_category": ["The business category cannot change."]})
        return attrs


class OrganizationSerializer(serializers.ModelSerializer):
    """The organisation as its own team sees it (legal numbers and contact included)."""

    host_account_id = serializers.UUIDField(source="host_account.id", read_only=True)
    verification_status = serializers.CharField(source="host_account.verification_status", read_only=True)

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = Organization
        fields = ["id", "host_account_id", "slug", "business_category", "verification_status",
                  *ORGANIZATION_WRITABLE_FIELDS, "logo_url", "created_at", "updated_at"]
        read_only_fields = fields


class PublicOrganizationSerializer(serializers.ModelSerializer):
    """
    ``GET /organizations/{slug}``: what any visitor may see.

    Never legal name or numbers (RC, NIF, NIS, licence), business email,
    phone or street address.
    """

    host_account_id = serializers.UUIDField(source="host_account.id", read_only=True)
    verified = serializers.SerializerMethodField()
    rating_avg = serializers.DecimalField(source="host_account.rating_avg", max_digits=3, decimal_places=2,
                                          read_only=True, coerce_to_string=False)
    review_count = serializers.IntegerField(source="host_account.review_count", read_only=True)
    commune = serializers.SerializerMethodField()
    member_since = serializers.SerializerMethodField()

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = Organization
        fields = [
            "id", "host_account_id", "slug", "display_name", "business_category", "description",
            "source_language", "commune", "star_rating", "check_in_time", "check_out_time", "policies",
            "logo_url", "verified", "rating_avg", "review_count", "member_since",
        ]
        read_only_fields = fields

    def get_verified(self, org: Organization) -> bool:
        """True when BLADUS approved the host (always true here: only approved ones are public)."""
        return org.host_account.verification_status == VerificationStatus.APPROVED

    def get_commune(self, org: Organization) -> dict | None:
        """Town and wilaya only, never the street address."""
        if org.commune_id is None:
            return None
        return {"id": org.commune_id, "name": org.commune.name_fr, "wilaya_code": org.commune.wilaya_id,
                "wilaya_name": org.commune.wilaya.name_fr}

    def get_member_since(self, org: Organization) -> int:
        """Year the organisation joined BLADUS."""
        return org.created_at.year


# ---------------------------------------------------------------------------
# Team
# ---------------------------------------------------------------------------
class MemberSerializer(serializers.ModelSerializer):
    """A team member: public name, role and what the role allows (BR-ORG-05)."""

    user = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = Membership
        fields = ["id", "user", "role", "permissions", "joined_at"]
        read_only_fields = fields

    def get_user(self, member: Membership) -> dict:
        """User id and display name (no email or phone in team lists)."""
        return {"id": str(member.user_id), "display_name": member.user.display_name}

    def get_permissions(self, member: Membership) -> list[str]:
        """Permission codes of the member's role, sorted."""
        return sorted(ROLE_PERMISSIONS.get(member.role, set()))


class MemberUpdateSerializer(serializers.Serializer):
    """Body of ``PATCH /host/organization/members/{id}``."""

    role = serializers.ChoiceField(choices=ASSIGNABLE_ROLES)


class OwnershipTransferSerializer(serializers.Serializer):
    """Body of ``POST /host/organization/transfer-ownership``: the membership of the new owner."""

    membership_id = serializers.UUIDField()


class InvitationSerializer(serializers.ModelSerializer):
    """An invitation as the team sees it. The token is never shown again after creation."""

    phone = serializers.CharField(source="phone_e164", read_only=True)
    status = serializers.SerializerMethodField()

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = Invitation
        fields = ["id", "email", "phone", "role", "status", "expires_at", "created_at", "accepted_at"]
        read_only_fields = fields

    def get_status(self, invitation: Invitation) -> str:
        """``expired`` as soon as the date passed, even before any job updates the row (BR-ORG-03)."""
        if invitation.status == InvitationStatus.PENDING and invitation.expires_at <= timezone.now():
            return InvitationStatus.EXPIRED
        return invitation.status


class InvitationCreatedSerializer(InvitationSerializer):
    """Answer of ``POST /host/organization/invitations``: the invitation plus its raw token, shown once."""

    token = serializers.CharField(read_only=True)

    class Meta(InvitationSerializer.Meta):
        """Same fields as the invitation, plus the token."""
        fields = [*InvitationSerializer.Meta.fields, "token"]
        read_only_fields = fields


class InvitationCreateSerializer(serializers.Serializer):
    """Body of ``POST /host/organization/invitations``: one email or one phone, one role (never owner)."""

    email = serializers.EmailField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_blank=True, validators=[phone_validator])
    role = serializers.ChoiceField(choices=ASSIGNABLE_ROLES)


class InvitationAcceptSerializer(serializers.Serializer):
    """Body of ``POST /invitations/accept``."""

    token = serializers.CharField(max_length=200)


# ---------------------------------------------------------------------------
# Documents and integrations
# ---------------------------------------------------------------------------
class HostDocumentSerializer(serializers.ModelSerializer):
    """A verification document with its review result."""

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = HostDocument
        fields = ["id", "doc_type", "media_id", "file_url", "status", "rejection_reason", "reviewed_at", "created_at"]
        read_only_fields = fields


class HostDocumentCreateSerializer(serializers.Serializer):
    """
    Body of ``POST /host/documents``: an uploaded file (``media_id``, purpose
    ``document``, private) or, for older clients, a link (``file_url``, https). One of the two.
    """

    doc_type = serializers.ChoiceField(choices=DocumentType.choices)
    media_id = serializers.UUIDField(required=False, allow_null=True)
    file_url = serializers.RegexField(r"^https://\S+$", max_length=500, required=False, allow_blank=True)

    def validate(self, attrs):
        """Exactly one of ``media_id`` and ``file_url``."""
        if bool(attrs.get("media_id")) == bool(attrs.get("file_url")):
            raise serializers.ValidationError({"media_id": ["Send either media_id or file_url."]})
        return attrs


class PropertyIntegrationSerializer(serializers.ModelSerializer):
    """
    A hotel system connection (DEC-017).

    ``credentials_encrypted`` is deliberately absent: secrets never leave the server.
    """

    has_credentials = serializers.SerializerMethodField()

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = PropertyIntegration
        fields = ["id", "kind", "system_name", "base_url", "status", "has_credentials",
                  "last_synced_at", "last_error", "created_at"]
        read_only_fields = fields

    def get_has_credentials(self, integration: PropertyIntegration) -> bool:
        """True when an access key is stored (the key itself is never returned)."""
        return integration.credentials_encrypted is not None


class PropertyIntegrationCreateSerializer(serializers.Serializer):
    """Body of ``POST /host/integrations``."""

    kind = serializers.ChoiceField(choices=["channel_manager", "pms", "ical", "csv_import"])
    system_name = serializers.CharField(max_length=60)
    base_url = serializers.CharField(max_length=255, required=False, allow_blank=True, allow_null=True)
    credentials = serializers.DictField(required=False, allow_null=True, write_only=True)


# ---------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------
class AdminHostAccountSerializer(serializers.ModelSerializer):
    """A host account in the admin list: who, which type, where it stands, which rate."""

    host_account_id = serializers.UUIDField(source="id", read_only=True)
    host_type = serializers.CharField(read_only=True)
    display_name = serializers.CharField(read_only=True)
    organization = serializers.SerializerMethodField()
    user = serializers.SerializerMethodField()
    owner = serializers.SerializerMethodField()
    owner_email = serializers.SerializerMethodField()
    owner_phone_e164 = serializers.SerializerMethodField()
    commission_rate_bp = serializers.SerializerMethodField()
    credit_limit = serializers.SerializerMethodField()
    rating_avg = serializers.DecimalField(max_digits=3, decimal_places=2, read_only=True, coerce_to_string=False)
    wilaya_code = serializers.SerializerMethodField()

    class Meta:
        """Model and fields this serializer reads or writes."""
        model = HostAccount
        fields = [
            "id", "host_account_id", "kind", "host_type", "display_name", "verification_status", "organization",
            "wilaya_code",
            "user", "owner", "owner_email", "owner_phone_e164", "default_approval_mode",
            "commission_rate_override_bp", "commission_rate_bp", "credit_limit_override_minor", "credit_limit",
            "rating_avg", "review_count", "submitted_at", "approved_at", "created_at", "deleted_at",
        ]
        read_only_fields = fields

    def _owner(self, account: HostAccount):
        """
        The solo host, or the active owner of the organisation (BR-ORG-04).

        Uses the ``owner_memberships`` prefetch of ``selectors.with_owner`` when
        present and remembers the answer on the row (three fields read it).
        """
        if account.user_id:
            return account.user
        if hasattr(account, "_owner_cache"):
            return account._owner_cache
        org = account.organization
        prefetched = getattr(org, "owner_memberships", None)
        if prefetched is not None:
            member = prefetched[0] if prefetched else None
        else:
            member = org.memberships.filter(role=MembershipRole.OWNER, is_active=True).select_related("user").first()
        account._owner_cache = member.user if member else None
        return account._owner_cache

    def get_wilaya_code(self, account: HostAccount) -> int | None:
        """
        Where the host is, for the admin wilaya filter: the organisation's commune,
        else the solo host's home commune, else the commune of its first listing.
        """
        commune = None
        if account.organization_id and account.organization.commune_id:
            commune = account.organization.commune
        elif account.user_id and account.user.home_commune_id:
            commune = account.user.home_commune
        if commune is not None:
            return commune.wilaya_id
        if hasattr(account, "first_listing_wilaya"):  # annotated by selectors.admin_host_accounts
            return account.first_listing_wilaya
        # Reverse relation of catalog.Listing (no import: hosts sits below catalog).
        first = account.listings.filter(commune__isnull=False).order_by("created_at").values_list(
            "commune__wilaya_id", flat=True).first()
        return first

    def get_owner(self, account: HostAccount) -> dict | None:
        """Owner as ``UserRef``: id and display name."""
        owner = self._owner(account)
        return {"id": str(owner.id), "display_name": owner.display_name} if owner else None

    def get_owner_email(self, account: HostAccount) -> str | None:
        """Owner's email (admins verify and contact the host)."""
        owner = self._owner(account)
        return owner.email if owner else None

    def get_owner_phone_e164(self, account: HostAccount) -> str | None:
        """Owner's phone number."""
        owner = self._owner(account)
        return owner.phone_e164 if owner else None

    def get_credit_limit(self, account: HostAccount) -> dict:
        """Credit floor applied to this host: its override or the platform default (BR-PAY-10)."""
        return money_dict(credit_limit_minor(account))

    def get_organization(self, account: HostAccount) -> dict | None:
        """Organisation identity and legal numbers (admins review them, BR-ORG-06)."""
        org = account.organization
        if org is None:
            return None
        return {
            "id": str(org.id), "slug": org.slug, "business_category": org.business_category,
            **{name: getattr(org, name) for name in Organization.LEGAL_FIELDS},
        }

    def get_user(self, account: HostAccount) -> dict | None:
        """The solo host's contact details (admins need them to verify the person)."""
        if account.user_id is None:
            return None
        return {"id": str(account.user_id), "email": account.user.email, "phone": account.user.phone_e164}

    def get_commission_rate_bp(self, account: HostAccount) -> int:
        """Rate actually applied: the override or the default of the host type (BR-PAY-06)."""
        return commission_rate_bp(account)


class AdminHostAccountDetailSerializer(AdminHostAccountSerializer):
    """One host account for review: everything in the list plus documents, checklist and identity."""

    documents = serializers.SerializerMethodField()
    required_documents = serializers.SerializerMethodField()
    identity = serializers.SerializerMethodField()

    class Meta(AdminHostAccountSerializer.Meta):
        """Model and fields this serializer reads or writes."""
        fields = [*AdminHostAccountSerializer.Meta.fields, "documents", "required_documents", "identity",
                  "verification_note"]
        read_only_fields = fields

    def get_identity(self, account: HostAccount) -> dict | None:
        """What a solo host declared in the application (``None`` for organisations or before any answer)."""
        identity = HostIdentity.objects.filter(host_account=account).select_related("commune__wilaya").first()
        return identity_data(identity) if identity else None

    def get_documents(self, account: HostAccount) -> list[dict]:
        """Every document not withdrawn, newest first."""
        docs = HostDocument.objects.alive().filter(host_account=account).order_by("-created_at")
        return HostDocumentSerializer(docs, many=True).data

    def get_required_documents(self, account: HostAccount) -> list[dict]:
        """Checklist of table 3a (BR-HST-03)."""
        return required_documents_data(account)


class ReasonSerializer(serializers.Serializer):
    """Body of admin decisions; the reason length rule is checked by the service (BR-HST-04)."""

    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000)


class CommissionOverrideSerializer(serializers.Serializer):
    """
    Body of ``PUT /admin/hosts/{id}/commission-override`` (BR-PAY-06).

    The reason length (10 characters) is checked by the service: 422 ``reason_required``.
    """

    rate_bp = serializers.IntegerField(min_value=0, max_value=10_000)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000)


class CreditLimitMoneySerializer(serializers.Serializer):
    """Money sent by a client: positive centimes and the currency (``MoneyInput`` of the plan)."""

    amount_minor = serializers.IntegerField(min_value=1)
    currency = serializers.CharField(max_length=3)


class CreditLimitSerializer(serializers.Serializer):
    """Body of ``PUT /admin/hosts/{id}/credit-limit-override`` (BR-PAY-10); reason checked by the service."""

    credit_limit = CreditLimitMoneySerializer()
    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000)


class DocumentSignedUrlSerializer(serializers.Serializer):
    """A short-lived link to a private file (BR-MED-02: 5 minutes for KYC documents)."""

    url = serializers.URLField()
    expires_at = serializers.DateTimeField()


# ---------------------------------------------------------------------------
# Hotel system sync runs (BR-HST-06)
# ---------------------------------------------------------------------------
class IntegrationSyncRunSerializer(serializers.ModelSerializer):
    """One sync run of a hotel system connection: what changed, or why it failed."""

    error = serializers.SerializerMethodField()

    class Meta:
        """Model and fields this serializer reads."""
        model = IntegrationSyncLog
        fields = ["id", "started_at", "finished_at", "status", "rooms_changed", "nights_changed",
                  "services_changed", "error"]
        read_only_fields = fields

    def get_error(self, run: IntegrationSyncLog) -> str | None:
        """The failure message, or ``None`` when the run went well."""
        return run.error or None


# ---------------------------------------------------------------------------
# Payout and refund accounts (BR-PAY-09)
# ---------------------------------------------------------------------------
class PayoutAccountSerializer(serializers.ModelSerializer):
    """A payout account as the host sees it: never the full number, only its last 4 digits."""

    class Meta:
        """Model and fields this serializer reads."""
        model = PayoutAccount
        fields = ["id", "kind", "holder_name", "number_last4", "is_default", "hold_until", "created_at"]
        read_only_fields = fields


class PayoutAccountCreateSerializer(StrictFieldsMixin, serializers.Serializer):
    """Body of ``POST /host/payout-accounts``; the number is encrypted at once and never shown again."""

    kind = serializers.ChoiceField(choices=PayoutAccountKind.choices)
    holder_name = serializers.CharField(max_length=160)
    number = serializers.CharField(max_length=34, write_only=True)
    is_default = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        """Refuse unknown keys (the plan sets ``additionalProperties: false``)."""
        unknown = set(self.initial_data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError({key: ["Unknown field."] for key in sorted(unknown)})
        return attrs


# ---------------------------------------------------------------------------
# Onboarding drafts (BR-HST-01, BR-HST-02)
# ---------------------------------------------------------------------------
class OnboardingDraftSerializer(serializers.ModelSerializer):
    """A become-a-host draft and the flow version it started from (BR-HST-02)."""

    flow_version = serializers.IntegerField(source="flow_version.version", read_only=True)

    class Meta:
        """Model and fields this serializer reads."""
        model = OnboardingDraft
        fields = ["id", "host_type", "flow_version", "current_step", "answers", "status", "created_at", "updated_at"]
        read_only_fields = fields


class OnboardingDraftWriteSerializer(serializers.Serializer):
    """Body of ``PUT /host/onboarding/drafts/{host_type}``: the step reached and every answer so far."""

    current_step = serializers.CharField(max_length=48)
    answers = serializers.DictField()


class OnboardingResultSerializer(serializers.Serializer):
    """
    Answer of ``POST /host/onboarding/drafts/{host_type}/submit``.

    ``listing_id`` stays ``null``: the first listing draft is created by the
    catalog app, which this app may not import (layer rule).
    """

    host_account_id = serializers.UUIDField()
    organization_id = serializers.UUIDField(allow_null=True)
    listing_id = serializers.UUIDField(allow_null=True)
    verification_status = serializers.CharField()
    workspace = WorkspaceSerializer()


# ---------------------------------------------------------------------------
# Solo host application (BR-HST-01, BR-HST-03)
# ---------------------------------------------------------------------------
def identity_data(identity: HostIdentity) -> dict:
    """The identity fields of a solo host application, with the commune and its wilaya."""
    commune = identity.commune
    return {
        "full_name": identity.full_name,
        "birth_date": identity.birth_date,
        "phone_e164": identity.phone_e164,
        "id_document_type": identity.id_document_type,
        "id_document_number": identity.id_document_number,
        "commune": {
            "id": commune.id, "name": commune.name_fr, "wilaya_code": commune.wilaya_id,
            "wilaya_name": commune.wilaya.name_fr,
        } if commune else None,
        "address_line": identity.address_line,
    }


def application_data(account: HostAccount) -> dict:
    """``GET /host/individual/application``: status, admin note, identity and the ID document sent."""
    identity = HostIdentity.objects.filter(host_account=account).select_related("commune__wilaya").first()
    document = (
        HostDocument.objects.alive()
        .filter(host_account=account, doc_type__in=[IdentityDocumentType.NATIONAL_ID, IdentityDocumentType.PASSPORT])
        .order_by("-created_at").first()
    )
    return {
        "host_account_id": str(account.id),
        "verification_status": account.verification_status,
        "verification_note": account.verification_note,
        "submitted_at": account.submitted_at,
        "approved_at": account.approved_at,
        "default_approval_mode": account.default_approval_mode,
        "identity": identity_data(identity) if identity else None,
        "id_document": {
            "id": str(document.id), "doc_type": document.doc_type, "media_id": document.media_id,
            "file_url": document.file_url, "status": document.status,
            "rejection_reason": document.rejection_reason,
        } if document else None,
    }


class IndividualApplicationSerializer(serializers.Serializer):
    """
    Body of ``PUT /host/individual/application``: the solo host's identity.

    ``submit=true`` sends the application to review (every field then
    required, checked by the service: 422 ``application_incomplete``).
    """

    full_name = serializers.CharField(required=False, allow_blank=True, max_length=160)
    birth_date = serializers.DateField(required=False, allow_null=True)
    phone_e164 = serializers.CharField(required=False, allow_blank=True, max_length=16, validators=[phone_validator])
    id_document_type = serializers.ChoiceField(choices=IdentityDocumentType.choices, required=False, allow_blank=True)
    id_document_number = serializers.CharField(required=False, allow_blank=True, max_length=40)
    id_document_url = serializers.URLField(required=False, allow_blank=True, max_length=500)
    id_document_media_id = serializers.UUIDField(
        required=False, allow_null=True,
        help_text="Uploaded ID document (photo or PDF, purpose document); replaces the previous one.",
    )
    commune = serializers.PrimaryKeyRelatedField(queryset=Commune.objects.all(), required=False, allow_null=True)
    address_line = serializers.CharField(required=False, allow_blank=True, max_length=255)
    approval_mode = serializers.ChoiceField(choices=ApprovalMode.choices, required=False)
    submit = serializers.BooleanField(required=False, default=False)

    def validate_birth_date(self, value):
        """A host is an adult: 18 years or more, and not born in the future."""
        if value is None:
            return value
        today = timezone.localdate()
        adult_before = today.replace(year=today.year - 18) if not (today.month == 2 and today.day == 29) \
            else today.replace(year=today.year - 18, day=28)
        if value > adult_before:
            raise serializers.ValidationError("You must be 18 or older to host.")
        return value

    def validate_id_document_number(self, value: str) -> str:
        """Letters, digits, spaces and dashes only."""
        cleaned = value.strip()
        if cleaned and not all(ch.isalnum() or ch in " -" for ch in cleaned):
            raise serializers.ValidationError("Only letters, digits, spaces and dashes.")
        return cleaned
