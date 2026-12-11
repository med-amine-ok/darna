import { redirect } from "next/navigation";

/** Old link: the Users page now lists travelers only (hosts have their own page). */
export default async function GuestsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  redirect(`/${params.locale}/users`);
}
