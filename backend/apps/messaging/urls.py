"""URL routes of the messaging app, mounted under ``/api/v1/``."""

from django.urls import path

from . import staff_views, views

urlpatterns = [
    path("conversations", views.ConversationListView.as_view(), name="conversations"),
    path("conversations/sync", views.ConversationSyncView.as_view(), name="conversations-sync"),
    path("conversations/<str:conversation_id>", views.ConversationDetailView.as_view(), name="conversation-detail"),
    path("conversations/<str:conversation_id>/messages", views.MessageListView.as_view(), name="conversation-messages"),
    path("conversations/<str:conversation_id>/read", views.ConversationReadView.as_view(), name="conversation-read"),
    path("link-previews", views.LinkPreviewView.as_view(), name="link-previews"),
    path("admin/messages/unread", staff_views.StaffUnreadView.as_view(), name="admin-messages-unread"),
    path("admin/messages/profiles", staff_views.StaffProfileListView.as_view(), name="admin-messages-profiles"),
    path("admin/messages/profiles/<uuid:user_id>/conversations", staff_views.StaffProfileThreadsView.as_view(),
         name="admin-messages-profile-threads"),
    path("admin/messages/conversations/<uuid:conversation_id>", staff_views.StaffThreadView.as_view(),
         name="admin-messages-thread"),
    path("admin/messages/contacts", staff_views.StaffContactListView.as_view(), name="admin-messages-contacts"),
    path("admin/messages/contacts/<uuid:user_id>", staff_views.StaffContactThreadView.as_view(),
         name="admin-messages-contact"),
    path("admin/messages/notifications", staff_views.StaffAnnouncementListView.as_view(),
         name="admin-messages-notifications"),
    path("admin/messages/notifications/audiences", staff_views.StaffAudienceView.as_view(),
         name="admin-messages-audiences"),
]
