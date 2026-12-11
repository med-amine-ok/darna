import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getMessagePage, getMixedInbox } from "@/lib/data/conversations";
import { getSessionUser } from "@/lib/server/session";
import { getHostContext } from "@/lib/server/host-context";
import MessagesClient from "@/components/messages/MessagesClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const t = await getTranslations({ locale: params.locale, namespace: "messages" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function MessagesPage(
  props: {
    params: Promise<{ locale: string }>;
  }
) {
  const params = await props.params;
  const locale = params?.locale || "en";
  const currentUser = await getSessionUser();

  if (!currentUser) {
    redirect(`/${locale}/login?callbackUrl=/${locale}/messages`);
  }

  // One inbox: my threads as a traveller and, when I host, the threads with my guests.
  const inbox = await getMixedInbox(currentUser.id, Boolean(await getHostContext()));

  // Latest messages of the first thread, if any (an API failure shows an empty thread, not a crash).
  const first = inbox.conversations[0];
  const firstPage = first
    ? await getMessagePage(first.id, currentUser.id, first.myRole === "host" ? "host" : "guest").catch(() => null)
    : null;

  return (
    <MessagesClient
      sides={inbox.sides}
      initialConversations={inbox.conversations}
      initialNextCursors={inbox.cursors}
      initialMessages={firstPage?.messages ?? []}
      initialHasMoreMessages={firstPage?.hasMore ?? false}
      loadFailed={inbox.failed}
      currentUser={currentUser}
    />
  );
}
