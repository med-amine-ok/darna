"use client";

import React, { useEffect, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { submitReviewAction } from "@/app/actions/reviews";
import { Button, Dialog, DialogFooter, Textarea } from "@/components/ui";
import { useActionError } from "@/hook/useActionError";
import { MIN_REVIEW_LENGTH } from "@/lib/reviews";
import { STAR_VALUES, Star } from "./Stars";

interface ReviewDialogProps {
  /** The finished stay to review; null keeps the dialog closed. */
  bookingId: string | null;
  /** Name of the place, shown under the title. */
  title: string;
  onClose: () => void;
  onSent: (rating: number) => void;
}

/** The guest's review of a finished stay: the stars first, then a description. */
export default function ReviewDialog({ bookingId, title, onClose, onSent }: ReviewDialogProps) {
  const t = useTranslations("trips.review");
  const locale = useLocale();
  const errorText = useActionError();
  const id = useId();
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRating(0);
    setHovered(0);
    setComment("");
    setShowErrors(false);
  }, [bookingId]);

  const tooShort = comment.trim().length < MIN_REVIEW_LENGTH;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingId || busy) return;
    if (!rating || tooShort) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    try {
      const result = await submitReviewAction(bookingId, { rating, comment, locale });
      if (!result.ok) {
        toast.error(errorText(result));
        return;
      }
      toast.success(t("success"));
      onSent(rating);
    } catch {
      toast.error(errorText({ code: "SERVER_ERROR" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog isOpen={!!bookingId} onClose={onClose} busy={busy} title={t("title")} description={title} showClose>
      <form onSubmit={send} noValidate className="mt-6 space-y-6">
        <fieldset aria-describedby={showErrors && !rating ? `${id}-stars-error` : undefined}>
          <legend className="text-body font-semibold text-primary-900">{t("starsLabel")}</legend>
          <div className="mt-2 flex w-fit" onMouseLeave={() => setHovered(0)}>
            {STAR_VALUES.map((n) => (
              <label
                key={n}
                onMouseEnter={() => setHovered(n)}
                className="cursor-pointer rounded-lg p-1.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-600"
              >
                <input
                  type="radio"
                  name={`${id}-stars`}
                  value={n}
                  checked={rating === n}
                  onChange={() => setRating(n)}
                  className="sr-only"
                />
                <span className="sr-only">{t("stars", { count: n })}</span>
                <Star filled={n <= (hovered || rating)} size={34} />
              </label>
            ))}
          </div>
          {showErrors && !rating && (
            <p id={`${id}-stars-error`} role="alert" className="mt-1.5 text-meta text-red-700">
              {t("starsRequired")}
            </p>
          )}
        </fieldset>
        <Textarea
          label={t("commentLabel")}
          helper={t("commentHelp", { min: MIN_REVIEW_LENGTH })}
          error={showErrors && tooShort ? t("commentHelp", { min: MIN_REVIEW_LENGTH }) : undefined}
          rows={5}
          maxLength={4000}
          showCount
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
        <p className="text-meta text-primary-600">{t("publishNote")}</p>
        <DialogFooter>
          <Button type="button" variant="tertiary" onClick={onClose} disabled={busy}>
            {t("cancel")}
          </Button>
          <Button type="submit" loading={busy}>
            {t("submit")}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
