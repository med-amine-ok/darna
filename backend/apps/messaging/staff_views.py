"""
Messages page of the admin panel (thin layer: rules live in ``staff.py``).

- ``GET /admin/messages/profiles``: people who chatted, with their number of threads;
- ``GET /admin/messages/profiles/{user_id}/conversations``: the threads of one person;
- ``GET /admin/messages/conversations/{id}``: the messages of one thread (audited);
- ``GET /admin/messages/contacts``: everyone BLADUS can write to;
- ``GET`` and ``POST /admin/messages/contacts/{user_id}``: the thread between BLADUS and one person;
- ``GET /admin/messages/unread``: messages waiting for BLADUS;
- ``GET`` and ``POST /admin/messages/notifications``: notifications sent by admins (``announcements.py``);
- ``GET /admin/messages/notifications/audiences``: how many people each group reaches.

They need ``users.view``, like the pages that show the same people.
"""

from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsAdmin
from apps.accounts.views import client_ip
from apps.core.pagination import PageNumberPagination
from apps.notifications.cursor import read_limit

from . import announcements, selectors, services, staff
from .serializers import MessageCreateSerializer

SEARCH_PARAMETERS = [
    OpenApiParameter("q", str, description="Name, email or phone."),
    OpenApiParameter("page", int), OpenApiParameter("page_size", int),
]
MESSAGE_PARAMETERS = [
    OpenApiParameter("after", str, description="Newer than this message id, oldest first."),
    OpenApiParameter("before", str, description="Older than this message id, newest first."),
    OpenApiParameter("limit", int, description="1 to 50, default 20."),
]


class StaffPersonSerializer(serializers.Serializer):
    """A person in the lists of the Messages page."""

    id = serializers.UUIDField()
    name = serializers.CharField()
    email = serializers.CharField(allow_null=True)
    phone = serializers.CharField(allow_null=True)
    avatar_url = serializers.CharField(allow_null=True)
    status = serializers.CharField()
    is_host = serializers.BooleanField()
    last_activity_at = serializers.DateTimeField(allow_null=True)


class StaffProfileRowSerializer(StaffPersonSerializer):
    """A person who chatted, with their number of threads."""

    conversation_count = serializers.IntegerField()


class StaffContactRowSerializer(StaffPersonSerializer):
    """A person BLADUS can write to, with the state of their support thread."""

    last_message = serializers.CharField(allow_null=True)
    last_message_side = serializers.CharField(allow_null=True)
    unread = serializers.IntegerField()


class StaffThreadPartySerializer(serializers.Serializer):
    """The other side of a thread."""

    name = serializers.CharField()
    avatar_url = serializers.CharField(allow_null=True)
    user_id = serializers.UUIDField(allow_null=True)
    is_organization = serializers.BooleanField()


class StaffThreadLastMessageSerializer(serializers.Serializer):
    """Newest message of a thread."""

    preview = serializers.CharField()
    created_at = serializers.DateTimeField()
    side = serializers.CharField()


class StaffThreadSerializer(serializers.Serializer):
    """A private thread seen from one of its people."""

    id = serializers.UUIDField()
    profile_side = serializers.ChoiceField(choices=["guest", "host"])
    other = StaffThreadPartySerializer()
    title = serializers.CharField()
    booking_reference = serializers.CharField(allow_null=True)
    flagged = serializers.BooleanField()
    last_message = StaffThreadLastMessageSerializer()


class StaffMessageSerializer(serializers.Serializer):
    """A message with its original text."""

    id = serializers.UUIDField()
    side = serializers.CharField()
    sender_name = serializers.CharField()
    body = serializers.CharField()
    hidden_from_other = serializers.BooleanField()
    created_at = serializers.DateTimeField()


class StaffMessagePageSerializer(serializers.Serializer):
    """A page of messages."""

    results = StaffMessageSerializer(many=True)
    has_more = serializers.BooleanField()


def _page_schema(name: str, item):
    """OpenAPI shape of a numbered page."""
    return inline_serializer(name=name, fields={
        "count": serializers.IntegerField(), "page": serializers.IntegerField(),
        "page_size": serializers.IntegerField(), "results": item(many=True),
    })


