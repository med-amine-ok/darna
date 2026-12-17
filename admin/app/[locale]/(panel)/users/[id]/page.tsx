import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { guardPage } from "@/lib/auth/page-guard";
import { getUserProfile } from "@/lib/data/users";
import { toHostDocument } from "@/lib/api/hosts";
import { dzd } from "@/lib/api/mapping";
import type { ApiProfileBooking, ApiProfileReview } from "@/lib/api/users";
import { Link } from "@/navigation";
import { pageMetadata } from "@/lib/metadata";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { Avatar } from "@/components/ui/Avatar";
import { StatusPill } from "@/components/ui/StatusPill";
import { Badge } from "@/components/ui/Badge";
import { formatDate, formatDateTime, formatDzd, formatNumber } from "@/lib/utils/format";
import { HostDocumentsList } from "../../hosts/[id]/HostDetailActions";
import UserProfileActions from "./UserProfileActions";

export const generateMetadata = pageMetadata("userProfile");

const card = "p-5 sm:p-6 rounded-2xl bg-white shadow-e1 space-y-3 text-xs";
const h2 = "font-semibold text-primary text-sm";
const link = "font-semibold text-accent-700 underline underline-offset-2";

/**
 * Full profile of one person (guest, host or team member): everything the
 * staff member may see on one page. Sections without their permission come
 * back null from the API and are not shown (BR-STF-01).
 */
