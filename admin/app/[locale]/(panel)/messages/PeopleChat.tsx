"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Send } from "lucide-react";
import { listMessageContacts, readContactThread, sendToContact } from "@/lib/actions/messages";
import { unwrap } from "@/lib/actions/result";
import type { MessageContact, StaffMessage } from "@/lib/api/messages";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { useRouter } from "@/navigation";
import {
  BackButton,
  ListBody,
  ListRow,
  MessageLog,
  PersonHeader,
  SearchBox,
  TwoPanes,
  useGrowingList,
  useSearch,
  type LoadState,
} from "./parts";

const POLL_MS = 10_000;
const MAX_LENGTH = 4000;

/** Calls `run` every 10 seconds while the tab is visible. */
function usePolling(run: () => void) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") latest.current();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, []);
}

/** Every guest and host, and a conversation between BLADUS and the chosen one. */
export default function PeopleChat({ locale }: { locale: string }) {
  const t = useTranslations("inbox");
  const router = useRouter();
  const search = useSearch();
  const [person, setPerson] = useState<MessageContact | null>(null);
  const load = useCallback(async (page: number) => unwrap(await listMessageContacts(search.query, page)), [search.query]);
  const list = useGrowingList(load);
  const { refresh, setRows } = list;
  usePolling(refresh);

  /** The thread was read: clear its mark, and the badges of the menu with it. */
  const markRead = useCallback(
    (id: string) => {
      setRows((rows) => rows.map((row) => (row.id === id ? { ...row, unread: 0 } : row)));
      router.refresh();
    },
    [setRows, router],
  );

  return (
    <TwoPanes
      showContent={person !== null}
      list={
        <>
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
                date={row.last_activity_at}
                subtitle={
                  <>
                    {t(row.is_host ? "host" : "traveler")}
                    {(row.email || row.phone) && (
              <>
                {" · "}
                <bdi>{row.email || row.phone}</bdi>
              </>
            )}
                  </>
                }
                preview={row.last_message && row.last_message_side === "staff" ? t("fromUs", { text: row.last_message }) : row.last_message}
                mark={
                  row.unread > 0 && (
                    <span className="shrink-0 mt-1">
                      <span className="block w-2.5 h-2.5 rounded-full bg-accent" aria-hidden="true" />
                      <span className="sr-only">{t("unread", { count: row.unread })}</span>
                    </span>
                  )
                }
                selected={row.id === person?.id}
                onClick={() => setPerson(row)}
                locale={locale}
              />
            ))}
          </ListBody>
        </>
      }
    >
      {person ? (
        <Chat key={person.id} person={person} onBack={() => setPerson(null)} onRead={markRead} onSent={refresh} locale={locale} />
      ) : (
        <div className="flex-1 grid place-items-center">
          <EmptyState title={t("choosePerson")} description={t("choosePersonHint")} />
        </div>
      )}
    </TwoPanes>
  );
}

function Chat(props: {
  person: MessageContact;
  onBack: () => void;
  onRead: (id: string) => void;
  onSent: () => void;
  locale: string;
}) {
  const t = useTranslations("inbox");
  const tCommon = useTranslations("common");
  const { error } = useToast();
  const { person, onRead } = props;
  const [messages, setMessages] = useState<StaffMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [state, setState] = useState<LoadState>("loading");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  // Kept while the same text is retried, so a lost answer never sends it twice.
  const clientId = useRef<string | null>(null);
  const mounted = useRef(true);

  const add = (rows: StaffMessage[]) =>
    setMessages((old) => [...old, ...rows.filter((row) => !old.some((o) => o.id === row.id))].sort((a, b) => (a.id < b.id ? -1 : 1)));

  const open = useCallback(async () => {
    setState("loading");
    try {
      const page = unwrap(await readContactThread(person.id));
      if (!mounted.current) return;
      setMessages(page.messages);
      setHasOlder(page.hasMore);
      setState("ready");
      if (page.messages.some((message) => message.side === "guest")) onRead(person.id);
    } catch {
      if (mounted.current) setState("failed");
    }
  }, [person.id, onRead]);

  useEffect(() => {
    mounted.current = true;
    open();
    return () => {
      mounted.current = false;
    };
  }, [open]);

  usePolling(async () => {
    if (state !== "ready") return;
    try {
      const page = unwrap(await readContactThread(person.id, { after: messages.at(-1)?.id }));
      if (!mounted.current || page.messages.length === 0) return;
      add(page.messages);
      if (page.messages.some((message) => message.side === "guest")) onRead(person.id);
    } catch {
      /* the next round tries again */
    }
  });

  const loadOlder = async () => {
    setLoadingOlder(true);
    try {
      const page = unwrap(await readContactThread(person.id, { before: messages[0].id }));
      add(page.messages);
      setHasOlder(page.hasMore);
    } catch {
      error(t("loadFailed"));
    } finally {
      setLoadingOlder(false);
    }
  };

  const write = (value: string) => {
    setText(value);
    clientId.current = null;
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending || state !== "ready") return;
    setSending(true);
    clientId.current ??= crypto.randomUUID();
    try {
      const message = unwrap(await sendToContact(person.id, body, clientId.current));
      if (!mounted.current) return;
      add([message]);
      write("");
      props.onSent();
    } catch (err) {
      error(t("sendFailed"), err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  };

  const quick = "underline hover:text-primary cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600";

  return (
    <>
      <PersonHeader person={person} back={<BackButton label={t("back")} onClick={props.onBack} className="lg:hidden" />} />
      {state === "ready" && messages.length > 0 ? (
        <MessageLog
          label={t("messagesLabel", { name: person.name })}
          messages={messages}
          isEnd={(message) => message.side === "staff"}
          hasOlder={hasOlder}
          loadingOlder={loadingOlder}
          onLoadOlder={loadOlder}
          locale={props.locale}
        />
      ) : (
        <div className="flex-1 grid place-items-center text-xs text-neutral-500" aria-busy={state === "loading"}>
          {state === "loading" ? (
            tCommon("loading")
          ) : state === "failed" ? (
            <EmptyState
              title={t("loadFailed")}
              action={
                <Button variant="outline" size="sm" onClick={open}>
                  {t("retry")}
                </Button>
              }
            />
          ) : (
            <EmptyState title={t("firstMessage", { name: person.name })} description={t("firstMessageHint")} />
          )}
        </div>
      )}
      <div className="p-3 border-t border-primary/[0.08] space-y-2">
        <div className="flex items-center gap-2">
          <label htmlFor="inbox-reply" className="sr-only">
            {t("replyLabel", { name: person.name })}
          </label>
          <textarea
            id="inbox-reply"
            dir={text ? "auto" : undefined}
            rows={2}
            maxLength={MAX_LENGTH}
            placeholder={t("replyPlaceholder")}
            value={text}
            onChange={(e) => write(e.target.value)}
            className="w-full text-xs rounded-xl bg-white border border-primary/[0.12] p-2.5 text-primary focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08] resize-none shadow-2xs hover:border-primary/25"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Button
            variant="primary"
            className="px-4 py-3 h-auto"
            onClick={send}
            disabled={!text.trim() || state !== "ready"}
            isLoading={sending}
            aria-label={t("send")}
            title={t("send")}
          >
            <Send className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
          </Button>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-neutral-500 flex-wrap">
          <span>{t("quickReplies")}</span>
          <button type="button" onClick={() => write(t("quick.validatedText"))} className={quick}>
            {t("quick.validatedLabel")}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => write(t("quick.moreInfoText"))} className={quick}>
            {t("quick.moreInfoLabel")}
          </button>
        </div>
      </div>
    </>
  );
}
