"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { reportHostAction } from "@/app/actions/reviews";
import { BrandFlagIcon } from "@/components/icons";
import { Button, Dialog, DialogFooter, Select, Textarea } from "@/components/ui";
import { useActionError } from "@/hook/useActionError";
import { useLoginModal } from "@/hook/useLoginModal";
import { HOST_REPORT_REASONS, MIN_REPORT_LENGTH, type HostReportReason } from "@/lib/reviews";

interface ReportHostButtonProps {
  /** The profile being reported: a person, or an organisation's host account. */
  target: { userId: string } | { hostAccountId: string };
  name: string;
  /** On a listing page: what is reported, written at the top of the note for the admins. */
  about?: string;
  /** Button text; "Report host" by default. */
  label?: string;
}

/** "Report host" on a public host profile: the report goes to the BLADUS admins, never to the host. */
export default function ReportHostButton({ target, name, about, label }: ReportHostButtonProps) {
  const t = useTranslations("listing.reportHost");
  const errorText = useActionError();
  const openLogin = useLoginModal((s) => s.onOpen);
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState<HostReportReason | "">("");
  const [note, setNote] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);

  const tooShort = note.trim().length < MIN_REPORT_LENGTH;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!reason || tooShort) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    try {
      const result = await reportHostAction(target, { reason, note: about ? `[${about}]\n${note.trim()}` : note });
      if (!result.ok) {
        if (result.code === "UNAUTHENTICATED") {
          setIsOpen(false);
          openLogin();
        }
        toast.error(errorText(result));
        return;
      }
      toast.success(t("success"));
      setIsOpen(false);
      setReason("");
      setNote("");
      setShowErrors(false);
    } catch {
      toast.error(errorText({ code: "SERVER_ERROR" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        leadingIcon={<BrandFlagIcon size={16} aria-hidden="true" />}
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
      >
        {label ?? t("button")}
      </Button>
      <Dialog
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        busy={busy}
        title={t("title", { name })}
        description={t("description")}
        showClose
      >
        <form onSubmit={send} noValidate className="mt-6 space-y-4">
          <Select
            label={t("reasonLabel")}
            placeholderOption={t("reasonPlaceholder")}
            value={reason}
            onChange={(e) => setReason(e.target.value as HostReportReason | "")}
            options={HOST_REPORT_REASONS.map((code) => ({ value: code, label: t(`reasons.${code}`) }))}
            error={showErrors && !reason ? t("reasonRequired") : undefined}
          />
          <Textarea
            label={t("noteLabel")}
            helper={t("noteHelp", { min: MIN_REPORT_LENGTH })}
            error={showErrors && tooShort ? t("noteHelp", { min: MIN_REPORT_LENGTH }) : undefined}
            rows={5}
            maxLength={1800}
            showCount
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="tertiary" onClick={() => setIsOpen(false)} disabled={busy}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={busy}>
              {t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </>
  );
}
