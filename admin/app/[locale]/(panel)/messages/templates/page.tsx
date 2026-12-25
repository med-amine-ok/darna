import { guardPage } from "@/lib/auth/page-guard";
import { getLocale } from "next-intl/server";
import MessagesClient from "../MessagesClient";
import { getUnreadMessagesCount } from "@/lib/data/messages";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = pageMetadata("messages_templates");

export default async function TemplatesPage() {
  const denied = await guardPage("users.view");
  if (denied) return denied;

  const [locale, unreadCount] = await Promise.all([getLocale(), getUnreadMessagesCount()]);
  return <MessagesClient locale={locale} initialTab="templates" unreadCount={unreadCount} />;
}
