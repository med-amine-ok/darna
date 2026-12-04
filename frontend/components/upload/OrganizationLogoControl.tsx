"use client";

import React, { useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import type { Organization } from "@/types";
import { setOrganizationLogoAction } from "@/app/actions/organizations";
import { useActionError } from "@/hook/useActionError";
import { useUpload } from "@/lib/upload/client";
import { IMAGE_ACCEPT } from "@/lib/upload/rules";
import { Button, Card } from "@/components/ui";
import { BrandBuildingIcon, BrandCameraIcon, BrandTrashIcon } from "@/components/icons";

/**
 * Organisation logo: pick a picture, it is uploaded (checked, compressed to
 * WebP, public) and set with PATCH /host/organization; remove clears it.
 */
export default function OrganizationLogoControl({
  organization,
  hostAccountId,
  canEdit,
  onChanged,
}: {
  organization: Organization;
  hostAccountId?: string | null;
  canEdit: boolean;
  onChanged: (org: Organization) => void;
}) {
  const t = useTranslations("uploads");
  const errorText = useActionError();
  const input = useRef<HTMLInputElement>(null);
  const { upload, busy, progress } = useUpload("logo");
  const [saving, setSaving] = useState(false);
  const logo = organization.logo || null;

  const apply = async (mediaId: string | null) => {
    setSaving(true);
    try {
      const result = await setOrganizationLogoAction(mediaId);
      if (!result.ok) {
        toast.error(errorText(result));
        return;
      }
      onChanged({ ...organization, ...result.data });
      toast.success(mediaId ? t("logoUpdated") : t("logoRemoved"));
    } finally {
      setSaving(false);
    }
  };

  const onPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const result = await upload(file, hostAccountId ?? null);
    if (!result.ok) {
      toast.error(errorText(result));
      return;
    }
    await apply(result.data.id);
  };

  const working = busy || saving;

  return (
    <Card as="section" padding="md" radius="3xl" className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-secondary-100 text-secondary-800">
        {logo ? (
          <Image src={logo} alt={organization.name} fill sizes="80px" className="object-cover" />
        ) : (
          <span aria-hidden="true" className="flex h-full w-full items-center justify-center">
            <BrandBuildingIcon size={32} />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="text-title text-primary-900">{t("logoTitle")}</h2>
        <p className="mt-0.5 text-meta text-primary-600">{t("logoHint")}</p>
        {busy && (
          <p role="status" aria-live="polite" className="mt-1 text-meta font-semibold text-primary-800">
            {t("uploading", { progress })}
          </p>
        )}
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} onChange={onPick} />
          <Button
            variant="secondary"
            size="sm"
            loading={working}
            leadingIcon={<BrandCameraIcon size={16} aria-hidden="true" />}
            onClick={() => input.current?.click()}
          >
            {logo ? t("replace") : t("choosePhoto")}
          </Button>
          {logo && (
            <Button
              variant="tertiary"
              size="sm"
              disabled={working}
              leadingIcon={<BrandTrashIcon size={16} aria-hidden="true" />}
              onClick={() => apply(null)}
            >
              {t("remove")}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
