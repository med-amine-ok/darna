import { guardPage } from "@/lib/auth/page-guard";
import { listListings } from "@/lib/data/listings";
import ListingsClient from "./ListingsClient";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = pageMetadata("listings");

export default async function ListingsPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const denied = await guardPage("listings.view");
  if (denied) return denied;

  const status = typeof searchParams.status === "string" ? searchParams.status : "all";
  const vertical = typeof searchParams.vertical === "string" ? searchParams.vertical : "all";
  const search = typeof searchParams.search === "string" ? searchParams.search : undefined;

  const data = await listListings({
    status,
    vertical,
    search,
    page: 1,
    pageSize: 12,
  });

  return (
    <ListingsClient
      initialData={data}
      initialStatus={status}
      initialVertical={vertical}
    />
  );
}
