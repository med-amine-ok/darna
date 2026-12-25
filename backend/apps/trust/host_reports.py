"""
Reports about a host, sent from its public profile (``POST /host-reports``).

A signed-in user picks a ``report_host`` reason and describes the problem.
The report is stored and every active admin who may see hosts gets an in-app
notification at once, with the text of the report and a link to the host.
The host is never told.
"""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import StaffRolePermission, StaffStatus, User
from apps.core.errors import ConflictError, DomainError, NotFoundError
from apps.hosts.models import HostAccount
from apps.hosts.selectors import host_accounts_for
from apps.notifications.services import notify_many

from .models import HostReport, ReasonCode

REASON_ACTION = "report_host"
# One report per user and host in this period.
REPEAT_AFTER = timedelta(hours=24)


def admins_to_notify():
    """Active admins whose role may see host accounts (BR-STF-01)."""
    roles = StaffRolePermission.objects.filter(permission_id="hosts.view").values("role")
    return User.objects.filter(is_staff=True, deleted_at__isnull=True, staff_profile__status=StaffStatus.ACTIVE,
                               staff_profile__removed_at__isnull=True, staff_profile__role__in=roles)


def _host_of(*, user_id=None, host_account_id=None) -> HostAccount:
    """The host account behind a profile: an organisation's own, or the one a person hosts with. Else 404."""
    if host_account_id:
        account = HostAccount.objects.alive().filter(pk=host_account_id).first()
    else:
        person = User.objects.filter(pk=user_id, deleted_at__isnull=True).first()
        accounts = host_accounts_for(person) if person else []
        account = accounts[0][0] if accounts else None
    if account is None:
        raise NotFoundError("Host not found.")
    return account


@transaction.atomic
def report_host(*, reporter, reason_code: str, note: str, user_id=None, host_account_id=None) -> HostReport:
    """
    Store a report and notify the admins in the same transaction.

    422 ``cannot_report_self`` for one's own account or team, 422
    ``invalid_reason_code``, 409 ``already_reported`` within 24 hours.
    """
    account = _host_of(user_id=user_id, host_account_id=host_account_id)
    # The lock makes a double click wait, so the 24-hour check below sees the first report.
    account = HostAccount.objects.select_for_update(of=("self",)).select_related("user", "organization").get(pk=account.pk)
    if user_id == reporter.pk or any(own.pk == account.pk for own, _ in host_accounts_for(reporter)):
        raise DomainError("You cannot report yourself.", code="cannot_report_self", status_code=422)
    reason = ReasonCode.objects.filter(action=REASON_ACTION, code=reason_code, is_active=True).first()
    if reason is None:
        raise DomainError("Unknown reason.", code="invalid_reason_code", status_code=422,
                          errors={"reason_code": ["Unknown reason."]})
    if HostReport.objects.filter(host_account=account, reporter=reporter,
                                 created_at__gt=timezone.now() - REPEAT_AFTER).exists():
        raise ConflictError("You already reported this host.", code="already_reported")
    report = HostReport.objects.create(host_account=account, reporter=reporter, reason=reason, note=note)
    name = User.objects.get(pk=user_id).display_name if user_id else account.display_name
    notify_many(
        admins_to_notify(), "host.reported", link=f"/users/{user_id}" if user_id else f"/hosts/{account.pk}",
        params={"host_name": name, "reporter_name": reporter.display_name, "note": note, "report_id": str(report.pk),
                "reason_en": reason.label_en, "reason_fr": reason.label_fr, "reason_ar": reason.label_ar},
    )
    return report


class HostReportCreateSerializer(serializers.Serializer):
    """Body: the profile (``user_id`` or ``host_account_id``), a reason code and a description."""

    user_id = serializers.UUIDField(required=False)
    host_account_id = serializers.UUIDField(required=False)
    reason_code = serializers.CharField(max_length=48)
    note = serializers.CharField(min_length=10, max_length=2000)

    def validate(self, attrs):
        """Exactly one target."""
        if bool(attrs.get("user_id")) == bool(attrs.get("host_account_id")):
            raise serializers.ValidationError({"user_id": ["Send user_id or host_account_id."]})
        return attrs


class HostReportCreateView(APIView):
    """``POST /host-reports``: report a host to the BLADUS team."""

    permission_classes = [IsAuthenticated]
    throttle_scope = "reports"

    @extend_schema(operation_id="reportHost", request=HostReportCreateSerializer, responses={204: None},
                   tags=["public.profiles"])
    def post(self, request):
        """Store the report; answer 204."""
        data = HostReportCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        report_host(reporter=request.user, **data.validated_data)
        return Response(status=status.HTTP_204_NO_CONTENT)
