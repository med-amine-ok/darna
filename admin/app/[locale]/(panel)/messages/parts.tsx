"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, EyeOff, Search } from "lucide-react";
import type { MessagePerson, StaffMessage } from "@/lib/api/messages";
import type { PaginatedResult } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusPill } from "@/components/ui/StatusPill";
import { formatDate, formatDateTime } from "@/lib/utils/format";
import { Link } from "@/navigation";
import { MessageText } from "./MessageText";

/** Shared parts of the two chat views: a growing list, its rows, and the messages. */

export type LoadState = "loading" | "ready" | "failed";

/**
 * A list read page by page ("load more"). `load` must keep the same identity
 * between renders; a new one starts the list again.
 */
export function useGrowingList<T extends { id: string }>(load: (page: number) => Promise<PaginatedResult<T>>) {
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<LoadState>("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const pages = useRef(1);
  // Answers of an older search are dropped.
  const run = useRef(0);

  const restart = useCallback(async () => {
    const mine = ++run.current;
    pages.current = 1;
    setState("loading");
    try {
      const result = await load(1);
      if (mine !== run.current) return;
      setRows(result.rows);
      setTotal(result.total);
      setState("ready");
    } catch {
      if (mine === run.current) setState("failed");
    }
  }, [load]);

  useEffect(() => {
    restart();
    return () => {
      run.current += 1;
    };
  }, [restart]);

  const loadMore = async () => {
    const mine = run.current;
    setLoadingMore(true);
    try {
      const result = await load(pages.current + 1);
      if (mine !== run.current) return;
      pages.current += 1;
      setRows((old) => [...old, ...result.rows.filter((row) => !old.some((o) => o.id === row.id))]);
      setTotal(result.total);
    } catch {
      /* the button stays, so the admin can try again */
    } finally {
      setLoadingMore(false);
    }
  };

  /** Reads the first page again without a loading state: newest activity moves to the top. */
  const refresh = useCallback(async () => {
    const mine = run.current;
    try {
      const result = await load(1);
      if (mine !== run.current) return;
      setRows((old) => [...result.rows, ...old.filter((o) => !result.rows.some((row) => row.id === o.id))]);
      setTotal(result.total);
    } catch {
      /* the next refresh tries again */
    }
  }, [load]);

  return { rows, setRows, state, hasMore: rows.length < total, loadingMore, loadMore, refresh, restart };
}

/** The text of a search box, passed on once typing stops. */
export function useSearch() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  return { text, setText, query };
}

export function SearchBox({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const t = useTranslations("inbox");
  const inputId = useId();
  return (
    <div className="p-3.5 border-b border-primary/[0.08] relative">
      <label htmlFor={inputId} className="sr-only">
        {t("searchPeople")}
      </label>
      <Search className="w-4 h-4 absolute start-6 top-1/2 -translate-y-1/2 text-neutral-500" aria-hidden="true" />
      <input
        id={inputId}
        type="search"
        placeholder={t("searchPeople")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full text-xs rounded-xl bg-white border border-primary/[0.12] py-2 ps-9 pe-3 text-primary focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08] shadow-2xs hover:border-primary/25"
      />
    </div>
  );
}

/** The two panes: a list and the messages. Phones show one at a time. */
export function TwoPanes({ list, children, showContent }: { list: React.ReactNode; children: React.ReactNode; showContent: boolean }) {
  const pane = "bg-white rounded-2xl overflow-hidden flex-col shadow-e1 min-h-0 h-[calc(100dvh-15rem)] min-h-[26rem]";
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className={`lg:col-span-5 xl:col-span-4 ${pane} ${showContent ? "hidden lg:flex" : "flex"}`}>{list}</div>
      <div className={`lg:col-span-7 xl:col-span-8 ${pane} ${showContent ? "flex" : "hidden lg:flex"}`}>{children}</div>
    </div>
  );
}

export function BackButton({ label, onClick, className = "" }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`shrink-0 p-2 rounded-xl text-primary-700 hover:bg-primary/[0.06] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 ${className}`}
    >
      <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
    </button>
  );
}

/** One clickable line of a list: avatar, name, date, second line and an optional mark. */
export function ListRow(props: {
  name: string;
  avatar?: string | null;
  date?: string | null;
  subtitle: React.ReactNode;
  preview?: string | null;
  mark?: React.ReactNode;
  selected?: boolean;
  onClick: () => void;
  locale: string;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={props.onClick}
        aria-current={props.selected ? "true" : undefined}
        className={`w-full text-start p-4 transition-colors cursor-pointer flex items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-600 ${
          props.selected ? "bg-secondary/10 border-s-4 border-s-secondary" : "hover:bg-neutral-50/70"
        }`}
      >
        <Avatar name={props.name} src={props.avatar} size={40} />
        <span className="min-w-0 flex-1 block">
          <span className="flex items-center justify-between gap-2">
            <bdi className="font-semibold text-xs text-primary truncate">{props.name}</bdi>
            {props.date && (
              <time dateTime={props.date} className="text-[11px] text-neutral-500 tabular-nums shrink-0">
                {formatDate(props.date, props.locale)}
              </time>
            )}
          </span>
          <span className="text-[11px] text-neutral-500 block truncate">{props.subtitle}</span>
          {props.preview && (
            <span dir="auto" className="text-xs text-neutral-600 line-clamp-1 mt-1 block">
              {props.preview}
            </span>
          )}
        </span>
        {props.mark}
      </button>
    </li>
  );
}

