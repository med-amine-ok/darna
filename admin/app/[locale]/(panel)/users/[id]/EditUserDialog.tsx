"use client";

import React, { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/navigation";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { listWilayaCommunes, updateUserDetails } from "@/lib/actions/users";
import { unwrap } from "@/lib/actions/result";
import { WILAYAS, getWilayaLabel } from "@/lib/utils/wilayas";

/** Current values of the person, as shown on the profile page. */
export interface EditableUser {
  id: string;
  firstName: string;
  lastName: string;
  fullNameAr: string;
  handle: string | null;
  email: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  preferredLocale: string;
  addressLine: string | null;
  communeId: number | null;
  wilayaCode: number | null;
  bio: string;
}

type Form = {
  first_name_latin: string;
  last_name_latin: string;
  full_name_ar: string;
  handle: string;
  email: string;
  phone_e164: string;
  date_of_birth: string;
  preferred_locale: string;
  address_line: string;
  wilaya: string;
  home_commune: string;
  bio: string;
};

const selectClass =
  "w-full rounded-xl bg-white border border-primary/[0.12] hover:border-primary/25 focus:border-primary-600 focus:outline-none focus:ring-4 focus:ring-primary/[0.08] text-base sm:text-sm min-h-[44px] sm:min-h-[40px] text-primary-900 px-3.5 py-2";
const labelClass = "block text-meta font-semibold text-primary-800";

function initialForm(user: EditableUser): Form {
  return {
    first_name_latin: user.firstName,
    last_name_latin: user.lastName,
    full_name_ar: user.fullNameAr,
    handle: user.handle ?? "",
    email: user.email ?? "",
    phone_e164: user.phone ?? "",
    date_of_birth: user.dateOfBirth ? user.dateOfBirth.slice(0, 10) : "",
    preferred_locale: user.preferredLocale || "fr",
    address_line: user.addressLine ?? "",
    wilaya: user.wilayaCode ? String(user.wilayaCode) : "",
    home_commune: user.communeId ? String(user.communeId) : "",
    bio: user.bio,
  };
}

/**
 * Staff form to correct a person's details (PATCH /admin/users/{id}, users.edit).
 * Only the fields that changed are sent. A new email or phone loses its
 * confirmed mark on the backend, which the form says before saving.
 * Mount it only while open: it starts from the person's current values each time.
 */
export default function EditUserDialog({ user, isOpen, onClose }: { user: EditableUser; isOpen: boolean; onClose: () => void }) {
  const t = useTranslations("userProfile.edit");
  const tId = useTranslations("userProfile.identity");
  const tContact = useTranslations("userProfile.contact");
  const locale = useLocale();
  const router = useRouter();
  const { success, error } = useToast();
  const [form, setForm] = useState<Form>(() => initialForm(user));
  // Communes of the chosen wilaya, kept with the wilaya they belong to.
  const [loaded, setLoaded] = useState<{ wilaya: string; list: { id: number; name: string }[] }>({ wilaya: "", list: [] });
  const communes = loaded.wilaya === form.wilaya ? loaded.list : [];
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!form.wilaya) return;
    let cancelled = false;
    const wilaya = form.wilaya;
    listWilayaCommunes(Number(wilaya)).then((res) => {
      if (!cancelled) setLoaded({ wilaya, list: res.ok ? res.data : [] });
    });
    return () => {
      cancelled = true;
    };
  }, [form.wilaya]);

  const set = (field: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({
      ...prev,
      [field]: e.target.value,
      ...(field === "wilaya" ? { home_commune: "" } : {}),
    }));

  const start = initialForm(user);
  const changed = (Object.keys(form) as (keyof Form)[]).filter((k) => k !== "wilaya" && form[k] !== start[k]);
  const contactChanged = changed.includes("email") || changed.includes("phone_e164");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changed.length === 0) {
      onClose();
      return;
    }
    const patch: Record<string, unknown> = {};
    for (const key of changed) {
      if (key === "home_commune") patch.home_commune = form.home_commune ? Number(form.home_commune) : null;
      else patch[key] = form[key];
    }
    setSaving(true);
    try {
      unwrap(await updateUserDetails(user.id, patch));
      success(t("saved"));
      onClose();
      router.refresh();
    } catch (err) {
      error(t("failed"), err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t("title")}
      description={t("description")}
      size="lg"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            {t("cancel")}
          </Button>
          <Button type="submit" form="edit-user-form" size="sm" disabled={saving || changed.length === 0}>
            {saving ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <form id="edit-user-form" onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label={tId("firstName")} value={form.first_name_latin} onChange={set("first_name_latin")} maxLength={80} />
          <Input label={tId("lastName")} value={form.last_name_latin} onChange={set("last_name_latin")} maxLength={80} />
          <Input label={tId("nameAr")} value={form.full_name_ar} onChange={set("full_name_ar")} maxLength={160} dir="rtl" />
          <Input
            label={tId("handle")}
            value={form.handle}
            onChange={set("handle")}
            maxLength={30}
            dir="ltr"
            helperText={t("handleHelp")}
          />
          <Input label={tContact("email")} type="email" value={form.email} onChange={set("email")} maxLength={254} dir="ltr" />
          <Input
            label={tContact("phone")}
            type="tel"
            value={form.phone_e164}
            onChange={set("phone_e164")}
            maxLength={16}
            dir="ltr"
            placeholder="+213551234567"
          />
          <Input label={tId("birthDate")} type="date" value={form.date_of_birth} onChange={set("date_of_birth")} />
          <div className="space-y-1.5">
            <label htmlFor="edit-user-locale" className={labelClass}>{tId("locale")}</label>
            <select id="edit-user-locale" className={selectClass} value={form.preferred_locale} onChange={set("preferred_locale")}>
              <option value="fr">Français</option>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-user-wilaya" className={labelClass}>{tContact("wilaya")}</label>
            <select id="edit-user-wilaya" className={selectClass} value={form.wilaya} onChange={set("wilaya")}>
              <option value="">{t("noneOption")}</option>
              {WILAYAS.map((w) => (
                <option key={w.code} value={String(Number(w.code))}>
                  {w.code} · {getWilayaLabel(w, locale)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-user-commune" className={labelClass}>{tContact("commune")}</label>
            <select
              id="edit-user-commune"
              className={selectClass}
              value={form.home_commune}
              onChange={set("home_commune")}
              disabled={!form.wilaya}
            >
              <option value="">{t("noneOption")}</option>
              {communes.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
          </div>
        </div>
        <Input label={tContact("address")} value={form.address_line} onChange={set("address_line")} maxLength={255} />
        <div className="space-y-1.5">
          <label htmlFor="edit-user-bio" className={labelClass}>{t("bio")}</label>
          <textarea
            id="edit-user-bio"
            className={`${selectClass} min-h-[88px]`}
            value={form.bio}
            onChange={set("bio")}
            maxLength={500}
          />
        </div>
        {contactChanged && (
          <p role="note" className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
            {t("contactWarning")}
          </p>
        )}
      </form>
    </Dialog>
  );
}
