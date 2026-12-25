import { getLocale } from "next-intl/server";
import { guardPage } from "@/lib/auth/page-guard";
import { pageMetadata } from "@/lib/metadata";
import AdminsClient from "./AdminsClient";

export const generateMetadata = pageMetadata("admins");

/** Admin accounts, super admins only (team.manage). */
export default async function AdminsPage() {
  const denied = await guardPage("team.manage");
  if (denied) return denied;
  return <AdminsClient locale={await getLocale()} />;
}
