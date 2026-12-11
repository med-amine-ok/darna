import { guardPage } from "@/lib/auth/page-guard";
import { listHosts } from "@/lib/data/hosts";
import HostsClient from "./HostsClient";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = pageMetadata("hosts");

export default async function HostsPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const denied = await guardPage("hosts.view");
  if (denied) return denied;

  const hostType = typeof searchParams.hostType === "string" ? searchParams.hostType : "all";
  const status = typeof searchParams.status === "string" ? searchParams.status : "all";
  const search = typeof searchParams.search === "string" ? searchParams.search : undefined;

  const data = await listHosts({
    hostType,
    status,
    search,
    page: 1,
    pageSize: 12,
  });

  return (
    <HostsClient
      initialData={data}
      initialHostType={hostType}
      initialStatus={status}
    />
  );
}
