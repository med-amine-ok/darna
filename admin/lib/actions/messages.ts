"use server";

import * as data from "@/lib/data/messages";
import type { MessageRange } from "@/lib/api/messages";
import { InvalidInputError, id, num, obj, runAction, str } from "@/lib/auth/run-action";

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
