"use client";

import React, { useCallback } from "react";
import { useTranslations } from "next-intl";
import { listSentNotifications } from "@/lib/actions/messages";
import { unwrap } from "@/lib/actions/result";
import { NOTIFICATION_GROUPS, type NotificationGroup, type SentNotification } from "@/lib/api/messages";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatDateTime } from "@/lib/utils/format";
import { useGrowingList } from "./parts";

/** Label of each group, shared with the send form. */
export const GROUP_LABELS = {
  all_users: "targetAllUsers",
  all_providers: "targetAllProviders",
  home_hosts: "targetHomeHosts",
  agencies: "targetAgencies",
} as const satisfies Record<NotificationGroup, string>;

/** Notifications sent by admins, newest first. */
export default function SentNotifications({ locale }: { locale: string }) {
  const t = useTranslations("inbox");
  const tCommon = useTranslations("common");
  const load = useCallback(async (page: number) => unwrap(await listSentNotifications(page)), []);
  const list = useGrowingList<SentNotification>(load);

  const audienceOf = (row: SentNotification) => {
    const group = NOTIFICATION_GROUPS.find((name) => name === row.audience);
    if (group) return t(`broadcast.${GROUP_LABELS[group]}`);
    return row.audience === "me" ? row.sent_by : (row.person_name ?? t("broadcast.targetPerson"));
  };

  if (list.state === "loading") {
    return (
      <div className="bg-white rounded-2xl shadow-e1 p-4 space-y-4" aria-busy="true">
        <span className="sr-only">{tCommon("loading")}</span>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-10 rounded-xl" />
        ))}
      </div>
    );
  }
  if (list.state === "failed") {
    return (
      <EmptyState
        title={t("loadFailed")}
        action={
          <Button variant="outline" size="sm" onClick={list.restart}>
            {t("retry")}
          </Button>
        }
      />
    );
  }
  if (list.rows.length === 0) return <EmptyState title={t("notifications.none")} description={t("notifications.noneHint")} />;

  return (
    <div className="relative bg-white rounded-2xl overflow-x-auto shadow-e1">
      <table className="w-full text-xs text-start">
        <thead className="bg-darnaBg-100 text-primary-600 [&_th]:whitespace-nowrap font-semibold border-b border-primary/[0.08]">
          <tr>
            <th scope="col" className="py-3 px-4 text-start">{t("notifications.colDate")}</th>
            <th scope="col" className="py-3 px-4 text-start">{t("notifications.colTitle")}</th>
            <th scope="col" className="py-3 px-4 text-start">{t("notifications.colRecipients")}</th>
            <th scope="col" className="py-3 px-4 text-start">{t("notifications.colSentBy")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-primary/[0.06]">
          {list.rows.map((row) => (
            <tr key={row.id} className="align-top">
              <td className="py-3 px-4 tabular-nums text-neutral-500 whitespace-nowrap">
                <time dateTime={row.sent_at}>{formatDateTime(row.sent_at, locale)}</time>
              </td>
              <td className="py-3 px-4 min-w-[14rem]">
                <span dir="auto" className="block font-semibold text-primary break-words">{row.title}</span>
                <span dir="auto" className="block text-neutral-600 mt-0.5 whitespace-pre-wrap break-words">{row.body}</span>
              </td>
              <td className="py-3 px-4 text-neutral-600">
                <bdi className="block">{audienceOf(row)}</bdi>
                <span className="block text-[11px] text-neutral-500">{t("notifications.reached", { count: row.recipients })}</span>
              </td>
              <td className="py-3 px-4 text-neutral-600">
                <bdi>{row.sent_by}</bdi>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.hasMore && (
        <div className="p-3 text-center">
          <Button variant="outline" size="sm" onClick={list.loadMore} isLoading={list.loadingMore}>
            {t("loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
