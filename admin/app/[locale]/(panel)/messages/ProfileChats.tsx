"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Flag } from "lucide-react";
import { listMessageProfiles, listProfileThreads, readProfileThread } from "@/lib/actions/messages";
import { unwrap } from "@/lib/actions/result";
import type { MessageProfile, ProfileThread, StaffMessage } from "@/lib/api/messages";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { Link } from "@/navigation";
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

/** Every profile that chatted, then the people they chatted with, then the messages (read only). */
export default function ProfileChats({ locale }: { locale: string }) {
  const t = useTranslations("inbox");
  const search = useSearch();
  const [profile, setProfile] = useState<MessageProfile | null>(null);
  const [thread, setThread] = useState<ProfileThread | null>(null);
  const load = useCallback(async (page: number) => unwrap(await listMessageProfiles(search.query, page)), [search.query]);
  const list = useGrowingList(load);

  return (
    <TwoPanes
      showContent={thread !== null}
      list={
        profile ? (
          <ProfileThreads
            key={profile.id}
            profile={profile}
            selectedId={thread?.id}
            onSelect={setThread}
            onBack={() => {
              setProfile(null);
              setThread(null);
            }}
            locale={locale}
          />
        ) : (
          <>
            <SearchBox value={search.text} onChange={search.setText} />
            <ListBody
              label={t("profilesLabel")}
              state={list.state}
              isEmpty={list.rows.length === 0}
              empty={t(search.query ? "noMatch" : "noProfiles")}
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
                  subtitle={`${t(row.is_host ? "host" : "traveler")} · ${t("chatCount", { count: row.conversation_count })}`}
                  onClick={() => setProfile(row)}
                  locale={locale}
                />
              ))}
            </ListBody>
          </>
        )
      }
    >
      {profile && thread ? (
        <ThreadReader key={thread.id} profile={profile} thread={thread} onBack={() => setThread(null)} locale={locale} />
      ) : (
        <div className="flex-1 grid place-items-center">
          <EmptyState title={t(profile ? "chooseThread" : "chooseProfile")} />
        </div>
      )}
    </TwoPanes>
  );
}

function ProfileThreads(props: {
  profile: MessageProfile;
  selectedId?: string;
  onSelect: (thread: ProfileThread) => void;
  onBack: () => void;
  locale: string;
}) {
  const t = useTranslations("inbox");
  const { profile } = props;
  const load = useCallback(async (page: number) => unwrap(await listProfileThreads(profile.id, page)), [profile.id]);
  const list = useGrowingList(load);
  return (
    <>
      <PersonHeader person={profile} back={<BackButton label={t("allProfiles")} onClick={props.onBack} />} />
      <ListBody
        label={t("threadsOf", { name: profile.name })}
        state={list.state}
        isEmpty={list.rows.length === 0}
        empty={t("noThreads")}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        onLoadMore={list.loadMore}
        onRetry={list.restart}
      >
        {list.rows.map((row) => (
          <ListRow
            key={row.id}
            name={row.other.name || t("deletedAccount")}
            avatar={row.other.avatar_url}
            date={row.last_message.created_at}
            subtitle={[t(row.profile_side === "guest" ? "host" : "traveler"), row.title, row.booking_reference].filter(Boolean).join(" · ")}
            preview={row.last_message.preview}
            mark={
              row.flagged && (
                <span className="shrink-0 mt-1 text-accent-700" title={t("flagged")}>
                  <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="sr-only">{t("flagged")}</span>
                </span>
              )
            }
            selected={row.id === props.selectedId}
            onClick={() => props.onSelect(row)}
            locale={props.locale}
          />
        ))}
      </ListBody>
    </>
  );
}

function ThreadReader(props: { profile: MessageProfile; thread: ProfileThread; onBack: () => void; locale: string }) {
  const t = useTranslations("inbox");
  const tCommon = useTranslations("common");
  const { error } = useToast();
  const { profile, thread } = props;
  const [messages, setMessages] = useState<StaffMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [state, setState] = useState<LoadState>("loading");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const other = thread.other.name || t("deletedAccount");

  useEffect(() => {
    let current = true;
    setState("loading");
    readProfileThread(thread.id)
      .then((result) => {
        const page = unwrap(result);
        if (!current) return;
        setMessages(page.messages);
        setHasOlder(page.hasMore);
        setState("ready");
      })
      .catch(() => current && setState("failed"));
    return () => {
      current = false;
    };
  }, [thread.id, attempt]);

  const loadOlder = async () => {
    setLoadingOlder(true);
    try {
      const page = unwrap(await readProfileThread(thread.id, { before: messages[0].id }));
      setMessages((old) => [...page.messages, ...old]);
      setHasOlder(page.hasMore);
    } catch {
      error(t("loadFailed"));
    } finally {
      setLoadingOlder(false);
    }
  };

  // The chosen profile sits on the reading end side, the other person opposite.
  const profileSide = thread.profile_side === "guest" ? "guest" : "host_member";

  return (
    <>
      <div className="p-4 border-b border-primary/[0.08] flex items-center gap-2 bg-darnaBg/30">
        <BackButton label={t("back")} onClick={props.onBack} className="lg:hidden" />
        <div className="min-w-0">
          <h2 className="font-semibold text-sm text-primary truncate">
            <bdi>{profile.name}</bdi> · {" "}
            {thread.other.user_id ? (
              <Link href={`/users/${thread.other.user_id}`} className="underline underline-offset-2 hover:text-primary-900">
                <bdi>{other}</bdi>
              </Link>
            ) : (
              <bdi>{other}</bdi>
            )}
          </h2>
          <p className="text-[11px] text-neutral-500 truncate">
            {[thread.title, thread.booking_reference].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      {state === "ready" ? (
        <MessageLog
          label={t("messagesBetween", { name: profile.name, other })}
          messages={messages}
          isEnd={(message) => message.side === profileSide}
          hasOlder={hasOlder}
          loadingOlder={loadingOlder}
          onLoadOlder={loadOlder}
          locale={props.locale}
        />
      ) : (
        <div className="flex-1 grid place-items-center text-xs text-neutral-500" aria-busy={state === "loading"}>
          {state === "loading" ? (
            tCommon("loading")
          ) : (
            <EmptyState
              title={t("loadFailed")}
              action={
                <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                  {t("retry")}
                </Button>
              }
            />
          )}
        </div>
      )}
      <p className="p-3 border-t border-primary/[0.08] text-[11px] text-neutral-500">{t("readOnly")}</p>
    </>
  );
}
