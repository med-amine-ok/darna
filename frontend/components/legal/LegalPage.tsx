import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CookieSettingsButton } from "@/components/legal/CookieConsent";
import type { LegalBlock, LegalContent, LegalDocId } from "@/content/legal/types";
import { COMPANY, LEGAL_PATHS, LEGAL_UPDATED } from "@/lib/legal";
import { OG_IMAGE, OG_LOCALE, localeAlternates } from "@/lib/site";
import { Link } from "@/navigation";

const CONTENT: Record<string, () => Promise<{ default: LegalContent }>> = {
  en: () => import("@/content/legal/en"),
  fr: () => import("@/content/legal/fr"),
  ar: () => import("@/content/legal/ar"),
};

const loadDoc = async (locale: string, id: LegalDocId) => (await (CONTENT[locale] ?? CONTENT.en)()).default[id];

const linkClass =
  "rounded font-semibold text-primary-900 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600";

/** Plain text with [label](target) links. */
function Text({ children }: { children: string }) {
  return children.split(/(\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!link) return part;
    return link[2].startsWith("/") ? (
      <Link key={i} href={link[2]} className={linkClass}>
        {link[1]}
      </Link>
    ) : (
      <a key={i} href={link[2]} dir="ltr" className={linkClass}>
        {link[1]}
      </a>
    );
  });
}

function Block({ block, label }: { block: LegalBlock; label: string }) {
  if (typeof block === "string") {
    return (
      <p>
        <Text>{block}</Text>
      </p>
    );
  }
  if ("list" in block) {
    return (
      <ul className="list-disc space-y-2 ps-5 marker:text-primary-400">
        {block.list.map((item) => (
          <li key={item}>
            <Text>{item}</Text>
          </li>
        ))}
      </ul>
    );
  }
  return (
    // Focusable so the keyboard can scroll a wide table on a small screen.
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto rounded-2xl bg-white shadow-e1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
    >
      <table className="w-full min-w-[30rem] text-start text-meta">
        <thead>
          <tr className="border-b border-primary/10 text-primary-900">
            {block.table.head.map((cell) => (
              <th key={cell} scope="col" className="px-4 py-3 text-start font-semibold">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((row) => (
            <tr key={row[0]} className="border-b border-primary/[0.06] align-top last:border-0">
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="px-4 py-3 text-start font-semibold text-primary-800 [overflow-wrap:anywhere]">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="px-4 py-3">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Metadata of one legal page. */
export async function legalMetadata(locale: string, id: LegalDocId): Promise<Metadata> {
  const { title, description } = await loadDoc(locale, id);
  return {
    title,
    description,
    alternates: localeAlternates(locale, LEGAL_PATHS[id]),
    openGraph: {
      title,
      description,
      url: `/${locale}${LEGAL_PATHS[id]}`,
      locale: OG_LOCALE[locale],
      type: "website",
      images: [OG_IMAGE],
    },
  };
}

/** Privacy, terms, refunds and cookies: same layout, text from content/legal/<locale>.ts. */
export default async function LegalPage({ locale, id }: { locale: string; id: LegalDocId }) {
  const t = await getTranslations({ locale, namespace: "legal" });
  const doc = await loadDoc(locale, id);
  const others = await Promise.all(
    (Object.keys(LEGAL_PATHS) as LegalDocId[])
      .filter((other) => other !== id)
      .map(async (other) => ({ id: other, title: (await loadDoc(locale, other)).title })),
  );
  const company = (
    [
      ["legalName", COMPANY.legalName],
      ["address", COMPANY.address],
      ["rc", COMPANY.rc],
      ["nif", COMPANY.nif],
      ["phone", COMPANY.phone],
    ] as const
  ).filter(([, value]) => value);
  const updated = new Intl.DateTimeFormat(locale === "ar" ? "ar-DZ" : locale, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(LEGAL_UPDATED),
  );

  return (
    <div className="bg-darnaBg pb-16 pt-8 sm:pt-12">
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8">
        <header className="max-w-3xl">
          <h1 className="font-serif text-display-md text-primary-900 [text-wrap:balance]">{doc.title}</h1>
          <p className="mt-2 text-meta text-primary-600">{t("updated", { date: updated })}</p>
          <p className="mt-4 text-body leading-relaxed text-primary-700">{doc.intro}</p>
        </header>

        <div className="mt-8 grid gap-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav aria-label={t("contents")} className="lg:sticky lg:top-28 lg:self-start">
            <h2 className="text-meta font-semibold text-primary-900">{t("contents")}</h2>
            <ul className="mt-2 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
              {doc.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="inline-flex min-h-[36px] items-center rounded text-meta text-primary-700 underline-offset-4 hover:text-primary-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
                  >
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 max-w-3xl space-y-10 text-body leading-relaxed text-primary-700">
            {doc.sections.map((section) => (
              <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-28">
                <h2 id={`${section.id}-title`} className="text-title font-semibold text-primary-900">
                  {section.title}
                </h2>
                <div className="mt-3 space-y-4">
                  {section.blocks.map((block, i) => (
                    <Block key={i} block={block} label={section.title} />
                  ))}
                  {id === "terms" && section.id === "operator" && company.length > 0 && (
                    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
                      {company.map(([key, value]) => (
                        <div key={key} className="contents">
                          <dt className="font-semibold text-primary-900">{t(`company.${key}`)}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {id === "cookies" && section.id === "choice" && (
                    <CookieSettingsButton className="inline-flex h-11 items-center rounded-full bg-primary-800 px-6 text-sm font-semibold text-white hover:bg-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2">
                      {t("consent.change")}
                    </CookieSettingsButton>
                  )}
                </div>
              </section>
            ))}

            <nav aria-label={t("related")} className="border-t border-primary/10 pt-6">
              <h2 className="text-meta font-semibold text-primary-900">{t("related")}</h2>
              <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
                {others.map((other) => (
                  <li key={other.id}>
                    <Link href={LEGAL_PATHS[other.id]} className={linkClass}>
                      {other.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
