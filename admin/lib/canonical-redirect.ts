import "server-only";

import { getLocale } from "next-intl/server";
import { redirect } from "@/navigation";

/**
 * Server redirect from a legacy duplicate route to its canonical page,
 * preserving the query string. Used by the old /finance, /audit-log, /team,
 * /onboarding and /providers routes (see docs/DATA-MODEL.md "Routes").
 */
export async function redirectToCanonical(
  canonicalPath: string,
  searchParams: Record<string, string | string[] | undefined> = {}
): Promise<never> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams)) {
    if (Array.isArray(v)) v.forEach((x) => qs.append(k, x));
    else if (v !== undefined) qs.set(k, v);
  }
  const query = qs.toString();
  redirect({ href: query ? `${canonicalPath}?${query}` : canonicalPath, locale: await getLocale() });
  throw new Error("unreachable");
}
