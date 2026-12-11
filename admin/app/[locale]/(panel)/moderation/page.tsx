import { guardPage } from "@/lib/auth/page-guard";
import { getLocale } from "next-intl/server";
import { redirect } from "@/navigation";

export default async function ModerationIndexPage() {
  const denied = await guardPage("hosts.view");
  if (denied) return denied;

  redirect({ href: "/moderation/providers", locale: await getLocale() });
}
