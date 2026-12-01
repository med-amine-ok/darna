"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { BrandShieldIcon } from "@/components/icons";
import { Button, RadioGroup } from "@/components/ui";
import GeoPlacePicker, { EMPTY_GEO_PLACE, type GeoPlace } from "./GeoPlacePicker";
import { Notice, ReviewRow, StepHeader, TextField } from "./ui";

/** Number of screens of the solo host application (about you, ID, address, review). */
export const SOLO_STEPS = 4;

/** What a solo host fills in before the BLADUS team reviews the account. */
export interface SoloForm {
  fullName: string;
  birthDate: string;
  phone: string;
  idDocumentType: "national_id" | "passport" | "";
  idDocumentNumber: string;
  idDocumentUrl: string;
  place: GeoPlace;
  addressLine: string;
}

export const EMPTY_SOLO_FORM: SoloForm = {
  fullName: "",
  birthDate: "",
  phone: "",
  idDocumentType: "national_id",
  idDocumentNumber: "",
  idDocumentUrl: "",
  place: EMPTY_GEO_PLACE,
  addressLine: "",
};

const ID_NUMBER_RE = /^[A-Za-z0-9 -]{4,40}$/;
const URL_RE = /^https?:\/\/\S+$/i;

/** Age in full years on today's date, or null for a date that cannot be read. */
function ageOf(birthDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const today = new Date();
  let age = today.getFullYear() - Number(m[1]);
  const month = today.getMonth() + 1;
  if (month < Number(m[2]) || (month === Number(m[2]) && today.getDate() < Number(m[3]))) age -= 1;
  return age;
}

/**
 * First problem of one screen: the message key (hostOnboarding.solo.errors.*)
 * and the invalid field ids, or null when the screen is complete.
 */
export function soloStepProblem(step: number, form: SoloForm): { key: string; fields: string[] } | null {
  if (step === 1) {
    if (form.fullName.trim().length < 3) return { key: "fullName", fields: ["fullName"] };
    if (form.birthDate) {
      const age = ageOf(form.birthDate);
      if (age === null || age < 18 || age > 120) return { key: "birthDate", fields: ["birthDate"] };
    }
  }
  if (step === 2) {
    if (!form.idDocumentType) return { key: "idType", fields: ["idDocumentType"] };
    if (!ID_NUMBER_RE.test(form.idDocumentNumber.trim())) return { key: "idNumber", fields: ["idDocumentNumber"] };
    if (form.idDocumentUrl.trim() && !URL_RE.test(form.idDocumentUrl.trim())) return { key: "idUrl", fields: ["idDocumentUrl"] };
  }
  if (step === 3) {
    const fields = [!form.place.wilayaCode && "wilaya", !form.place.communeId && "commune", form.addressLine.trim().length < 3 && "addressLine"]
      .filter(Boolean) as string[];
    if (fields.length) return { key: "address", fields };
  }
  return null;
}

/** Field ids of the API (snake_case) mapped to the screen that holds them. */
export const SOLO_FIELD_STEP: Record<string, number> = {
  full_name: 1,
  birth_date: 1,
  phone_e164: 1,
  id_document_type: 2,
  id_document_number: 2,
  id_document_url: 2,
  commune: 3,
  address_line: 3,
};

/**
 * The screens of the solo host application. The flow chrome (header,
 * progress, footer buttons) stays in BecomeHostFlow; this renders one screen.
 */
