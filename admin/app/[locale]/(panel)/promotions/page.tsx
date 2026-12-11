import { guardPage } from "@/lib/auth/page-guard";
import PromotionsClient from "./PromotionsClient";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = pageMetadata("promotions");


interface Props {
  params: Promise<{
    locale: string;
  }>;
}

export default async function PromotionsPage(props: Props) {
  const params = await props.params;
  const denied = await guardPage("promotions.manage");
  if (denied) return denied;

  return <PromotionsClient locale={params.locale} />;
}
