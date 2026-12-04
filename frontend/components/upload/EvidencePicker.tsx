"use client";

import React, { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { useActionError } from "@/hook/useActionError";
import { uploadFile } from "@/lib/upload/client";
import { acceptFor } from "@/lib/upload/rules";
import { Button, IconButton } from "@/components/ui";
import { BrandTrashIcon, BrandUploadIcon } from "@/components/icons";

/** Most evidence files one report can carry (the API allows more across both sides). */
const MAX_EVIDENCE = 10;

export type EvidenceFile = { id: string; name: string };

/**
 * Optional evidence for a problem report: photos or PDFs uploaded as private
 * attachments (purpose message_attachment); only the ids are sent with the report.
 */
export default function EvidencePicker({
  files,
  onChange,
  disabled = false,
}: {
  files: EvidenceFile[];
  onChange: (files: EvidenceFile[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("uploads");
  const errorText = useActionError();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);

  const add = async (picked: File[]) => {
    const room = MAX_EVIDENCE - files.length;
    const queue = picked.slice(0, Math.max(0, room));
    let next = files;
    let failed = 0;
    let firstError: Parameters<typeof errorText>[0] | null = null;
    for (let i = 0; i < queue.length; i++) {
      setStatus(t("uploading", { progress: 0 }));
      const result = await uploadFile(queue[i], "message_attachment", {
        onProgress: (progress) => setStatus(`${t("uploading", { progress })} (${i + 1}/${queue.length})`),
      });
      if (result.ok) {
        next = [...next, { id: result.data.id, name: queue[i].name }];
        onChange(next);
      } else {
        failed += 1;
        firstError ??= result;
      }
    }
    setStatus(null);
    if (firstError) {
      toast.error(failed > 1 ? `${errorText(firstError)} ${t("someFailed", { count: failed })}` : errorText(firstError));
    }
  };

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept={acceptFor("message_attachment")}
        multiple
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (picked.length > 0) void add(picked);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || status !== null || files.length >= MAX_EVIDENCE}
          loading={status !== null}
          leadingIcon={<BrandUploadIcon size={16} aria-hidden="true" />}
          onClick={() => input.current?.click()}
        >
          {t("attachEvidence")}
        </Button>
        <span role="status" aria-live="polite" className="text-meta text-primary-600">
          {status ?? (files.length > 0 ? t("evidenceCount", { count: files.length }) : t("documentTypes", { max: 10 }))}
        </span>
      </div>
      {files.length > 0 && (
        <ul className="divide-y divide-primary/[0.08] rounded-2xl bg-darnaBg px-3">
          {files.map((file) => (
            <li key={file.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="truncate text-meta text-primary-800">{file.name}</span>
              <IconButton
                label={t("remove")}
                variant="tertiary"
                size="sm"
                disabled={disabled || status !== null}
                icon={<BrandTrashIcon size={14} />}
                onClick={() => onChange(files.filter((f) => f.id !== file.id))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
