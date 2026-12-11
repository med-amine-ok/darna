import { guardPage } from "@/lib/auth/page-guard";
import { getLocale } from "next-intl/server";
import { redirect } from "@/navigation";

export default async function CarRentalsPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const denied = await guardPage("bookings.view");
  if (denied) return denied;

  // Saved view redirect to bookings with vertical=cars
  const status = typeof searchParams.status === "string" ? searchParams.status : "all";
  redirect({ href: `/bookings?vertical=cars${status !== "all" ? `&status=${status}` : ""}`, locale: await getLocale() });
}
