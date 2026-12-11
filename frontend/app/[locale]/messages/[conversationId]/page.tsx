import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/session";
import {
  getConversationForParticipant,
  getMessagePage,
  getMixedInbox,
} from "@/lib/data/conversations";
import { getHostContext } from "@/lib/server/host-context";
import MessagesClient from "@/components/messages/MessagesClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const t = await getTranslations({ locale: params.locale, namespace: "messages" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function ConversationPage(
  props: {
    params: Promise<{ locale: string; conversationId: string }>;
  }
) {
  const params = await props.params;
  const locale = params?.locale || "en";
  const currentUser = await getSessionUser();

  if (!currentUser) {
    redirect(`/${locale}/login?callbackUrl=/${locale}/messages/${encodeURIComponent(params.conversationId)}`);
  }

  // Only participants may read a conversation (the API answers 404 to anyone else).
  const conversation = await getConversationForParticipant(params.conversationId, currentUser.id).catch(() => null);
  if (!conversation) {
    notFound();
  }

  // The thread opens inside the single inbox (traveller and hosting threads together).
  const side = conversation.myRole === "host" ? "host" : "guest";
  const [inbox, firstPage] = await Promise.all([
    getHostContext().then((ctx) => getMixedInbox(currentUser.id, Boolean(ctx) || side === "host")),
    getMessagePage(conversation.id, currentUser.id, side).catch(() => null),
  ]);
  const conversations = inbox.conversations.some((c) => c.id === conversation.id)
    ? inbox.conversations
    : [conversation, ...inbox.conversations];

  return (
    <MessagesClient
      sides={inbox.sides}
      initialConversations={conversations}
      initialNextCursors={inbox.cursors}
      initialMessages={firstPage?.messages ?? []}
      initialHasMoreMessages={firstPage?.hasMore ?? false}
      selectedConversationId={conversation.id}
      currentUser={currentUser}
    />
  );
}
