"use client";

import React, { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, Pencil } from "lucide-react";
import { useRouter } from "@/navigation";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { ReasonDialog } from "@/components/ui/ReasonDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { useCan } from "@/components/auth/AdminSessionProvider";
import { banUser, deleteUser, restoreUser, suspendUser, unsuspendUser } from "@/lib/actions/users";
import { unwrap } from "@/lib/actions/result";
import type { GuestStatus } from "@/lib/types";
import { publicUserUrl, usePublicSiteOrigin } from "@/lib/public-site";
import EditUserDialog, { type EditableUser } from "./EditUserDialog";

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Account actions of the profile page, the same backend actions as the users
 * list (suspend, reactivate, ban, delete, restore), each behind its staff
 * permission, plus "Edit details" (users.edit) and a link to the person's
 * public profile on the site. Audited by the backend; the page reloads afterwards.
 */
export default function UserProfileActions({
  userId,
  name,
  status,
  editable,
}: {
  userId: string;
  name: string;
  status: GuestStatus;
  editable: EditableUser;
}) {
  const t = useTranslations("users");
  const tProfile = useTranslations("userProfile");
  const can = useCan();
  const router = useRouter();
  const { info, error } = useToast();
  const [reason, setReason] = useState<"suspend" | "ban" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  // ?edit=1 (from the users list menu) opens the form at once.
  const searchParams = useSearchParams();
  const [editing, setEditing] = useState(() => searchParams.get("edit") === "1" && status !== "deleted");
  const locale = useLocale();
  const siteOrigin = usePublicSiteOrigin();

  const run = async (work: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(true);
    try {
      await work();
      info(done);
      router.refresh();
    } catch (err) {
      error(failed, errMsg(err));
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const confirmReason = async (text: string) => {
    if (reason === "suspend") {
      await run(async () => unwrap(await suspendUser(userId, text)), t("toasts.suspended", { name }), t("toasts.suspendFailed"));
    } else if (reason === "ban") {
      await run(async () => unwrap(await banUser(userId, text)), t("toasts.banned", { name }), t("toasts.banFailed"));
    }
    setReason(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status !== "deleted" && (
        <a
          href={publicUserUrl(siteOrigin, { id: userId, handle: editable.handle }, locale)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 min-h-[32px] rounded-xl bg-white shadow-e1 hover:shadow-e2 text-xs font-semibold text-primary-800 transition duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{tProfile("actions.viewPublicProfile")}</span>
          <span className="sr-only">{tProfile("actions.newTab")}</span>
        </a>
      )}
      {status !== "deleted" && can("users.edit") && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
          <Pencil className="w-3.5 h-3.5 me-1.5" aria-hidden="true" />
          {tProfile("actions.edit")}
        </Button>
      )}
      {status === "active" && can("users.suspend") && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setReason("suspend")}>
          {t("detail.suspend")}
        </Button>
      )}
      {status === "suspended" && can("users.suspend") && (
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={() =>
            run(async () => unwrap(await unsuspendUser(userId)), tProfile("toasts.reactivated", { name }), tProfile("toasts.actionFailed")).catch(
              () => undefined,
            )
          }
        >
          {tProfile("actions.reactivate")}
        </Button>
      )}
      {status !== "banned" && status !== "deleted" && can("users.ban") && (
        <Button size="sm" variant="danger" disabled={busy} onClick={() => setReason("ban")}>
          {t("detail.ban")}
        </Button>
      )}
      {status !== "deleted" && can("users.delete") && (
        <Button size="sm" variant="dangerOutline" disabled={busy} onClick={() => setConfirmDelete(true)}>
          {tProfile("actions.delete")}
        </Button>
      )}
      {status === "deleted" && can("users.delete") && (
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={() =>
            run(async () => unwrap(await restoreUser(userId)), tProfile("toasts.restored", { name }), tProfile("toasts.actionFailed")).catch(
              () => undefined,
            )
          }
        >
          {tProfile("actions.restore")}
        </Button>
      )}

      {editing && can("users.edit") && <EditUserDialog user={editable} isOpen onClose={() => setEditing(false)} />}
      <ReasonDialog
        isOpen={reason !== null}
        title={reason === "ban" ? t("confirm.banTitle") : t("confirm.suspendTitle")}
        description={reason === "ban" ? t("confirm.banDescription", { name }) : t("confirm.suspendDescription", { name })}
        confirmLabel={reason === "ban" ? t("confirm.banConfirm") : t("confirm.suspendConfirm")}
        variant="danger"
        onCancel={() => setReason(null)}
        onConfirm={confirmReason}
      />
      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await run(async () => unwrap(await deleteUser(userId)), t("toasts.deleted", { name }), t("toasts.deleteFailed")).catch(
            () => undefined,
          );
          setConfirmDelete(false);
        }}
        title={t("confirm.deleteTitle")}
        description={t("confirm.deleteDescription", { name })}
        variant="danger"
        confirmLabel={t("confirm.deleteConfirm")}
        requireTypedConfirmation={name}
      />
    </div>
  );
}
