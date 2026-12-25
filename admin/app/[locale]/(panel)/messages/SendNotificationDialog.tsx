"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { getNotificationAudiences, listMessageContacts, sendNotification } from "@/lib/actions/messages";
import { unwrap } from "@/lib/actions/result";
import {
  NOTIFICATION_AUDIENCES,
  NOTIFICATION_GROUPS,
  type MessageContact,
  type NotificationAudience,
  type NotificationGroup,
} from "@/lib/api/messages";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { refreshMyNotifications } from "@/hooks/useMyNotifications";
import { formatNumber } from "@/lib/utils/format";
import { ListBody, ListRow, SearchBox, useGrowingList, useSearch } from "./parts";
import { GROUP_LABELS } from "./SentNotifications";

const FIELD =
  "w-full rounded-xl bg-white border border-primary/[0.12] p-2.5 text-primary focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08] shadow-2xs hover:border-primary/25";
const TITLE_MAX = 120;
const BODY_MAX = 1000;

interface Props {
  locale: string;
  isOpen: boolean;
  onClose: () => void;
  onSent: () => void;
}

export default function SendNotificationDialog(props: Props) {
  const t = useTranslations("inbox");
  return (
    <Dialog isOpen={props.isOpen} onClose={props.onClose} title={t("broadcast.title")} description={t("broadcast.description")}>
      <SendForm {...props} />
    </Dialog>
  );
}

/** Lives only while the dialog is open, so each opening starts empty with fresh counts. */
function SendForm({ locale, onClose, onSent }: Props) {
  const t = useTranslations("inbox");
  const tCommon = useTranslations("common");
  const { success, error } = useToast();
  const [counts, setCounts] = useState<Record<NotificationGroup, number> | null>(null);
  const [countsFailed, setCountsFailed] = useState(false);
  const [audience, setAudience] = useState<NotificationAudience>("all_users");
  const [person, setPerson] = useState<MessageContact | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  // Kept while the same notification is retried, so a lost answer never sends it twice.
  const sendId = useRef<string | null>(null);

  const loadCounts = useCallback(async () => {
    setCountsFailed(false);
    try {
      setCounts(unwrap(await getNotificationAudiences()));
    } catch {
      setCountsFailed(true);
    }
  }, []);
  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const group = NOTIFICATION_GROUPS.find((name) => name === audience);
  const reach = group ? (counts?.[group] ?? 0) : audience === "me" || person ? 1 : 0;
  const ready = reach > 0 && title.trim() !== "" && body.trim() !== "";

  /** Any change makes it another notification. */
  const change = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    sendId.current = null;
  };

  const labelOf = (name: NotificationAudience) => {
    if (name === "person") return t("broadcast.targetPerson");
    if (name === "me") return t("broadcast.targetMe");
    const label = t(`broadcast.${GROUP_LABELS[name]}`);
    return counts ? `${label} (${formatNumber(counts[name], locale)})` : label;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    sendId.current ??= crypto.randomUUID();
    try {
      const sent = unwrap(
        await sendNotification({
          id: sendId.current,
          audience,
          user_id: audience === "person" ? (person?.id ?? null) : null,
          title: title.trim(),
          body: body.trim(),
        }),
      );
      success(t("broadcast.sent", { count: sent.recipients }));
      refreshMyNotifications();
      onSent();
    } catch (err) {
      error(t("broadcast.failed"), err instanceof Error ? err.message : undefined);
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 text-xs text-start">
      <div>
        <label htmlFor="broadcast-target" className="block font-semibold text-primary mb-1">
          {t("broadcast.target")}
        </label>
        <select
          id="broadcast-target"
          value={audience}
          onChange={(e) => change(setAudience)(e.target.value as NotificationAudience)}
          className={`${FIELD} cursor-pointer`}
        >
          {NOTIFICATION_AUDIENCES.map((name) => (
            <option key={name} value={name}>
              {labelOf(name)}
            </option>
          ))}
        </select>
        {countsFailed && (
          <p role="alert" className="mt-1 text-red-700">
            {t("broadcast.countsFailed")}{" "}
            <button type="button" onClick={loadCounts} className="underline font-semibold cursor-pointer">
              {t("retry")}
            </button>
          </p>
        )}
      </div>

      {audience === "person" &&
        (person ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-darnaBg-100 p-2.5">
            <span className="min-w-0">
              <span className="sr-only">{t("broadcast.person")}: </span>
              <bdi className="block font-semibold text-primary truncate">{person.name}</bdi>
              <bdi className="block text-[11px] text-neutral-500 truncate">{person.email || person.phone}</bdi>
            </span>
            <Button variant="outline" size="sm" onClick={() => change(setPerson)(null)}>
              {t("broadcast.changePerson")}
            </Button>
          </div>
        ) : (
          <PersonPicker onPick={change(setPerson)} locale={locale} />
        ))}

      <div>
        <label htmlFor="broadcast-title" className="block font-semibold text-primary mb-1">
          {t("broadcast.notifTitle")}
        </label>
        <input
          id="broadcast-title"
          type="text"
          dir={title ? "auto" : undefined}
          required
          maxLength={TITLE_MAX}
          value={title}
          onChange={(e) => change(setTitle)(e.target.value)}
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
          rows={4}
          dir={body ? "auto" : undefined}
          required
          maxLength={BODY_MAX}
          value={body}
          onChange={(e) => change(setBody)(e.target.value)}
          placeholder={t("broadcast.messagePlaceholder")}
          className={`${FIELD} resize-none`}
        />
      </div>

      <p className="text-neutral-500">{t("broadcast.cannotUndo")}</p>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          {tCommon("cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={!ready} isLoading={sending}>
          {reach > 0 ? t("broadcast.submit", { count: reach }) : t("sendNotification")}
        </Button>
      </div>
    </form>
  );
}

function PersonPicker({ onPick, locale }: { onPick: (person: MessageContact) => void; locale: string }) {
  const t = useTranslations("inbox");
  const search = useSearch();
  const load = useCallback(async (page: number) => unwrap(await listMessageContacts(search.query, page)), [search.query]);
  const list = useGrowingList(load);
  return (
    <div className="rounded-xl border border-primary/[0.12] overflow-hidden flex flex-col h-64">
      <SearchBox value={search.text} onChange={search.setText} />
      <ListBody
        label={t("peopleLabel")}
        state={list.state}
        isEmpty={list.rows.length === 0}
        empty={t(search.query ? "noMatch" : "noPeople")}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        onLoadMore={list.loadMore}
        onRetry={list.restart}
      >
        {list.rows.map((row) => (
          <ListRow
            key={row.id}
            name={row.name}
            avatar={row.avatar_url}
            subtitle={<bdi>{row.email || row.phone}</bdi>}
            onClick={() => onPick(row)}
            locale={locale}
          />
        ))}
      </ListBody>
    </div>
  );
}
