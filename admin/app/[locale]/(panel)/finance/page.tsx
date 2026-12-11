import { redirectToCanonical } from "@/lib/canonical-redirect";

/** Legacy duplicate route, canonical page is /payments. */
export default async function FinanceRedirect(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  await redirectToCanonical("/payments", searchParams);
}
