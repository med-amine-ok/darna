import { guardPage } from "@/lib/auth/page-guard";
import { getLocale } from "next-intl/server";
import { redirect } from "@/navigation";

export default async function CarOwnersPage() {
  const denied = await guardPage("hosts.view");
  if (denied) return denied;

  // Pre-filtered provider list to rental agencies
  redirect({ href: "/moderation/providers?category=rental_agency&status=all", locale: await getLocale() });
}
