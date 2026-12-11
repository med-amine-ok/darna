import { guardPage } from "@/lib/auth/page-guard";
import ApprovalsClient from "./ApprovalsClient";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = pageMetadata("approvals");


interface Props {
  params: Promise<{
    locale: string;
  }>;
  searchParams: Promise<{
    tab?: string;
  }>;
}

export default async function ApprovalsPage(props: Props) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const denied = await guardPage("hosts.view");
  if (denied) return denied;

  return <ApprovalsClient initialTab={searchParams.tab || "hosts"} locale={params.locale} />;
}