/** Loading, failed, empty and "load more" around the rows of a list. */
export function ListBody(props: {
  label: string;
  state: LoadState;
  empty: string;
  isEmpty: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("inbox");
  const tCommon = useTranslations("common");
  if (props.state === "loading") {
    return (
      <div className="p-4 space-y-4" aria-busy="true">
        <span className="sr-only">{tCommon("loading")}</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-10 rounded-xl" />
        ))}
      </div>
    );
  }
  if (props.state === "failed") {
    return (
      <EmptyState
        size="compact"
        title={t("loadFailed")}
        action={
          <Button variant="outline" size="sm" onClick={props.onRetry}>
            {t("retry")}
          </Button>
        }
      />
    );
  }
  if (props.isEmpty) return <EmptyState size="compact" title={props.empty} />;
  return (
    <div className="overflow-y-auto flex-1 min-h-0">
      <ul className="divide-y divide-primary/[0.06]" aria-label={props.label}>
        {props.children}
      </ul>
      {props.hasMore && (
        <div className="p-3 text-center">
          <Button variant="outline" size="sm" onClick={props.onLoadMore} isLoading={props.loadingMore}>
            {t("loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Who a pane is about, with a link to their profile. */
export function PersonHeader({ person, back }: { person: MessagePerson; back: React.ReactNode }) {
  const t = useTranslations("inbox");
  return (
    <div className="p-4 border-b border-primary/[0.08] flex items-center justify-between gap-3 bg-darnaBg/30">
      <div className="flex items-center gap-2 min-w-0">
        {back}
        <Avatar name={person.name} src={person.avatar_url} size={40} />
        <div className="min-w-0">
          <h2 className="font-semibold text-sm text-primary flex items-center gap-2 min-w-0">
            <bdi className="truncate">{person.name}</bdi>
            {person.status !== "active" && <StatusPill status={person.status} size="sm" />}
          </h2>
          <span className="text-[11px] text-neutral-500 block truncate">
            {t(person.is_host ? "host" : "traveler")}
            {(person.email || person.phone) && (
              <>
                {" · "}
                <bdi>{person.email || person.phone}</bdi>
              </>
            )}
          </span>
        </div>
      </div>
      <Link
        href={`/users/${person.id}`}
        className="shrink-0 text-xs font-semibold text-primary-700 underline underline-offset-2 hover:text-primary-900 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
      >
        {t("viewProfile")}
      </Link>
    </div>
  );
}

/** The messages, oldest first. `isEnd` says which ones sit on the reading end side. */
export function MessageLog(props: {
  label: string;
  messages: StaffMessage[];
  isEnd: (message: StaffMessage) => boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  locale: string;
}) {
  const t = useTranslations("inbox");
  const box = useRef<HTMLDivElement>(null);
  const newest = props.messages.at(-1)?.id;
  const height = useRef(0);
  const lastNewest = useRef<string | undefined>(undefined);

  // A new message scrolls to the end; older ones keep the reading position.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (newest !== lastNewest.current) el.scrollTop = el.scrollHeight;
    else el.scrollTop += el.scrollHeight - height.current;
    lastNewest.current = newest;
    height.current = el.scrollHeight;
  }, [props.messages, newest]);

  return (
    <div
      ref={box}
      role="log"
      aria-live="polite"
      aria-label={props.label}
      tabIndex={0}
      className="flex-1 min-h-0 p-5 overflow-y-auto space-y-4 bg-neutral-50/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-600"
    >
      {props.hasOlder && (
        <div className="text-center">
          <Button variant="outline" size="sm" onClick={props.onLoadOlder} isLoading={props.loadingOlder}>
            {t("loadOlder")}
          </Button>
        </div>
      )}
      {props.messages.map((message) => {
        const end = props.isEnd(message);
        return (
          <div key={message.id} className={`flex flex-col ${end ? "items-end" : "items-start"}`}>
            {message.sender_name && <bdi className="text-[11px] font-semibold text-neutral-600 mb-1 px-1">{message.sender_name}</bdi>}
            <div
              dir="auto"
              className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                end ? "bg-primary text-white rounded-ee-none" : "bg-white text-primary-800 rounded-es-none shadow-e1"
              }`}
            >
              <MessageText text={message.body} onDark={end} />
            </div>
            {message.hidden_from_other && (
              <span className="flex items-center gap-1 text-[11px] text-accent-700 mt-1 px-1">
                <EyeOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                {t("contactHidden")}
              </span>
            )}
            <time dateTime={message.created_at} className="text-[11px] text-neutral-500 mt-1 px-1">
              {formatDateTime(message.created_at, props.locale)}
            </time>
          </div>
        );
      })}
    </div>
  );
}
