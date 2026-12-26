"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { Banner } from "@/components/ui/Feedback";

type State = "ask" | "done" | "invalid";

/** Two buttons, no sign-in and no questions: this type of email, or every optional one. */
export default function UnsubscribeClient({ token }: { token: string }) {
  const t = useTranslations("legal.unsubscribe");
  const [state, setState] = useState<State>(token ? "ask" : "invalid");
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const [failed, setFailed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);

  // The buttons disappear with the answer: move focus to the new title so it is read out.
  useEffect(() => {
    if (state === "done") title.current?.focus();
  }, [state]);

  const stop = async (which: "one" | "all") => {
    setBusy(which);
    setFailed(false);
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, all: which === "all" }),
      });
      if (res.ok) setState("done");
      else if (res.status === 400) setState("invalid");
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <h1 ref={title} tabIndex={-1} className="font-serif text-display-md text-primary-900 focus:outline-none [text-wrap:balance]">
        {state === "done" ? t("doneTitle") : t("title")}
      </h1>
      <p className="mt-3 text-body text-primary-600">
        {state === "done" ? t("doneBody") : state === "invalid" ? t("invalid") : t("body")}
      </p>
      {failed && (
        <div className="mt-5 text-start">
          <Banner tone="danger">{t("failed")}</Banner>
        </div>
      )}
      <div className="mt-8 flex flex-col gap-3">
        {state === "ask" ? (
          <>
            <Button size="lg" fullWidth loading={busy === "one"} disabled={busy !== null} onClick={() => stop("one")}>
              {t("one")}
            </Button>
            <Button size="lg" fullWidth variant="tertiary" loading={busy === "all"} disabled={busy !== null} onClick={() => stop("all")}>
              {t("all")}
            </Button>
          </>
        ) : (
          <Button size="lg" fullWidth variant="tertiary" href="/notifications">
            {t("preferences")}
          </Button>
        )}
      </div>
    </>
  );
}
