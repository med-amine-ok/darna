import "server-only";

import type { DataRequest, GuestStatus, GuestUser } from "@/lib/types";

export type { DataRequest };
import { dzd, type ApiMoney } from "./mapping";
import type { ApiHostDocument } from "./hosts";

/** Backend AdminUser (apps/accounts/serializers.py AdminUserSerializer). */
export interface ApiAdminUser {
  id: string;
  display_name: string;
  email: string | null;
  phone_e164: string | null;
  email_verified: boolean;
  phone_verified: boolean;
  status: "active" | "suspended" | "banned" | "deleted";
  is_host: boolean;
  host_account_ids: string[];
  booking_count: number;
  total_booked: ApiMoney | null;
  open_flags: number;
  date_joined: string;
  last_login_at: string | null;
  deleted_at: string | null;
}

/** Backend DataSubjectRequestAdmin. */
export interface ApiDataRequest {
  id: string;
  kind: string;
  status: string;
  due_at: string | null;
  created_at: string;
  completed_at: string | null;
  export_url: string | null;
  user: { id: string; display_name: string } | null;
  notes: string | null;
  handled_by: { id: string; display_name: string } | null;
}


export function toGuestUser(raw: ApiAdminUser): GuestUser {
  const status: GuestStatus = raw.deleted_at ? "deleted" : raw.status;
  return {
    id: raw.id,
    name: raw.display_name || raw.email || raw.phone_e164 || raw.id.slice(0, 8),
    email: raw.email || "",
    phone: raw.phone_e164 || undefined,
    status,
    // AdminUser does not say whether the person also books as a guest: a host shows as "both".
    role: raw.is_host ? "both" : "guest",
    emailVerified: raw.email_verified,
    idVerified: raw.phone_verified,
    preferredLanguage: "fr",
    bookingsCount: raw.booking_count ?? 0,
    totalSpentDzd: dzd(raw.total_booked),
    walletBalanceDzd: 0,
    reviewsWrittenCount: 0,
    favoritesCount: 0,
    joinedAt: raw.date_joined,
    lastActiveAt: raw.last_login_at || raw.date_joined,
    isFlagged: (raw.open_flags ?? 0) > 0,
    adminNotes: [],
  };
}

export function toDataRequest(raw: ApiDataRequest): DataRequest {
  return {
    id: raw.id,
    kind: raw.kind,
    status: raw.status,
    dueAt: raw.due_at,
    createdAt: raw.created_at,
    completedAt: raw.completed_at,
    userId: raw.user?.id ?? null,
    userName: raw.user?.display_name || "",
    notes: raw.notes,
    handledBy: raw.handled_by?.display_name ?? null,
  };
}

// ---- Full profile (GET /admin/users/{id}/profile, apps/trust/admin_user_profile.py) ----

type Iso = string | null;
type Named = { id: string | null; display_name: string };

export interface ApiProfileBooking {
  id: string;
  reference: string;
  title: string;
  status: string;
  check_in: Iso;
  check_out: Iso;
  guests: number;
  total: ApiMoney | null;
  created_at: Iso;
  listing_id: string | null;
  counterpart: Named & { kind: "host" | "guest" };
}

export interface ApiProfileReview {
  id: string;
  author_role: string;
  rating: number;
  comment: string;
  status: string;
  submitted_at: Iso;
  listing_id: string | null;
  host_account_id: string;
  author: Named;
}

/**
 * Sections are null when the staff member lacks their permission
 * (verification: hosts.view, bookings: bookings.view, wallets: wallets.view,
 * activity: audit.view).
 */
export interface ApiAdminUserProfile {
  identity: {
    id: string;
    display_name: string;
    first_name: string;
    last_name: string;
    full_name_ar: string;
    handle: string | null;
    avatar_url: string | null;
    bio: string;
    spoken_languages: string[];
    preferred_locale: string;
    date_of_birth: Iso;
    date_joined: Iso;
    last_login_at: Iso;
    profile_completed_at: Iso;
  };
  contact: {
    email: string | null;
    email_verified: boolean;
    email_verified_at: Iso;
    phone_e164: string | null;
    phone_verified: boolean;
    phone_verified_at: Iso;
    address_line: string | null;
    commune: { id: number; name_fr: string; name_ar: string } | null;
    wilaya: { code: number; name_en: string; name_fr: string; name_ar: string } | null;
    social_accounts: { provider: string; email: string | null; last_login_at: Iso }[];
  };
  account: { status: GuestStatus; deleted_at: Iso; anonymised_at: Iso; is_staff: boolean };
  roles: { guest: boolean; host: boolean; organization_member: boolean; staff: boolean };
  host_accounts: {
    id: string;
    kind: string;
    host_type: string;
    display_name: string;
    verification_status: string;
    is_approved: boolean;
    approved_at: Iso;
    submitted_at: Iso;
    deleted_at: Iso;
    rating_avg: number | null;
    review_count: number;
    organization: { id: string; slug: string; display_name: string; business_category: string } | null;
    membership: { role: string; is_active: boolean; joined_at: Iso; removed_at: Iso } | null;
  }[];
  verification: {
    email_verified: boolean;
    phone_verified: boolean;
    documents: (ApiHostDocument & { host_account_id: string })[];
  } | null;
  listings: {
    count: number;
    results: { id: string; title: string; status: string; vertical: string; host_account_id: string; created_at: Iso; deleted_at: Iso }[];
  };
  bookings: {
    as_guest: { count: number; total_spent: ApiMoney | null; results: ApiProfileBooking[] };
    as_host: { count: number; total_booked: ApiMoney | null; results: ApiProfileBooking[] };
  } | null;
  reviews: { written_count: number; received_count: number; written: ApiProfileReview[]; received: ApiProfileReview[] };
  wallets: {
    host_account_id: string;
    display_name: string;
    balance: ApiMoney | null;
    floor: ApiMoney | null;
    state: string;
    total_topups: ApiMoney | null;
    total_commission: ApiMoney | null;
    last_entry_at: Iso;
  }[] | null;
  moderation: {
    open_count: number;
    results: { id: string; kind: string; status: string; priority: string; subject_type: string; subject_title: string; submitted_at: Iso; outcome: string | null }[];
  };
  activity: {
    id: number;
    occurred_at: Iso;
    action: string;
    actor_kind: string;
    actor: Named | null;
    object_type: string;
    object_id: string;
    note: string | null;
  }[] | null;
}
