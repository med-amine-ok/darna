"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import type { Listing } from "@/types";
import { getMyListingPhotosAction, saveMyListingPhotosAction } from "@/app/actions/listings";
import { useActionError } from "@/hook/useActionError";
import { useGalleryUploads } from "@/lib/upload/client";
import { IMAGE_ACCEPT, MAX_LISTING_PHOTOS } from "@/lib/upload/rules";
import { Badge, Button, Dialog, DialogFooter, IconButton, cn } from "@/components/ui";
import {
  BrandCameraIcon,
  BrandChevronLeftIcon,
  BrandChevronRightIcon,
  BrandStarIcon,
  BrandTrashIcon,
} from "@/components/icons";

/** Photos a listing needs before it can be published (BR-MED-01). */
const MIN_PUBLISH_PHOTOS = 4;
const MAX_PHOTOS = MAX_LISTING_PHOTOS;

type Item = { ref: string; url: string };

/**
 * Photo manager of an existing listing: upload new photos (checked and
 * compressed by the API), remove, reorder, choose the cover (the first one),
 * then save with PUT /host/listings/{id}/photos.
 */
export default function ListingPhotoManager({
  listing,
  onClose,
  onSaved,
}: {
  listing: Listing | null;
  onClose: () => void;
  onSaved: (listing: Listing | null) => void;
}) {
  const t = useTranslations("hostListings");
  const tUploads = useTranslations("uploads");
  const errorText = useActionError();
  const uploads = useGalleryUploads("listing_photo");
  const fileInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const listingId = listing?.id ?? null;

  useEffect(() => {
    if (!listingId) return;
    let cancelled = false;
    setItems([]);
    setLoading(true);
    getMyListingPhotosAction(listingId)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) setItems(result.data.map(({ ref, url }) => ({ ref, url })));
        else toast.error(errorText(result));
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // errorText changes identity on each render; loading depends on the listing only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingId]);

  const uploading = uploads.state !== null;
  const busy = saving || uploading;

  const addFiles = async (files: File[]) => {
    const room = MAX_PHOTOS - items.length;
    if (room <= 0) {
      toast.error(t("photosModal.full", { max: MAX_PHOTOS }));
      return;
    }
    const picked = files.slice(0, room);
    if (files.length > room) toast.info(t("photosModal.full", { max: MAX_PHOTOS }));
    const failures = await uploads.addFiles(picked, (media) =>
      setItems((prev) => [...prev, { ref: media.id, url: media.url as string }])
    );
    if (failures.length > 0) {
      toast.error(
        failures.length === picked.length
          ? errorText(failures[0])
          : `${errorText(failures[0])} ${tUploads("someFailed", { count: failures.length })}`
      );
    }
  };

  const move = (index: number, delta: number) =>
    setItems((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const makeCover = (index: number) =>
    setItems((prev) => [prev[index], ...prev.filter((_, i) => i !== index)]);

  const remove = (index: number) => setItems((prev) => prev.filter((_, i) => i !== index));

  const save = async () => {
    if (!listingId) return;
    if (items.length === 0) {
      toast.error(t("photosModal.needOne"));
      return;
    }
    setSaving(true);
    try {
      const result = await saveMyListingPhotosAction(
        listingId,
        items.map((i) => i.ref)
      );
      if (!result.ok) {
        toast.error(errorText(result));
        return;
      }
      toast.success(t("toast.photosSaved"));
      onSaved(result.data.listing);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const status = uploads.state
    ? `${tUploads("uploading", { progress: uploads.state.progress })} (${uploads.state.index}/${uploads.state.total})`
    : null;

  return (
    <Dialog
      isOpen={Boolean(listing)}
      onClose={onClose}
      busy={busy}
      size="lg"
      showClose
      title={t("photosModal.title")}
      description={listing?.title}
    >
      <div className="space-y-4">
        <div
          className={cn(
            "flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition-colors",
            dragOver ? "border-primary-700 bg-primary-50" : "border-primary-200 bg-darnaBg"
          )}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const files = Array.from(e.dataTransfer.files ?? []);
            if (files.length > 0 && !busy) void addFiles(files);
          }}
        >
          <input
            ref={fileInput}
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length > 0) void addFiles(files);
            }}
          />
          <p className="text-body text-primary-800">{tUploads("dropPhotos")}</p>
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            leadingIcon={<BrandCameraIcon size={18} />}
          >
            {tUploads("choosePhotos")}
          </Button>
          <p className="text-meta text-primary-500">{tUploads("photoTypes", { max: 15 })}</p>
          {status && (
            <p role="status" aria-live="polite" className="text-meta font-semibold text-primary-800">
              {status}
            </p>
          )}
        </div>

        {loading ? (
          <p className="text-meta text-primary-600">{t("photosModal.loading")}</p>
        ) : items.length === 0 ? (
          <p className="text-meta text-primary-600">{t("photosModal.empty")}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {items.map((item, index) => (
              <li key={item.ref} className="overflow-hidden rounded-2xl border border-primary-100 bg-white">
                <div className="relative aspect-[4/3] bg-primary-50">
                  <Image src={item.url} alt={t("photosModal.photoAlt", { n: index + 1 })} fill sizes="200px" className="object-cover" />
                  {index === 0 && (
                    <span className="absolute start-2 top-2">
                      <Badge tone="olive">{t("photosModal.cover")}</Badge>
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 p-1.5">
                  <div className="flex gap-1">
                    <IconButton
                      label={t("photosModal.moveEarlier")}
                      variant="tertiary"
                      size="sm"
                      disabled={busy || index === 0}
                      icon={<BrandChevronLeftIcon size={16} className="rtl:rotate-180" />}
                      onClick={() => move(index, -1)}
                    />
                    <IconButton
                      label={t("photosModal.moveLater")}
                      variant="tertiary"
                      size="sm"
                      disabled={busy || index === items.length - 1}
                      icon={<BrandChevronRightIcon size={16} className="rtl:rotate-180" />}
                      onClick={() => move(index, 1)}
                    />
                  </div>
                  <div className="flex gap-1">
                    {index !== 0 && (
                      <IconButton
                        label={t("photosModal.makeCover")}
                        variant="tertiary"
                        size="sm"
                        disabled={busy}
                        icon={<BrandStarIcon size={16} />}
                        onClick={() => makeCover(index)}
                      />
                    )}
                    <IconButton
                      label={tUploads("remove")}
                      variant="tertiary"
                      size="sm"
                      disabled={busy}
                      icon={<BrandTrashIcon size={16} />}
                      onClick={() => remove(index)}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className={cn("text-meta", items.length < MIN_PUBLISH_PHOTOS ? "text-amber-700" : "text-primary-600")}>
          {t("photosModal.hint", { min: MIN_PUBLISH_PHOTOS, count: items.length })}
        </p>
      </div>
      <DialogFooter>
        <Button variant="tertiary" onClick={onClose} disabled={busy}>
          {t("photosModal.cancel")}
        </Button>
        <Button onClick={save} loading={saving} disabled={uploading || loading}>
          {t("photosModal.save")}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
