"use client";

import React from "react";
import { useTranslations } from "next-intl";
import GeoPlacePicker, { type GeoPlace } from "./GeoPlacePicker";
import { TextField } from "./ui";

/** Meeting point and times of an experience (or departure point of a circuit). */
export interface MeetingInfo {
  place: GeoPlace;
  address: string;
  startTime: string;
  endTime: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minutes between two "HH:MM" times, or null. */
export function minutesBetween(start: string, end: string): number | null {
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

/**
 * First problem of the meeting point screen: the message key
 * (hostOnboarding.meeting.errors.*) and the invalid field ids, or null.
 * `needsEnd`: experiences need an end time (the duration comes from it).
 */
export function meetingProblem(info: MeetingInfo, needsEnd = true): { key: string; fields: string[] } | null {
  const place = [!info.place.wilayaCode && "meetingWilaya", !info.place.communeId && "meetingCommune"].filter(Boolean) as string[];
  if (place.length) return { key: "place", fields: place };
  if (info.address.trim().length < 3) return { key: "address", fields: ["meetingAddress"] };
  if (!TIME_RE.test(info.startTime)) return { key: "startTime", fields: ["startTime"] };
  if (needsEnd) {
    const minutes = minutesBetween(info.startTime, info.endTime);
    if (minutes === null) return { key: "endTime", fields: ["endTime"] };
    if (minutes < 15) return { key: "endAfterStart", fields: ["endTime"] };
  }
  return null;
}

/**
 * Where and when guests meet the host: wilaya and commune from /geo, the
 * address of the meeting point, a "use my current location" pin with a map
 * preview, the start time and the end time.
 */
export default function ExperienceMeetingFields({
  idPrefix,
  value,
  onChange,
  invalid,
  endLabel,
}: {
  idPrefix: string;
  value: MeetingInfo;
  onChange: (patch: Partial<MeetingInfo>) => void;
  invalid: (field: string) => boolean;
  /** Label of the second time ("End time" for experiences, "Return time" for circuits). */
  endLabel?: string;
}) {
  const t = useTranslations("hostOnboarding.meeting");
  const minutes = minutesBetween(value.startTime, value.endTime);
  return (
    <div className="space-y-5">
      <GeoPlacePicker
        idPrefix={idPrefix}
        value={value.place}
        onChange={(place) => onChange({ place })}
        invalidWilaya={invalid("meetingWilaya")}
        invalidCommune={invalid("meetingCommune")}
        allowCurrentLocation
        showMap
      />
      <TextField
        id={`${idPrefix}-meeting-address`}
        label={t("address")}
        value={value.address}
        onValueChange={(address) => onChange({ address })}
        placeholder={t("addressPlaceholder")}
        invalid={invalid("meetingAddress")}
        helper={t("addressHelp")}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          id={`${idPrefix}-start-time`}
          type="time"
          label={t("startTime")}
          value={value.startTime}
          onValueChange={(startTime) => onChange({ startTime })}
          invalid={invalid("startTime")}
          dir="ltr"
        />
        <TextField
          id={`${idPrefix}-end-time`}
          type="time"
          label={endLabel ?? t("endTime")}
          value={value.endTime}
          onValueChange={(endTime) => onChange({ endTime })}
          invalid={invalid("endTime")}
          dir="ltr"
          helper={
            minutes !== null && minutes > 0
              ? t("duration", { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
              : undefined
          }
        />
      </div>
    </div>
  );
}
