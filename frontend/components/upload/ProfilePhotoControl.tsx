"use client";

import React, { useRef } from "react";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import type { User } from "@/types";
import { setAvatarAction } from "@/app/actions/account";
import { useActionError } from "@/hook/useActionError";
import { useUpload } from "@/lib/upload/client";
import { IMAGE_ACCEPT } from "@/lib/upload/rules";
import { IconButton } from "@/components/ui";
import { BrandCameraIcon, BrandTrashIcon } from "@/components/icons";

/**
 * Change or remove my profile photo: pick a picture, it is uploaded (checked,
 * compressed to WebP, stored on Cloudinary) and set with PATCH /me.
 */
export default function ProfilePhotoControl({
  hasPhoto,
  onChanged,
}: {
  hasPhoto: boolean;
  onChanged: (user: User) => void;
}) {
  const t = useTranslations("uploads");
  const tProfile = useTranslations("profile");
  const errorText = useActionError();
  const input = useRef<HTMLInputElement>(null);
  const { upload, busy, progress } = useUpload("avatar");
  const [saving, setSaving] = React.useState(false);

  const apply = async (mediaId: string | null) => {
    setSaving(true);
    try {
      const result = await setAvatarAction(mediaId);
      if (!result.ok) {
        toast.error(errorText(result));
        return;
      }
      onChanged(result.data);
      toast.success(mediaId ? t("avatarUpdated") : t("avatarRemoved"));
    } finally {
      setSaving(false);
    }
  };

  const onPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const result = await upload(file);
    if (!result.ok) {
      toast.error(errorText(result));
      return;
    }
    await apply(result.data.id);
  };

  const working = busy || saving;

  return (
    <div className="flex items-center gap-1.5">
      <input ref={input} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} onChange={onPick} />
      <IconButton
        label={busy ? t("uploading", { progress }) : tProfile("page.changePhoto")}
        variant="secondary"
        size="sm"
        loading={working}
        icon={<BrandCameraIcon size={16} />}
        onClick={() => input.current?.click()}
      />
      {hasPhoto && (
        <IconButton
          label={t("removePhoto")}
          variant="tertiary"
          size="sm"
          disabled={working}
          icon={<BrandTrashIcon size={16} />}
          onClick={() => apply(null)}
        />
      )}
    </div>
  );
}
