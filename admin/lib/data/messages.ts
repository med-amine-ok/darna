import "server-only";

import { cache } from "react";
import { api } from "@/lib/api/client";
import { fetchPage, logReadError, write } from "@/lib/api/mapping";
import type {
  MessageContact,
  MessagePage,
  MessageProfile,
  MessageRange,
  MyNotifications,
  NotificationGroup,
  NotificationInput,
  ProfileThread,
  SentNotification,
  StaffMessage,
} from "@/lib/api/messages";

/**
 * Messages page, from the Django API (/admin/messages/*): the threads of each
 * profile (read only, every opened thread is audited there) and the threads
 * between BLADUS and one person.
 */

const PAGE_SIZE = 20;
const path = (id: string) => encodeURIComponent(id);
const same = <T>(row: T) => row;

export function listMessageProfiles(q: string, page: number) {
  return fetchPage<MessageProfile, MessageProfile>("/admin/messages/profiles", same, { page, pageSize: PAGE_SIZE, query: { q } });
}

export function listMessageContacts(q: string, page: number) {
  return fetchPage<MessageContact, MessageContact>("/admin/messages/contacts", same, { page, pageSize: PAGE_SIZE, query: { q } });
}

export function listProfileThreads(userId: string, page: number) {
  return fetchPage<ProfileThread, ProfileThread>(`/admin/messages/profiles/${path(userId)}/conversations`, same, {
    page,
    pageSize: PAGE_SIZE,
  });
}

/** The API answers newest first, except after a known message; the screen shows oldest first. */
async function readMessages(url: string, range: MessageRange): Promise<MessagePage> {
  const answer = await api<{ results: StaffMessage[]; has_more: boolean }>(url, {
    query: { after: range.after, before: range.before, limit: 30 },
  });
  const rows = answer.results ?? [];
  return { messages: range.after ? rows : [...rows].reverse(), hasMore: Boolean(answer.has_more) };
}

export function readProfileThread(conversationId: string, range: MessageRange) {
  return readMessages(`/admin/messages/conversations/${path(conversationId)}`, range);
}

export function readContactThread(userId: string, range: MessageRange) {
  return readMessages(`/admin/messages/contacts/${path(userId)}`, range);
}

export function sendToContact(userId: string, body: string, clientMessageId: string): Promise<StaffMessage> {
  return write(() =>
    api<StaffMessage>(`/admin/messages/contacts/${path(userId)}`, {
      method: "POST",
      body: { body, client_message_id: clientMessageId },
    }),
  );
}

/** Messages to BLADUS that no admin has read (one call per request). 0 when the API fails. */
export const getUnreadMessagesCount = cache(async (): Promise<number> => {
  try {
    return (await api<{ unread: number }>("/admin/messages/unread")).unread;
  } catch (error) {
    logReadError("unread messages", error);
    return 0;
  }
});

/** Notifications sent by admins, newest first. */
export function listSentNotifications(page: number) {
  return fetchPage<SentNotification, SentNotification>("/admin/messages/notifications", same, { page, pageSize: PAGE_SIZE });
}

export function getNotificationAudiences() {
  return api<Record<NotificationGroup, number>>("/admin/messages/notifications/audiences");
}

export function sendNotification(input: NotificationInput): Promise<SentNotification> {
  return write(() => api<SentNotification>("/admin/messages/notifications", { method: "POST", body: { ...input } }));
}

/** The signed-in admin's own notifications (bell of the header). */
export async function getMyNotifications(): Promise<MyNotifications> {
  const { results, unread_count } = await api<MyNotifications>("/me/notifications", { query: { limit: 10 } });
  return { results, unread_count };
}

export async function markMyNotificationsRead(): Promise<void> {
  await write(() => api("/me/notifications/read-all", { method: "POST" }));
}
