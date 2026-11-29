"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Banner } from "@/components/ui/Feedback";

const POLL_MS = 4_000;
const GIVE_UP_MS = 120_000;

/**
 * Shown when the page was rendered while the backend was asleep (Render free plan).
 * Polls /api/health and refreshes the page data as soon as the backend answers,
 * so listings appear by themselves a few seconds later.
 */
export default function BackendWakeNotice() {
  const t = useTranslations("common.backendWaking");
  const router = useRouter();
  const [state, setState] = useState<"waking" | "slow">("waking");
  const started = useRef(Date.now());

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        if (res.ok) {
          if (!stopped) router.refresh();
          return;
        }
      } catch {
        /* keep polling */
      }
      if (stopped) return;
      if (Date.now() - started.current > GIVE_UP_MS) {
        setState("slow");
        return;
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-6 sm:px-6 lg:px-10" aria-live="polite">
      <Banner tone={state === "waking" ? "info" : "warning"} title={t(state === "waking" ? "title" : "slowTitle")}>
        {t(state === "waking" ? "body" : "slowBody")}
      </Banner>
    </div>
  );
}