def _page(request, rows, build):
    """A numbered page whose rows are made together by ``build(list)``."""
    paginator = PageNumberPagination()
    return paginator.get_paginated_response(build(paginator.paginate_queryset(rows, request)))


def _messages(request, conversation):
    """``(rows, has_more, first_page)`` of a thread from ``after``, ``before`` and ``limit``."""
    after = selectors.parse_message_id(request.query_params.get("after"), "after")
    before = selectors.parse_message_id(request.query_params.get("before"), "before")
    rows, has_more = selectors.messages_page(conversation, after=after, before=before, limit=read_limit(request))
    return rows, has_more, not (after or before)


class _StaffMessagesView(APIView):
    """Shared access rule."""

    permission_classes = [IsAdmin]
    staff_permission = "users.view"


class StaffProfileListView(_StaffMessagesView):
    """``GET /admin/messages/profiles``."""

    @extend_schema(operation_id="adminListMessageProfiles", parameters=SEARCH_PARAMETERS, tags=["messaging"],
                   responses=_page_schema("StaffMessageProfilePage", StaffProfileRowSerializer))
    def get(self, request):
        """People with at least one thread, latest activity first."""
        def build(users):
            return [{**body, "conversation_count": user.thread_count}
                    for user, body in zip(users, staff.person_bodies(users))]
        return _page(request, staff.profiles(request.query_params.get("q", "")), build)


class StaffProfileThreadsView(_StaffMessagesView):
    """``GET /admin/messages/profiles/{user_id}/conversations``."""

    @extend_schema(operation_id="adminListProfileConversations", tags=["messaging"],
                   parameters=[OpenApiParameter("page", int), OpenApiParameter("page_size", int)],
                   responses=_page_schema("StaffThreadPage", StaffThreadSerializer))
    def get(self, request, user_id):
        """Everyone this person chatted with, as a guest or as a host."""
        profile = staff.person(user_id)
        return _page(request, staff.threads_of(profile), lambda rows: [staff.thread_body(row, profile) for row in rows])


class StaffThreadView(_StaffMessagesView):
    """``GET /admin/messages/conversations/{conversation_id}``: read only."""

    @extend_schema(operation_id="adminReadConversation", parameters=MESSAGE_PARAMETERS, tags=["messaging"],
                   responses=StaffMessagePageSerializer)
    def get(self, request, conversation_id):
        """Messages with their original text. Opening the thread is audited; older pages are not again."""
        conversation = staff.private_thread(conversation_id)
        rows, has_more, first_page = _messages(request, conversation)
        if first_page:
            staff.record_view(admin=request.user, conversation=conversation, ip=client_ip(request))
        unlocked = services.contacts_unlocked(conversation)
        return Response({"results": [staff.message_body(row, unlocked=unlocked) for row in rows], "has_more": has_more})


class StaffContactListView(_StaffMessagesView):
    """``GET /admin/messages/contacts``."""

    @extend_schema(operation_id="adminListMessageContacts", parameters=SEARCH_PARAMETERS, tags=["messaging"],
                   responses=_page_schema("StaffMessageContactPage", StaffContactRowSerializer))
    def get(self, request):
        """Every guest and host, those who already chat with BLADUS first."""
        def build(users):
            return [{**body, "last_message": user.last_body[:staff.PREVIEW_LENGTH] if user.last_body else None,
                     "last_message_side": user.last_role, "unread": user.unread}
                    for user, body in zip(users, staff.person_bodies(users))]
        return _page(request, staff.contacts(request.query_params.get("q", "")), build)