export default function SoloApplicationSteps({
  step,
  form,
  onChange,
  invalid,
  onEdit,
  status,
  note,
}: {
  step: number;
  form: SoloForm;
  onChange: (patch: Partial<SoloForm>) => void;
  invalid: (field: string) => boolean;
  onEdit: (step: number) => void;
  /** Current verification status when resubmitting (rejected, changes_requested...). */
  status?: string;
  /** Last reason given by the BLADUS team. */
  note?: string;
}) {
  const t = useTranslations("hostOnboarding.solo");
  const card = "space-y-5 rounded-3xl bg-white p-5 shadow-e1 sm:p-6";
  const empty = t("review.empty");
  const resubmitting = status === "rejected" || status === "changes_requested";

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      {resubmitting && step === 1 && (
        <Notice icon={<BrandShieldIcon size={18} />} title={t(`resubmit.${status}`)} tone="ochre">
          {note || t("resubmit.noReason")}
        </Notice>
      )}

      {step === 1 && (
        <>
          <StepHeader eyebrow={t("eyebrow", { current: 1, total: SOLO_STEPS })} title={t("s1.title")} subtitle={t("s1.subtitle")} />
          <div className={card}>
            <TextField
              id="solo-full-name"
              label={t("fullName")}
              value={form.fullName}
              onValueChange={(fullName) => onChange({ fullName })}
              autoComplete="name"
              invalid={invalid("fullName")}
              helper={t("fullNameHelp")}
            />
            <TextField
              id="solo-birth-date"
              type="date"
              label={t("birthDate")}
              value={form.birthDate}
              onValueChange={(birthDate) => onChange({ birthDate })}
              autoComplete="bday"
              invalid={invalid("birthDate")}
              helper={t("birthDateHelp")}
            />
            <TextField
              id="solo-phone"
              type="tel"
              inputMode="tel"
              dir="ltr"
              label={t("phone")}
              value={form.phone}
              onValueChange={(phone) => onChange({ phone })}
              autoComplete="tel"
              placeholder="+213 5XX XX XX XX"
              invalid={invalid("phone")}
              helper={t("phoneHelp")}
            />
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <StepHeader eyebrow={t("eyebrow", { current: 2, total: SOLO_STEPS })} title={t("s2.title")} subtitle={t("s2.subtitle")} />
          <div className={card}>
            <RadioGroup
              legend={t("idType")}
              name="solo-id-type"
              appearance="card"
              value={form.idDocumentType}
              onChange={(value) => onChange({ idDocumentType: value === "passport" ? "passport" : "national_id" })}
              options={(["national_id", "passport"] as const).map((id) => ({
                value: id,
                label: t(`idTypes.${id}`),
              }))}
            />
            <TextField
              id="solo-id-number"
              label={t("idNumber")}
              value={form.idDocumentNumber}
              onValueChange={(idDocumentNumber) => onChange({ idDocumentNumber })}
              mono
              dir="ltr"
              autoComplete="off"
              invalid={invalid("idDocumentNumber")}
              helper={t("idNumberHelp")}
            />
            <TextField
              id="solo-id-url"
              type="url"
              inputMode="url"
              dir="ltr"
              label={t("idUrl")}
              value={form.idDocumentUrl}
              onValueChange={(idDocumentUrl) => onChange({ idDocumentUrl })}
              placeholder="https://"
              autoComplete="off"
              invalid={invalid("idDocumentUrl")}
              helper={t("idUrlHelp")}
            />
            <Notice icon={<BrandShieldIcon size={18} />} title={t("privacyTitle")} tone="olive">
              {t("privacyBody")}
            </Notice>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <StepHeader eyebrow={t("eyebrow", { current: 3, total: SOLO_STEPS })} title={t("s3.title")} subtitle={t("s3.subtitle")} />
          <div className={card}>
            <GeoPlacePicker
              idPrefix="solo"
              value={form.place}
              onChange={(place) => onChange({ place })}
              invalidWilaya={invalid("wilaya")}
              invalidCommune={invalid("commune")}
            />
            <TextField
              id="solo-address"
              label={t("address")}
              value={form.addressLine}
              onValueChange={(addressLine) => onChange({ addressLine })}
              autoComplete="street-address"
              invalid={invalid("addressLine")}
              placeholder={t("addressPlaceholder")}
            />
          </div>
        </>
      )}

      {step === 4 && (
        <>
          <StepHeader eyebrow={t("eyebrow", { current: 4, total: SOLO_STEPS })} title={t("s4.title")} subtitle={t("s4.subtitle")} />
          <div className={card}>
            <dl className="divide-y divide-primary/[0.06]">
              <ReviewRow label={t("fullName")}>{form.fullName || empty}</ReviewRow>
              <ReviewRow label={t("birthDate")}>{form.birthDate || empty}</ReviewRow>
              <ReviewRow label={t("phone")}>
                <span dir="ltr">{form.phone || t("review.verifiedPhone")}</span>
              </ReviewRow>
              <ReviewRow label={t("idType")}>
                {form.idDocumentType ? t(`idTypes.${form.idDocumentType}`) : empty}
              </ReviewRow>
              <ReviewRow label={t("idNumber")}>
                <span dir="ltr">{form.idDocumentNumber || empty}</span>
              </ReviewRow>
              <ReviewRow label={t("idUrl")}>{form.idDocumentUrl ? t("review.linkGiven") : t("review.noLink")}</ReviewRow>
              <ReviewRow label={t("review.place")}>
                {[form.addressLine, form.place.communeName, form.place.wilayaName].filter(Boolean).join(", ") || empty}
              </ReviewRow>
            </dl>
            <div className="flex flex-wrap gap-2 border-t border-primary/[0.08] pt-4">
              <Button type="button" variant="tertiary" size="sm" onClick={() => onEdit(1)}>
                {t("review.editAbout")}
              </Button>
              <Button type="button" variant="tertiary" size="sm" onClick={() => onEdit(2)}>
                {t("review.editId")}
              </Button>
              <Button type="button" variant="tertiary" size="sm" onClick={() => onEdit(3)}>
                {t("review.editAddress")}
              </Button>
            </div>
            <Notice icon={<BrandShieldIcon size={18} />} title={t("review.nextTitle")} tone="ochre">
              {t("review.nextBody")}
            </Notice>
          </div>
        </>
      )}
    </div>
  );
}