export default async function UserProfilePage(
  props: {
    params: Promise<{ id: string; locale: string }>;
  }
) {
  const params = await props.params;

  const {
    id,
    locale
  } = params;

  const denied = await guardPage("users.view");
  if (denied) return denied;

  const profile = await getUserProfile(id);
  if (!profile) notFound();

  const t = await getTranslations({ locale, namespace: "userProfile" });
  const tStatus = await getTranslations({ locale, namespace: "status" });
  const tHostTypes = await getTranslations({ locale, namespace: "hostTypes" });
  /** Label of a backend code (role, listing kind, case kind); the code itself if a new one has no text yet. */
  const code = (group: "memberRoles" | "listingKinds" | "caseKinds", value: string) =>
    t.has(`${group}.${value}`) ? t(`${group}.${value}`) : value;
  const { identity, contact, account, roles } = profile;
  const label = (key: string) => (tStatus.has(key) ? tStatus(key) : key);
  const date = (value: string | null) => (value ? formatDate(value, locale) : t("none"));
  const wilayaName = contact.wilaya
    ? (locale === "ar" ? contact.wilaya.name_ar : locale === "en" ? contact.wilaya.name_en : contact.wilaya.name_fr)
    : null;
  const name = identity.display_name || contact.email || contact.phone_e164 || identity.id.slice(0, 8);

  const row = (term: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-4 py-1.5 border-b border-primary/[0.06] last:border-b-0">
      <dt className="text-primary-600">{term}</dt>
      <dd className="font-semibold text-primary text-end min-w-0 break-words">{value}</dd>
    </div>
  );

  const bookingList = (rows: ApiProfileBooking[]) =>
    rows.length === 0 ? (
      <p className="text-primary-600">{t("noBookings")}</p>
    ) : (
      <ul className="divide-y divide-primary/[0.06]">
        {rows.map((b) => (
          <li key={b.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/bookings?search=${encodeURIComponent(b.reference)}`} className={link}>
                <span dir="ltr">{b.reference}</span>
              </Link>
              <span className="text-primary-700"> · {b.title}</span>
              <p className="text-[11px] text-primary-600">
                {date(b.check_in)} {"→"} {date(b.check_out)} ·{" "}
                {b.counterpart.kind === "guest" && b.counterpart.id ? (
                  <Link href={`/users/${b.counterpart.id}`} className={link}>
                    {b.counterpart.display_name}
                  </Link>
                ) : (
                  b.counterpart.display_name
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono">{formatDzd(dzd(b.total), locale)}</span>
              <StatusPill status={b.status} size="sm" />
            </div>
          </li>
        ))}
      </ul>
    );

  const reviewList = (rows: ApiProfileReview[]) =>
    rows.length === 0 ? (
      <p className="text-primary-600">{t("noReviews")}</p>
    ) : (
      <ul className="divide-y divide-primary/[0.06]">
        {rows.map((r) => (
          <li key={r.id} className="py-2 space-y-0.5">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-primary">{t("rating", { rating: r.rating })}</span>
              <span className="text-primary-600">
                {r.author.id ? (
                  <Link href={`/users/${r.author.id}`} className={link}>
                    {r.author.display_name}
                  </Link>
                ) : (
                  r.author.display_name
                )}{" "}
                · {date(r.submitted_at)}
              </span>
              <StatusPill status={r.status} size="sm" />
            </p>
            <p className="text-primary-700 line-clamp-2">{r.comment}</p>
          </li>
        ))}
      </ul>
    );

  const documents = (profile.verification?.documents ?? []).map(toHostDocument);

  return (
    <div className="space-y-6 text-start">
      <Breadcrumbs items={[{ label: t("breadcrumb"), href: "/users" }, { label: name }]} />

      {/* Header: identity, roles, status and the actions that already exist */}
      <div className="p-6 rounded-2xl bg-white shadow-e1 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <Avatar name={name} src={identity.avatar_url ?? undefined} size={56} />
          <div className="min-w-0">
            <h1 className="font-serif text-heading text-primary-900 break-words">{name}</h1>
            <p className="text-xs text-primary-600 mt-1">
              {contact.email && <span dir="ltr">{contact.email}</span>}
              {contact.phone_e164 && (
                <>
                  {contact.email ? " · " : ""}
                  <span dir="ltr">{contact.phone_e164}</span>
                </>
              )}
              {wilayaName && <> · {wilayaName}</>}
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {roles.guest && <Badge variant="secondary">{t("roles.guest")}</Badge>}
              {roles.host && <Badge variant="secondary">{t("roles.host")}</Badge>}
              {roles.organization_member && <Badge variant="secondary">{t("roles.organizationMember")}</Badge>}
              {!roles.guest && !roles.host && !roles.organization_member && (
                <Badge variant="secondary">{t("roles.newUser")}</Badge>
              )}
              {profile.moderation.open_count > 0 && (
                <Badge variant="danger">{t("openCases", { count: profile.moderation.open_count })}</Badge>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-col items-start lg:items-end gap-3">
          <StatusPill status={account.status} />
          <UserProfileActions
            userId={identity.id}
            name={name}
            status={account.status}
            editable={{
              id: identity.id,
              firstName: identity.first_name,
              lastName: identity.last_name,
              fullNameAr: identity.full_name_ar,
              handle: identity.handle,
              email: contact.email,
              phone: contact.phone_e164,
              dateOfBirth: identity.date_of_birth,
              preferredLocale: identity.preferred_locale,
              addressLine: contact.address_line,
              communeId: contact.commune?.id ?? null,
              wilayaCode: contact.wilaya?.code ?? null,
              bio: identity.bio,
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Identity */}
        <section className={card} aria-labelledby="profile-identity">
          <h2 id="profile-identity" className={h2}>{t("identity.title")}</h2>
          <dl>
            {row(t("identity.firstName"), identity.first_name || t("none"))}
            {row(t("identity.lastName"), identity.last_name || t("none"))}
            {identity.full_name_ar && row(t("identity.nameAr"), <span dir="rtl">{identity.full_name_ar}</span>)}
            {row(t("identity.handle"), identity.handle ? <span dir="ltr">@{identity.handle}</span> : t("none"))}
            {row(t("identity.birthDate"), date(identity.date_of_birth))}
            {row(t("identity.languages"), identity.spoken_languages.length ? identity.spoken_languages.join(", ").toUpperCase() : t("none"))}
            {row(t("identity.locale"), identity.preferred_locale.toUpperCase())}
            {row(t("identity.joined"), date(identity.date_joined))}
            {row(t("identity.lastLogin"), identity.last_login_at ? formatDateTime(identity.last_login_at, locale) : t("none"))}
            {row(t("identity.profileCompleted"), date(identity.profile_completed_at))}
          </dl>
          {identity.bio && <p className="text-primary-700 pt-1">{identity.bio}</p>}
        </section>

        {/* Contact */}
        <section className={card} aria-labelledby="profile-contact">
          <h2 id="profile-contact" className={h2}>{t("contact.title")}</h2>
          <dl>
            {row(t("contact.email"), contact.email ? <span dir="ltr">{contact.email}</span> : t("none"))}
            {row(t("contact.emailVerified"), contact.email_verified ? t("yesOn", { date: date(contact.email_verified_at) }) : t("no"))}
            {row(t("contact.phone"), contact.phone_e164 ? <span dir="ltr">{contact.phone_e164}</span> : t("none"))}
            {row(t("contact.phoneVerified"), contact.phone_verified ? t("yesOn", { date: date(contact.phone_verified_at) }) : t("no"))}
            {row(t("contact.address"), contact.address_line || t("none"))}
            {row(t("contact.commune"), contact.commune ? (locale === "ar" && contact.commune.name_ar ? contact.commune.name_ar : contact.commune.name_fr) : t("none"))}
            {row(t("contact.wilaya"), wilayaName ? `${contact.wilaya?.code} · ${wilayaName}` : t("none"))}
            {row(
              t("contact.social"),
              contact.social_accounts.length ? contact.social_accounts.map((s) => s.provider).join(", ") : t("none"),
            )}
          </dl>
        </section>

        {/* Account status */}
        <section className={card} aria-labelledby="profile-account">
          <h2 id="profile-account" className={h2}>{t("account.title")}</h2>
          <dl>
            {row(t("account.status"), label(account.status))}
            {account.deleted_at && row(t("account.deletedAt"), date(account.deleted_at))}
            {account.anonymised_at && row(t("account.anonymisedAt"), date(account.anonymised_at))}
            {row(t("account.bookingsAsGuest"), profile.bookings ? formatNumber(profile.bookings.as_guest.count, locale) : t("hidden"))}
            {row(t("account.totalSpent"), profile.bookings ? formatDzd(dzd(profile.bookings.as_guest.total_spent), locale) : t("hidden"))}
            {row(t("account.reviewsWritten"), formatNumber(profile.reviews.written_count, locale))}
            {row(t("account.reviewsReceived"), formatNumber(profile.reviews.received_count, locale))}
          </dl>
        </section>
      </div>

      {/* Host accounts and verification */}
      <section className={card} aria-labelledby="profile-hosting">
        <h2 id="profile-hosting" className={h2}>{t("hosting.title")}</h2>
        {profile.host_accounts.length === 0 ? (
          <p className="text-primary-600">{t("hosting.none")}</p>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {profile.host_accounts.map((a) => (
              <li key={a.id} className="p-4 rounded-xl bg-darnaBg-100 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/hosts/${a.id}`} className={link}>
                    {a.display_name}
                  </Link>
                  <StatusPill status={a.verification_status} size="sm" />
                </div>
                <p className="text-primary-700">
                  {tHostTypes.has(a.host_type) ? tHostTypes(a.host_type) : a.host_type}
                  {a.membership && <> · {t("hosting.memberRole", { role: code("memberRoles", a.membership.role) })}</>}
                  {a.membership && !a.membership.is_active && <> · {t("hosting.memberRemoved")}</>}
                  {a.deleted_at && <> · {t("hosting.deleted")}</>}
                </p>
                <p className="text-[11px] text-primary-600">
                  {a.approved_at ? t("hosting.approvedOn", { date: date(a.approved_at) }) : t("hosting.notApproved")}
                  {a.rating_avg !== null && <> · {t("hosting.rating", { rating: a.rating_avg.toFixed(1), count: a.review_count })}</>}
                </p>
              </li>
            ))}
          </ul>
        )}
        {profile.verification && (
          <div className="pt-3 border-t border-primary/[0.08] space-y-3">
            <h3 className="font-semibold text-primary text-xs">{t("verification.title")}</h3>
            <HostDocumentsList documents={documents} />
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Listings */}
        <section className={card} aria-labelledby="profile-listings">
          <h2 id="profile-listings" className={h2}>
            {t("listings.title", { count: profile.listings.count })}
          </h2>
          {profile.listings.results.length === 0 ? (
            <p className="text-primary-600">{t("listings.none")}</p>
          ) : (
            <ul className="divide-y divide-primary/[0.06]">
              {profile.listings.results.map((l) => (
                <li key={l.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/listings?search=${encodeURIComponent(l.title)}`} className={link}>
                    {l.title}
                  </Link>
                  <span className="flex items-center gap-2 text-primary-600">
                    {code("listingKinds", l.vertical)} · {date(l.created_at)}
                    <StatusPill status={l.status} size="sm" />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Wallets */}
        {profile.wallets && (
          <section className={card} aria-labelledby="profile-wallets">
            <h2 id="profile-wallets" className={h2}>{t("wallets.title")}</h2>
            {profile.wallets.length === 0 ? (
              <p className="text-primary-600">{t("wallets.none")}</p>
            ) : (
              <ul className="space-y-2">
                {profile.wallets.map((w) => (
                  <li key={w.host_account_id} className="p-3 rounded-xl bg-darnaBg-100">
                    <div className="flex justify-between gap-2">
                      <Link href={`/payments/wallets?host=${encodeURIComponent(w.host_account_id)}`} className={link}>
                        {w.display_name}
                      </Link>
                      <span className="font-mono font-semibold">{formatDzd(dzd(w.balance), locale)}</span>
                    </div>
                    <p className="text-[11px] text-primary-600">
                      {t("wallets.summary", {
                        topups: formatDzd(dzd(w.total_topups), locale),
                        commission: formatDzd(Math.abs(dzd(w.total_commission)), locale),
                        floor: formatDzd(dzd(w.floor), locale),
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Bookings on both sides */}
      {profile.bookings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className={card} aria-labelledby="profile-bookings-guest">
            <h2 id="profile-bookings-guest" className={h2}>
              {t("bookings.asGuest", { count: profile.bookings.as_guest.count })}
            </h2>
            {bookingList(profile.bookings.as_guest.results)}
          </section>
          <section className={card} aria-labelledby="profile-bookings-host">
            <h2 id="profile-bookings-host" className={h2}>
              {t("bookings.asHost", { count: profile.bookings.as_host.count })}
            </h2>
            {bookingList(profile.bookings.as_host.results)}
          </section>
        </div>
      )}

      {/* Reviews */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className={card} aria-labelledby="profile-reviews-written">
          <h2 id="profile-reviews-written" className={h2}>
            {t("reviews.written", { count: profile.reviews.written_count })}
          </h2>
          {reviewList(profile.reviews.written)}
        </section>
        <section className={card} aria-labelledby="profile-reviews-received">
          <h2 id="profile-reviews-received" className={h2}>
            {t("reviews.received", { count: profile.reviews.received_count })}
          </h2>
          {reviewList(profile.reviews.received)}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Moderation */}
        <section className={card} aria-labelledby="profile-moderation">
          <h2 id="profile-moderation" className={h2}>{t("moderation.title")}</h2>
          {profile.moderation.results.length === 0 ? (
            <p className="text-primary-600">{t("moderation.none")}</p>
          ) : (
            <ul className="divide-y divide-primary/[0.06]">
              {profile.moderation.results.map((c) => (
                <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="font-semibold text-primary">{c.subject_title || c.subject_type}</span>
                    <span className="text-primary-600"> · {code("caseKinds", c.kind)} · {date(c.submitted_at)}</span>
                  </span>
                  <StatusPill status={c.status} size="sm" />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Activity */}
        {profile.activity && (
          <section className={card} aria-labelledby="profile-activity">
            <div className="flex items-center justify-between gap-2">
              <h2 id="profile-activity" className={h2}>{t("activity.title")}</h2>
              <Link href="/settings/audit-log" className={link}>
                {t("activity.openLog")}
              </Link>
            </div>
            {profile.activity.length === 0 ? (
              <p className="text-primary-600">{t("activity.none")}</p>
            ) : (
              <ul className="divide-y divide-primary/[0.06]">
                {profile.activity.map((e) => (
                  <li key={e.id} className="py-2">
                    <p className="flex flex-wrap justify-between gap-2">
                      <span className="font-mono font-semibold text-primary">{e.action}</span>
                      <span className="text-primary-600">{e.occurred_at ? formatDateTime(e.occurred_at, locale) : ""}</span>
                    </p>
                    <p className="text-[11px] text-primary-600">
                      {e.actor ? e.actor.display_name : t("activity.system")} · {e.object_type}
                      {e.note ? ` · ${e.note}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
