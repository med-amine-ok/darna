import { hostPageMetadata } from "@/components/host/hostMetadata";
import { requireHostContext } from "@/lib/server/host-context";
import { getMessagePage, getMixedInbox } from "@/lib/data/conversations";
import MessagesClient from "@/components/messages/MessagesClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "messages");
}

export default async function HostMessagesPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const ctx = await requireHostContext(params?.locale || "en", "/host/messages");

  // Same single inbox as /messages: threads with my guests and my own trips, mixed.
  const inbox = await getMixedInbox(ctx.user.id, true);
  const first = inbox.conversations[0];
  const firstPage = first
    ? await getMessagePage(first.id, ctx.user.id, first.myRole === "host" ? "host" : "guest").catch(() => null)
    : null;

  return (
    <MessagesClient
      sides={inbox.sides}
      initialConversations={inbox.conversations}
      initialNextCursors={inbox.cursors}
      initialMessages={firstPage?.messages ?? []}
      initialHasMoreMessages={firstPage?.hasMore ?? false}
      loadFailed={inbox.failed}
      currentUser={ctx.user}
    />
  );
}
