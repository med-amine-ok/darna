import { redirect } from "next/navigation";

/** Old link: the Users page now lists travelers only (hosts have their own page). */
export default function GuestsPage({ params }: { params: { locale: string } }) {
  redirect(`/${params.locale}/users`);
}
