"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import {
  MessageSquare,
  Bell,
  FileText,
  PlusCircle,
  Languages,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { Dialog } from "@/components/ui/Dialog";
import { formatDateTime, formatNumber } from "@/lib/utils/format";
import PeopleChat from "./PeopleChat";
import ProfileChats from "./ProfileChats";

export interface MessagesClientProps {
  locale: string;
  /** Messages to BLADUS that nobody has read. */
  unreadCount?: number;
  initialTab?: "profiles" | "chat" | "notifications" | "templates";
}

const FIELD =
  "w-full rounded-xl bg-white border border-primary/[0.12] p-2.5 text-primary focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08] shadow-2xs hover:border-primary/25";
// Mock sent notifications (titles are record data; channel/recipient labels are translated).
const SENT_NOTIFICATIONS = [
  {
    id: "n1",
    at: "2024-10-20T09:30:00",
    title: "Votre annonce Villa Hydra est désormais en ligne",
    channelKey: "channelEmailInApp",
    recipient: { kind: "host", name: "Ahmed Benali" },
  },
  {
    id: "n2",
    at: "2024-10-18T14:15:00",
    title: "Rappel : mise à jour des conditions tarifaires 2025",
    channelKey: "channelBroadcast",
    recipient: { kind: "allProviders", count: 450 },
  },
] as const;

const TEMPLATES = [
  { id: "booking", titleKey: "bookingTitle", descKey: "bookingDesc", bodyKey: "bookingBody" },
  { id: "docs", titleKey: "docsTitle", descKey: "docsDesc", bodyKey: "docsBody" },
] as const;

export default function MessagesClient({
  locale,
  initialTab = "profiles",
  unreadCount = 0,
}: MessagesClientProps) {
  const t = useTranslations("inbox");
  const tCommon = useTranslations("common");
  const { success } = useToast();
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [notificationDialogOpen, setNotificationDialogOpen] = useState(false);

  return (
    <div className="space-y-6 text-start">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={[
          {
            label: t("sendNotification"),
            icon: <PlusCircle className="w-4 h-4" aria-hidden="true" />,
            variant: "primary",
            onClick: () => setNotificationDialogOpen(true),
          },
        ]}
      />

      <Tabs
        items={[
          { id: "profiles", label: t("tabs.profiles"), icon: <MessageSquare className="w-4 h-4" aria-hidden="true" /> },
          { id: "chat", label: t("tabs.chat"), count: unreadCount || undefined, icon: <Users className="w-4 h-4" aria-hidden="true" /> },
          { id: "notifications", label: t("tabs.notifications"), icon: <Bell className="w-4 h-4" aria-hidden="true" /> },
          { id: "templates", label: t("tabs.templates"), icon: <Languages className="w-4 h-4" aria-hidden="true" /> },
        ]}
        activeId={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === "profiles" && <ProfileChats locale={locale} />}
      {activeTab === "chat" && <PeopleChat locale={locale} />}

      {/* Notifications Tab */}
      {activeTab === "notifications" && (
        <div className="relative bg-white rounded-2xl overflow-x-auto shadow-e1">
          <table className="w-full text-xs text-start">
            <thead className="bg-darnaBg-100 text-primary-600 [&_th]:whitespace-nowrap font-semibold border-b border-primary/[0.08]">
              <tr>
                <th scope="col" className="py-3 px-4 text-start">{t("notifications.colDate")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("notifications.colTitle")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("notifications.colChannel")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("notifications.colRecipients")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("notifications.colStatus")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-primary/[0.06]">
              {SENT_NOTIFICATIONS.map((n) => (
                <tr key={n.id} className="hover:bg-darnaBg-100">
                  <td className="py-3 px-4 tabular-nums text-neutral-500 whitespace-nowrap">
                    <time dateTime={n.at}>{formatDateTime(n.at, locale)}</time>
                  </td>
                  <td className="py-3 px-4 font-semibold text-primary">{n.title}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-neutral-100 text-primary">
                      {t(`notifications.${n.channelKey}`)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-neutral-600">
                    {n.recipient.kind === "host"
                      ? t("notifications.recipientHost", { name: n.recipient.name })
                      : t("notifications.allProviders", { count: formatNumber(n.recipient.count, locale) })}
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-secondary/15 text-secondary">
                      {t("notifications.delivered")}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Templates Tab */}
      {activeTab === "templates" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="bg-white rounded-2xl p-5 space-y-3 shadow-e1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-sm text-primary">{t(`templates.${tpl.titleKey}`)}</h3>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600" dir="ltr">
                  {t("templates.languages")}
                </span>
              </div>
              <p className="text-xs text-neutral-500">
                {t(`templates.${tpl.descKey}`)}
              </p>
              <div className="bg-darnaBg-100 p-3 rounded-xl text-[11px] font-mono text-primary leading-relaxed">
                {/* raw: the {placeholders} are template variables, shown literally */}
                {t.raw(`templates.${tpl.bodyKey}`) as string}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Broadcast Notification Dialog */}
      <Dialog
        isOpen={notificationDialogOpen}
        onClose={() => setNotificationDialogOpen(false)}
        title={t("broadcast.title")}
        description={t("broadcast.description")}
      >
        <div className="space-y-4 text-xs text-start">
          <div>
            <label htmlFor="broadcast-target" className="block font-semibold text-primary mb-1">
              {t("broadcast.target")}
            </label>
            <select id="broadcast-target" className={`${FIELD} cursor-pointer`}>
              <option value="all_users">{t("broadcast.targetAllUsers")}</option>
              <option value="all_providers">{t("broadcast.targetAllProviders")}</option>
              <option value="home_hosts">{t("broadcast.targetHomeHosts")}</option>
              <option value="agencies">{t("broadcast.targetAgencies")}</option>
            </select>
          </div>

          <div>
            <label htmlFor="broadcast-title" className="block font-semibold text-primary mb-1">
              {t("broadcast.notifTitle")}
            </label>
            <input
              id="broadcast-title"
              type="text"
              placeholder={t("broadcast.notifTitlePlaceholder")}
              className={FIELD}
            />
          </div>

          <div>
            <label htmlFor="broadcast-message" className="block font-semibold text-primary mb-1">
              {t("broadcast.message")}
            </label>
            <textarea
              id="broadcast-message"
              rows={3}
              placeholder={t("broadcast.messagePlaceholder")}
              className={`${FIELD} resize-none`}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3">
            <Button variant="outline" onClick={() => setNotificationDialogOpen(false)}>
              {tCommon("cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                success(t("broadcast.sent"));
                setNotificationDialogOpen(false);
              }}
            >
              {t("broadcast.submit")}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
