"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Eye, EyeOff, UserPlus } from "lucide-react";
import {
  createMember,
  listTeamMembers,
  removeMember,
  resetMemberMfa,
  setMemberActive,
  setMemberPassword,
} from "@/lib/actions/team";
import { unwrap } from "@/lib/actions/result";
import { ADMIN_PASSWORD_MAX, ADMIN_PASSWORD_MIN, ADMIN_USERNAME_RE } from "@/lib/admin-account-rules";
import type { AdminUser } from "@/lib/types";
import { useCurrentAdmin } from "@/components/auth/AdminSessionProvider";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/lib/utils/format";
import { Link } from "@/navigation";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const FOCUS =
  "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2";
const ACTION = `text-xs font-semibold text-primary-700 hover:text-primary-900 underline underline-offset-2 cursor-pointer disabled:opacity-50 ${FOCUS}`;

/** "create" makes a new admin; an account sets a new password for it. */
type FormTarget = "create" | AdminUser;

export default function AdminsClient({ locale }: { locale: string }) {
  const t = useTranslations("admins");
  const tCommon = useTranslations("common");
  const tRoles = useTranslations("roles");
  const { success, error } = useToast();
  const currentId = useCurrentAdmin()?.id;

  const [members, setMembers] = useState<AdminUser[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormTarget | null>(null);
  const [toRemove, setToRemove] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    try {
      setMembers(unwrap(await listTeamMembers()));
      setState("ready");
    } catch (err) {
      setState("failed");
      error(t("loadFailed"), errorText(err));
    }
  }, [error, t]);

  useEffect(() => {
    load();
  }, [load]);

  /** Run one account change, say how it went and refresh the list. True when it worked. */
  const run = async (change: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await change();
      success(done);
      await load();
      return true;
    } catch (err) {
      error(t("failed"), errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submitForm = async (username: string, password: string) => {
    if (!form) return;
    const ok =
      form === "create"
        ? await run(async () => unwrap(await createMember({ username, password })), t("created", { name: username }))
        : await run(async () => unwrap(await setMemberPassword(form.id, password)), t("passwordSet", { name: form.name }));
    if (ok) setForm(null);
  };

  const confirmRemove = async () => {
    if (!toRemove) return;
    const target = toRemove;
    if (await run(async () => unwrap(await removeMember(target.id)), t("removed", { name: target.name }))) {
      setToRemove(null);
    }
  };

  const statusLabel = (m: AdminUser) =>
    m.status === "invited" ? t("statusInvited") : m.isActive ? t("statusActive") : t("statusDeactivated");

  return (
    <div className="space-y-6 text-start min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-serif text-heading text-primary-900">{t("title")}</h1>
          <p className="text-meta text-primary-600 mt-1 max-w-3xl">{t("subtitle")}</p>
        </div>
        <Button
          size="sm"
          onClick={() => setForm("create")}
          className="shrink-0 whitespace-nowrap"
          leftIcon={<UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          {t("add")}
        </Button>
      </div>

      <div className="bg-white rounded-2xl overflow-hidden shadow-e1">
        <div className="relative overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-darnaBg-100 text-primary-600 font-semibold [&_th]:border-b [&_th]:border-primary/[0.08] [&_th]:whitespace-nowrap">
              <tr>
                <th scope="col" className="py-3 px-4 text-start">{t("account")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("role")} / {tCommon("status")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("lastLogin")}</th>
                <th scope="col" className="py-3 px-4 text-end">{tCommon("actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-primary/[0.06]">
              {state === "loading" && (
                <tr>
                  <td colSpan={4} className="py-4 px-4">
                    <span className="sr-only">{tCommon("loading")}</span>
                    <div aria-hidden="true" className="space-y-3">
                      {[90, 78, 66].map((width) => (
                        <div key={width} className="skeleton h-4 rounded-md" style={{ width: `${width}%` }} />
                      ))}
                    </div>
                  </td>
                </tr>
              )}
              {state === "failed" && (
                <tr>
                  <td colSpan={4}>
                    <EmptyState size="compact" title={t("loadFailed")} />
                  </td>
                </tr>
              )}
              {state === "ready" &&
                members.map((m) => {
                  const isSelf = m.id === currentId;
                  const isSuper = m.role === "super_admin";
                  return (
                    <tr key={m.id} className="hover:bg-darnaBg-100 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div
                            aria-hidden="true"
                            className="w-8 h-8 shrink-0 rounded-full bg-secondary/15 text-secondary-700 grid place-items-center font-semibold uppercase"
                          >
                            {m.name.slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-primary-900 whitespace-nowrap">
                              <bdi>{m.name}</bdi>
                              {isSelf && <span className="ms-1.5 font-normal text-primary-600">({t("you")})</span>}
                            </div>
                            {m.email && <div className="text-neutral-600">{m.email}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 space-x-1.5 rtl:space-x-reverse whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                            isSuper ? "bg-primary-800 text-white" : "bg-primary/[0.06] text-primary-700"
                          }`}
                        >
                          {tRoles(m.role)}
                        </span>
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                            m.isActive ? "bg-secondary/15 text-secondary-700" : "bg-neutral-100 text-neutral-600"
                          }`}
                        >
                          {statusLabel(m)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-primary-600 tabular-nums">
                        {m.lastLoginAt ? formatDateTime(m.lastLoginAt, locale) : t("never")}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 min-w-[12rem] ms-auto">
                          <Link
                            href={`/activity?profile=${m.id}`}
                            className={ACTION}
                            aria-label={t("activityFor", { name: m.name })}
                          >
                            {t("activity")}
                          </Link>
                          {!isSelf && (
                            <>
                              {!isSuper && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  className={ACTION}
                                  onClick={() => setForm(m)}
                                  aria-label={t("newPasswordFor", { name: m.name })}
                                >
                                  {t("newPassword")}
                                </button>
                              )}
                              {m.mfaEnrolled && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  className={ACTION}
                                  aria-label={t("mfaResetFor", { name: m.name })}
                                  onClick={() =>
                                    run(async () => unwrap(await resetMemberMfa(m.id)), t("mfaResetDone", { name: m.name }))
                                  }
                                >
                                  {t("mfaReset")}
                                </button>
                              )}
                              {m.status !== "invited" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  className={ACTION}
                                  aria-label={t(m.isActive ? "deactivateFor" : "activateFor", { name: m.name })}
                                  onClick={() =>
                                    run(
                                      async () => unwrap(await setMemberActive(m.id, !m.isActive)),
                                      t(m.isActive ? "nowDeactivated" : "nowActive", { name: m.name }),
                                    )
                                  }
                                >
                                  {t(m.isActive ? "deactivate" : "activate")}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                className={`text-xs font-semibold text-red-700 hover:text-red-800 underline underline-offset-2 cursor-pointer disabled:opacity-50 ${FOCUS}`}
                                aria-label={t("removeFor", { name: m.name })}
                                onClick={() => setToRemove(m)}
                              >
                                {t("remove")}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog
        isOpen={form !== null}
        onClose={() => setForm(null)}
        title={form && form !== "create" ? t("newPasswordFor", { name: form.name }) : t("add")}
        size="md"
      >
        {form && (
          <AccountForm withUsername={form === "create"} busy={busy} onCancel={() => setForm(null)} onSubmit={submitForm} />
        )}
      </Dialog>

      <ConfirmDialog
        isOpen={toRemove !== null}
        onClose={() => setToRemove(null)}
        onConfirm={confirmRemove}
        isLoading={busy}
        variant="danger"
        title={t("removeTitle", { name: toRemove?.name ?? "" })}
        description={t("removeBody")}
        confirmLabel={t("remove")}
      />
    </div>
  );
}

/** Username (new account only) and password, checked here with the backend's own rules. */
function AccountForm({
  withUsername,
  busy,
  onCancel,
  onSubmit,
}: {
  withUsername: boolean;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (username: string, password: string) => void;
}) {
  const t = useTranslations("admins");
  const tCommon = useTranslations("common");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [checked, setChecked] = useState(false);

  const usernameError = withUsername && !ADMIN_USERNAME_RE.test(username.trim()) ? t("usernameRule") : undefined;
  const passwordError =
    password.length < ADMIN_PASSWORD_MIN ? t("passwordRule", { count: ADMIN_PASSWORD_MIN }) : undefined;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (!usernameError && !passwordError) onSubmit(username.trim().toLowerCase(), password);
  };

  return (
    <form className="space-y-4 text-start" noValidate onSubmit={submit}>
      <p className="text-meta text-primary-600">{t(withUsername ? "createHint" : "passwordHint")}</p>
      {withUsername && (
        <Input
          label={t("username")}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={32}
          dir="ltr"
          helperText={t("usernameRule")}
          error={checked ? usernameError : undefined}
        />
      )}
      <Input
        label={t("password")}
        type={visible ? "text" : "password"}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="new-password"
        maxLength={ADMIN_PASSWORD_MAX}
        dir="ltr"
        helperText={t("passwordRule", { count: ADMIN_PASSWORD_MIN })}
        error={checked ? passwordError : undefined}
        rightIcon={
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={t(visible ? "hidePassword" : "showPassword")}
            className={`p-1 cursor-pointer ${FOCUS}`}
          >
            {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
          </button>
        }
      />
      <div className="flex items-center justify-end gap-2 pt-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>
          {tCommon("cancel")}
        </Button>
        <Button type="submit" size="sm" isLoading={busy}>
          {t(withUsername ? "create" : "savePassword")}
        </Button>
      </div>
    </form>
  );
}
