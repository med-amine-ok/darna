"use server";

import * as data from "@/lib/data/messages";
import { NOTIFICATION_AUDIENCES, type MessageRange, type NotificationInput } from "@/lib/api/messages";
import { InvalidInputError, id, num, obj, oneOf, runAction, str } from "@/lib/auth/run-action";

const pageOf = (value: unknown) => Math.max(1, Math.floor(num(value, "page")));

function rangeOf(value: unknown): MessageRange {
  const range = obj<MessageRange>(value ?? {}, "range");
  return {
    after: range.after === undefined ? undefined : id(range.after, "after"),
    before: range.before === undefined ? undefined : id(range.before, "before"),
  };
}

/** People who chatted with someone. */
export async function listMessageProfiles(q: string, page: number) {
  return runAction("users.view", () => data.listMessageProfiles(str(q, "search", 200).trim(), pageOf(page)));
}

/** Everyone a person chatted with. */
export async function listProfileThreads(userId: string, page: number) {
  return runAction("users.view", () => data.listProfileThreads(id(userId), pageOf(page)));
}

/** Messages of a private thread. The backend records who opened it. */
export async function readProfileThread(conversationId: string, range: MessageRange = {}) {
  return runAction("users.view", () => data.readProfileThread(id(conversationId), rangeOf(range)));
}

/** Everyone BLADUS can write to. */
export async function listMessageContacts(q: string, page: number) {
  return runAction("users.view", () => data.listMessageContacts(str(q, "search", 200).trim(), pageOf(page)));
}

/** Messages between BLADUS and a person; they become read. */
export async function readContactThread(userId: string, range: MessageRange = {}) {
  return runAction("users.view", () => data.readContactThread(id(userId), rangeOf(range)));
}

/** Write to a person as BLADUS. The same clientMessageId is never stored twice. */
export async function sendToContact(userId: string, body: string, clientMessageId: string) {
  return runAction("users.view", () => {
    const text = str(body, "message", 4000).trim();
    if (!text) throw new InvalidInputError("Missing message");
    return data.sendToContact(id(userId), text, str(clientMessageId, "clientMessageId", 64));
  });
}

/** Notifications sent by admins. */
export async function listSentNotifications(page: number) {
  return runAction("users.view", () => data.listSentNotifications(pageOf(page)));
}

/** How many people each group reaches. */
export async function getNotificationAudiences() {
  return runAction("users.view", () => data.getNotificationAudiences());
}

/** Send an in-app notification. The same id is never sent twice. */
export async function sendNotification(input: NotificationInput) {
  return runAction("users.view", () => {
    const value = obj<NotificationInput>(input, "notification");
    const audience = oneOf(value.audience, NOTIFICATION_AUDIENCES, "audience");
    const title = str(value.title, "title", 120).trim();
    const body = str(value.body, "message", 1000).trim();
    if (!title || !body) throw new InvalidInputError("Missing title or message");
    return data.sendNotification({
      id: id(value.id),
      audience,
      user_id: audience === "person" ? id(value.user_id, "person") : null,
      title,
      body,
    });
  });
}

/** The signed-in admin's own notifications. */
export async function getMyNotifications() {
  return runAction(null, () => data.getMyNotifications());
}

export async function markMyNotificationsRead() {
  return runAction(null, () => data.markMyNotificationsRead());
}
