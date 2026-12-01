"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Select, Switch } from "@/components/ui";
import { TextField, ToggleChip } from "./ui";

/**
 * Search facts a host sets while creating an offer (backend
 * catalog/attributes.py and the vehicle / experience detail rows). The
 * search filters read exactly these values, so an offer without them is
 * never found by those filters.
 */
export interface ListingAttributes {
  // home
  smokingAllowed: boolean;
  // hotel and hostel
  board: "" | "room_only" | "breakfast" | "half_board" | "full_board" | "all_inclusive";
  // experience
  languages: string[];
  privateOnly: boolean;
  wheelchairAccessible: boolean;
  // vehicle
  make: string;
  model: string;
  year: string;
  transmission: "manual" | "automatic";
  fuel: "petrol" | "diesel" | "hybrid" | "electric" | "lpg";
  vehicleClass: "" | "economy" | "compact" | "sedan" | "suv" | "4x4" | "van" | "minibus" | "luxury";
  driver: "without" | "with" | "both";
  delivery: boolean;
  dailyKmLimit: string;
  driverMinAge: string;
  depositDzd: string;
}

export const DEFAULT_LISTING_ATTRIBUTES: ListingAttributes = {
  smokingAllowed: false,
  board: "",
  languages: ["fr", "ar"],
  privateOnly: false,
  wheelchairAccessible: false,
  make: "",
  model: "",
  year: "",
  transmission: "manual",
  fuel: "petrol",
  vehicleClass: "",
  driver: "without",
  delivery: false,
  dailyKmLimit: "",
  driverMinAge: "25",
  depositDzd: "",
};

const LANGUAGES = ["ar", "fr", "en", "es", "de", "it"] as const;
const BOARDS = ["room_only", "breakfast", "half_board", "full_board", "all_inclusive"] as const;
const CLASSES = ["economy", "compact", "sedan", "suv", "4x4", "van", "minibus", "luxury"] as const;
const FUELS = ["petrol", "diesel", "hybrid", "electric", "lpg"] as const;
const DRIVERS = ["without", "with", "both"] as const;

const toInt = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : undefined);

/** Listing payload keys (lib/data/listings.ts listingWriteBody) for the attributes of one vertical. */
export function attributesPayload(vertical: string, a: ListingAttributes): Record<string, unknown> {
  if (vertical === "home") return { attributes: { smoking_allowed: a.smokingAllowed } };
  if (vertical === "hotel" || vertical === "hostel") return a.board ? { attributes: { board: a.board } } : {};
  if (vertical === "experience") {
    return {
      attributes: { private: a.privateOnly, wheelchair_accessible: a.wheelchairAccessible },
      experienceLanguages: a.languages,
    };
  }
  if (vertical === "vehicle") {
    return {
      attributes: {
        driver: a.driver,
        delivery: a.delivery,
        ...(a.vehicleClass ? { vehicle_class: a.vehicleClass } : {}),
      },
      make: a.make.trim(),
      model: a.model.trim(),
      year: toInt(a.year),
      transmission: a.transmission,
      fuelType: a.fuel,
      dailyKmLimit: toInt(a.dailyKmLimit),
      driverMinAge: toInt(a.driverMinAge),
      securityDeposit: toInt(a.depositDzd),
    };
  }
  return {};
}

/** First problem of the vehicle facts (message key in hostOnboarding.attributes.errors), or null. */
export function attributesProblem(vertical: string, a: ListingAttributes): { key: string; fields: string[] } | null {
  if (vertical !== "vehicle") return null;
  const year = toInt(a.year);
  const fields = [!a.make.trim() && "make", !a.model.trim() && "model", !(year && year >= 1950 && year <= 2100) && "year"]
    .filter(Boolean) as string[];
  if (fields.length) return { key: "vehicle", fields };
  const age = toInt(a.driverMinAge);
  if (a.driverMinAge.trim() && !(age && age >= 18 && age <= 99)) return { key: "driverAge", fields: ["driverMinAge"] };
  return null;
}