class StaffContactThreadView(_StaffMessagesView):
    """``GET`` and ``POST /admin/messages/contacts/{user_id}``: BLADUS and one person."""

    @extend_schema(operation_id="adminReadSupportThread", parameters=MESSAGE_PARAMETERS, tags=["messaging"],
                   responses=StaffMessagePageSerializer)
    def get(self, request, user_id):
        """Messages of the support thread (empty before the first one); the newest ones become read for the team."""
        conversation = staff.support_thread(staff.person(user_id))
        if conversation is None:
            return Response({"results": [], "has_more": False})
        rows, has_more, _first_page = _messages(request, conversation)
        if rows:
            staff.mark_read(admin=request.user, conversation=conversation, message_id=max(row.pk for row in rows))
        return Response({"results": [staff.message_body(row) for row in rows], "has_more": has_more})

    def get_throttles(self):
        """Count only sends against the ``messages`` limit."""
        self.throttle_scope = "messages" if self.request.method == "POST" else None
        return super().get_throttles()

    @extend_schema(operation_id="adminSendSupportMessage", request=MessageCreateSerializer,
                   responses={201: StaffMessageSerializer}, tags=["messaging"])
    def post(self, request, user_id):
        """Write to a person as BLADUS."""
        data = MessageCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        message = staff.write_to(admin=request.user, user_id=user_id, body=data.validated_data["body"],
                                 client_message_id=data.validated_data.get("client_message_id") or None,
                                 ip=client_ip(request))
        return Response(staff.message_body(message), status=status.HTTP_201_CREATED)


class StaffUnreadView(_StaffMessagesView):
    """``GET /admin/messages/unread``."""

    @extend_schema(operation_id="adminUnreadMessages", tags=["messaging"],
                   responses=inline_serializer(name="StaffUnread", fields={"unread": serializers.IntegerField()}))
    def get(self, request):
        """Messages to BLADUS that no admin has read."""
        return Response({"unread": staff.unread_total()})


class AnnouncementCreateSerializer(serializers.Serializer):
    """A notification to send. ``id`` is made by the caller, so a retry never sends twice."""

    id = serializers.UUIDField()
    audience = serializers.ChoiceField(choices=announcements.AUDIENCES)
    user_id = serializers.UUIDField(required=False, allow_null=True, help_text="Needed for the audience person.")
    title = serializers.CharField(max_length=120)
    body = serializers.CharField(max_length=1000)

    def validate(self, attrs):
        """One person must be named."""
        if attrs["audience"] == announcements.PERSON and not attrs.get("user_id"):
            raise serializers.ValidationError({"user_id": ["Choose a person."]})
        return attrs


class AnnouncementSerializer(serializers.Serializer):
    """A sent notification."""

    id = serializers.CharField()
    sent_at = serializers.DateTimeField()
    title = serializers.CharField()
    body = serializers.CharField()
    audience = serializers.CharField()
    recipients = serializers.IntegerField()
    person_name = serializers.CharField(allow_null=True)
    sent_by = serializers.CharField()


class StaffAnnouncementListView(_StaffMessagesView):
    """``GET`` and ``POST /admin/messages/notifications``."""

    def get_throttles(self):
        """Count only sends against the ``messages`` limit."""
        self.throttle_scope = "messages" if self.request.method == "POST" else None
        return super().get_throttles()

    @extend_schema(operation_id="adminListSentNotifications", tags=["messaging"],
                   parameters=[OpenApiParameter("page", int), OpenApiParameter("page_size", int)],
                   responses=_page_schema("StaffAnnouncementPage", AnnouncementSerializer))
    def get(self, request):
        """Notifications sent by admins, newest first."""
        return _page(request, announcements.sent(), announcements.sent_bodies)

    @extend_schema(operation_id="adminSendNotification", request=AnnouncementCreateSerializer,
                   responses={201: AnnouncementSerializer}, tags=["messaging"])
    def post(self, request):
        """Send an in-app notification to a group, to one person or to the caller."""
        data = AnnouncementCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        event = announcements.send(admin=request.user, send_id=values["id"], audience=values["audience"],
                                   title=values["title"], body=values["body"], user_id=values.get("user_id"),
                                   ip=client_ip(request))
        return Response(announcements.sent_bodies([event])[0], status=status.HTTP_201_CREATED)


class StaffAudienceView(_StaffMessagesView):
    """``GET /admin/messages/notifications/audiences``."""

    @extend_schema(operation_id="adminNotificationAudiences", tags=["messaging"],
                   responses=inline_serializer(name="StaffAudiences", fields={
                       audience: serializers.IntegerField() for audience in announcements.GROUPS}))
    def get(self, request):
        """Number of people in each group."""
        return Response(announcements.audience_counts())
