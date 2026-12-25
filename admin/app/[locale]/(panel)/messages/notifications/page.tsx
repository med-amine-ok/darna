import { guardPage } from "@/lib/auth/page-guard";
import { getLocale } from "next-intl/server";
import MessagesClient from "../MessagesClient";
import { getUnreadMessagesCount } from "@/lib/data/messages";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = pageMetadata("messages_notifications");

export default async function NotificationsPage() {
  const denied = await guardPage("users.view");
  if (denied) return denied;

  const [locale, unreadCount] = await Promise.all([getLocale(), getUnreadMessagesCount()]);
  return <MessagesClient locale={locale} initialTab="notifications" unreadCount={unreadCount} />;
}
