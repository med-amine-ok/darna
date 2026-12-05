"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { useRouter } from "@/navigation";
import {
  addHostDocumentAction,
  listHostDocumentsAction,
  withdrawHostDocumentAction,
  type HostDocumentItem,
} from "@/app/actions/host-documents";
import { privateMediaUrlAction } from "@/app/actions/media";
import { useActionError } from "@/hook/useActionError";
import { useUpload } from "@/lib/upload/client";
import { DOCUMENT_ACCEPT } from "@/lib/upload/rules";
import { Badge, Button, cn } from "@/components/ui";
import { BrandEyeIcon, BrandTrashIcon, BrandUploadIcon } from "@/components/icons";

type DocStatus = "approved" | "pending" | "rejected" | "missing";

const DOC_TONE: Record<DocStatus, "success" | "warning" | "danger" | "sand"> = {
  approved: "success",
  pending: "warning",
  rejected: "danger",
  missing: "sand",
};

/**
 * Verification documents of the active host account: for each required type,
 * its status and the latest file sent, with upload (photo or PDF, private,
 * compressed by the API), replace, view and withdraw.
 */
export default function HostDocumentsPanel({
  hostAccountId,
  required,
  canEdit,
  docLabel,
}: {
  hostAccountId: string;
  required: { docType: string; status: DocStatus }[];
  canEdit: boolean;
  docLabel: (docType: string) => string;
}) {
  const t = useTranslations("hostSettings");
  const tUploads = useTranslations("uploads");
  const errorText = useActionError();
  const router = useRouter();
  const { upload, busy, progress } = useUpload("document");
  const input = useRef<HTMLInputElement>(null);
  const [documents, setDocuments] = useState<HostDocumentItem[]>([]);
  // Buttons wait for the list: before it, a sent document would look missing.
  const [loaded, setLoaded] = useState(false);
  // Row whose file is being picked (a ref: the file input fires before a re-render).
  const target = useRef<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await listHostDocumentsAction();
    if (result.ok) setDocuments(result.data);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Latest document sent for a type (the list is newest first). */
  const latest = (docType: string) => documents.find((d) => d.docType === docType) ?? null;

  const pick = (docType: string) => {
    target.current = docType;
    input.current?.click();
  };

  const onFile = async (file: File) => {
    const docType = target.current;
    if (!docType) return;
    setWorking(docType);
    try {
      const previous = latest(docType);
      const uploaded = await upload(file, hostAccountId);
      if (!uploaded.ok) {
        toast.error(errorText(uploaded));
        return;
      }
      const added = await addHostDocumentAction(docType, uploaded.data.id);
      if (!added.ok) {
        toast.error(errorText(added));
        return;
      }
      // The new file replaces a previous one still waiting or refused.
      if (previous && previous.status !== "approved") await withdrawHostDocumentAction(previous.id);
      toast.success(tUploads("documentSent"));
      await load();
      router.refresh();
    } finally {
      setWorking(null);
      target.current = null;
    }
  };

  const view = async (doc: HostDocumentItem) => {
    if (!doc.mediaId) return;
    const result = await privateMediaUrlAction(doc.mediaId);
    if (!result.ok) {
      toast.error(errorText(result));
      return;
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  };

  const withdraw = async (doc: HostDocumentItem) => {
    setWorking(doc.docType);
    try {
      const result = await withdrawHostDocumentAction(doc.id);
      if (!result.ok) {
        toast.error(errorText(result));
        return;
      }
      toast.success(tUploads("documentRemoved"));
      await load();
      router.refresh();
    } finally {
      setWorking(null);
    }
  };

  return (
    <div>
      <h3 className="text-title text-primary-900">{t("account.documentsTitle")}</h3>
      <p className="mt-1 text-meta text-primary-600">{t("account.documentsHelp")}</p>
      {canEdit && <p className="mt-1 text-meta text-primary-500">{tUploads("documentTypes", { max: 10 })}</p>}
      <input
        ref={input}
        type="file"
        accept={DOCUMENT_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onFile(file);
          else target.current = null;
        }}
      />
      <ul className="mt-3 divide-y divide-primary/[0.08] rounded-2xl bg-darnaBg-300/50 px-4">
        {required.map((req) => {
          const doc = latest(req.docType);
          // The latest file sent decides, so a new upload shows "pending" at once.
          const status: DocStatus = req.status === "approved" ? "approved" : (doc?.status ?? req.status);
          const rowBusy = working === req.docType;
          return (
            <li key={req.docType} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-body text-primary-800">{docLabel(req.docType)}</span>
                  <Badge tone={DOC_TONE[status] ?? "sand"}>{t(`account.docStatus.${status}`)}</Badge>
                </div>
                {doc?.status === "rejected" && doc.rejectionReason && (
                  <p className="text-meta text-red-700">{t("account.docRejectedReason", { reason: doc.rejectionReason })}</p>
                )}
                {rowBusy && busy && (
                  <p role="status" aria-live="polite" className="text-meta font-semibold text-primary-800">
                    {tUploads("uploading", { progress })}
                  </p>
                )}
              </div>
              <div className={cn("flex flex-wrap gap-2", !loaded && "invisible")} aria-hidden={!loaded || undefined}>
                {doc?.mediaId && (
                  <Button
                    variant="tertiary"
                    size="sm"
                    leadingIcon={<BrandEyeIcon size={16} aria-hidden="true" />}
                    onClick={() => view(doc)}
                  >
                    {tUploads("view")}
                  </Button>
                )}
                {canEdit && status !== "approved" && (
                  <Button
                    variant={doc ? "secondary" : "primary"}
                    size="sm"
                    loading={rowBusy}
                    disabled={working !== null && !rowBusy}
                    leadingIcon={<BrandUploadIcon size={16} aria-hidden="true" />}
                    onClick={() => pick(req.docType)}
                  >
                    {doc ? tUploads("replace") : tUploads("chooseFile")}
                  </Button>
                )}
                {canEdit && doc && doc.status !== "approved" && (
                  <Button
                    variant="tertiary"
                    size="sm"
                    disabled={working !== null}
                    leadingIcon={<BrandTrashIcon size={16} aria-hidden="true" />}
                    onClick={() => withdraw(doc)}
                  >
                    {t("account.docWithdraw")}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
