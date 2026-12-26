import LegalPage, { legalMetadata } from "@/components/legal/LegalPage";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  return legalMetadata((await params).locale, "refunds");
}

export default async function Page({ params }: Props) {
  return <LegalPage locale={(await params).locale} id="refunds" />;
}