export default function ListingAttributesFields({
  vertical,
  value,
  onChange,
  invalid,
}: {
  vertical: string;
  value: ListingAttributes;
  onChange: (patch: Partial<ListingAttributes>) => void;
  invalid: (field: string) => boolean;
}) {
  const t = useTranslations("hostOnboarding.attributes");
  const card = "space-y-5 rounded-3xl bg-white p-5 shadow-e1 sm:p-6";

  if (vertical === "home") {
    return (
      <div className={card}>
        <p className="text-title text-primary-900">{t("title")}</p>
        <Switch
          id="attr-smoking"
          label={t("smoking")}
          description={t("smokingHelp")}
          checked={value.smokingAllowed}
          onCheckedChange={(smokingAllowed) => onChange({ smokingAllowed })}
        />
      </div>
    );
  }

  if (vertical === "hotel" || vertical === "hostel") {
    return (
      <div className={card}>
        <p className="text-title text-primary-900">{t("title")}</p>
        <Select
          id="attr-board"
          label={t("board")}
          value={value.board}
          onChange={(e) => onChange({ board: e.target.value as ListingAttributes["board"] })}
        >
          <option value="">{t("boardNone")}</option>
          {BOARDS.map((b) => (
            <option key={b} value={b}>
              {t(`boards.${b}`)}
            </option>
          ))}
        </Select>
      </div>
    );
  }

  if (vertical === "experience") {
    return (
      <div className={card}>
        <p className="text-title text-primary-900">{t("title")}</p>
        <div role="group" aria-labelledby="attr-languages-label" className="space-y-2">
          <p id="attr-languages-label" className="text-meta font-semibold text-primary-700">
            {t("languages")}
          </p>
          <div className="flex flex-wrap gap-2">
            {LANGUAGES.map((code) => {
              const on = value.languages.includes(code);
              return (
                <ToggleChip
                  key={code}
                  pressed={on}
                  onToggle={() =>
                    onChange({ languages: on ? value.languages.filter((l) => l !== code) : [...value.languages, code] })
                  }
                >
                  {t(`languageNames.${code}`)}
                </ToggleChip>
              );
            })}
          </div>
        </div>
        <Switch
          id="attr-private"
          label={t("private")}
          description={t("privateHelp")}
          checked={value.privateOnly}
          onCheckedChange={(privateOnly) => onChange({ privateOnly })}
        />
        <Switch
          id="attr-wheelchair"
          label={t("wheelchair")}
          description={t("wheelchairHelp")}
          checked={value.wheelchairAccessible}
          onCheckedChange={(wheelchairAccessible) => onChange({ wheelchairAccessible })}
        />
      </div>
    );
  }

  if (vertical === "vehicle") {
    return (
      <div className={card}>
        <p className="text-title text-primary-900">{t("vehicleTitle")}</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField id="attr-make" label={t("make")} value={value.make} onValueChange={(make) => onChange({ make })} invalid={invalid("make")} />
          <TextField id="attr-model" label={t("model")} value={value.model} onValueChange={(model) => onChange({ model })} invalid={invalid("model")} />
          <TextField
            id="attr-year"
            type="number"
            inputMode="numeric"
            label={t("year")}
            value={value.year}
            onValueChange={(year) => onChange({ year })}
            invalid={invalid("year")}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Select
            id="attr-transmission"
            label={t("transmission")}
            value={value.transmission}
            onChange={(e) => onChange({ transmission: e.target.value === "automatic" ? "automatic" : "manual" })}
          >
            <option value="manual">{t("transmissions.manual")}</option>
            <option value="automatic">{t("transmissions.automatic")}</option>
          </Select>
          <Select
            id="attr-fuel"
            label={t("fuel")}
            value={value.fuel}
            onChange={(e) => onChange({ fuel: e.target.value as ListingAttributes["fuel"] })}
          >
            {FUELS.map((f) => (
              <option key={f} value={f}>
                {t(`fuels.${f}`)}
              </option>
            ))}
          </Select>
          <Select
            id="attr-class"
            label={t("vehicleClass")}
            value={value.vehicleClass}
            onChange={(e) => onChange({ vehicleClass: e.target.value as ListingAttributes["vehicleClass"] })}
          >
            <option value="">{t("classNone")}</option>
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {t(`classes.${c}`)}
              </option>
            ))}
          </Select>
        </div>
        <Select
          id="attr-driver"
          label={t("driver")}
          value={value.driver}
          onChange={(e) => onChange({ driver: e.target.value as ListingAttributes["driver"] })}
        >
          {DRIVERS.map((d) => (
            <option key={d} value={d}>
              {t(`drivers.${d}`)}
            </option>
          ))}
        </Select>
        <Switch
          id="attr-delivery"
          label={t("delivery")}
          description={t("deliveryHelp")}
          checked={value.delivery}
          onCheckedChange={(delivery) => onChange({ delivery })}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField
            id="attr-km"
            type="number"
            inputMode="numeric"
            label={t("kmLimit")}
            helper={t("kmLimitHelp")}
            value={value.dailyKmLimit}
            onValueChange={(dailyKmLimit) => onChange({ dailyKmLimit })}
          />
          <TextField
            id="attr-age"
            type="number"
            inputMode="numeric"
            label={t("driverAge")}
            value={value.driverMinAge}
            onValueChange={(driverMinAge) => onChange({ driverMinAge })}
            invalid={invalid("driverMinAge")}
          />
          <TextField
            id="attr-deposit"
            type="number"
            inputMode="numeric"
            label={t("deposit")}
            helper={t("depositHelp")}
            value={value.depositDzd}
            onValueChange={(depositDzd) => onChange({ depositDzd })}
          />
        </div>
      </div>
    );
  }
  return null;
}
