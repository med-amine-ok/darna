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
import PeopleChat from "./PeopleChat";
import ProfileChats from "./ProfileChats";
import SendNotificationDialog from "./SendNotificationDialog";
import SentNotifications from "./SentNotifications";

export interface MessagesClientProps {
  locale: string;
  /** Messages to BLADUS that nobody has read. */
  unreadCount?: number;
  initialTab?: "profiles" | "chat" | "notifications" | "templates";
}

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
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  // Changes after a send, so the list is read again.
  const [sentVersion, setSentVersion] = useState(0);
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

      {activeTab === "notifications" && <SentNotifications key={sentVersion} locale={locale} />}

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

      <SendNotificationDialog
        locale={locale}
        isOpen={notificationDialogOpen}
        onClose={() => setNotificationDialogOpen(false)}
        onSent={() => {
          setNotificationDialogOpen(false);
          setSentVersion((version) => version + 1);
          setActiveTab("notifications");
        }}
      />
    </div>
  );
}
