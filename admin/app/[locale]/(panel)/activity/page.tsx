import { getLocale } from "next-intl/server";
import { guardPage } from "@/lib/auth/page-guard";
import { pageMetadata } from "@/lib/metadata";
import ActivityClient from "./ActivityClient";

export const generateMetadata = pageMetadata("activity");

/** What every admin did, overall and by profile, super admins only (audit.view). */
export default async function ActivityPage() {
  const denied = await guardPage("audit.view");
  if (denied) return denied;
  return <ActivityClient locale={await getLocale()} />;
}
