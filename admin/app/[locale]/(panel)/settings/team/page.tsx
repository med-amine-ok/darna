import { redirectToCanonical } from "@/lib/canonical-redirect";

/** Legacy duplicate route, canonical page is /admins. */
export default async function SettingsTeamRedirect(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  await redirectToCanonical("/admins", searchParams);
}
