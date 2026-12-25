"use client";

import React, { useEffect, useMemo, useState } from "react";
import { splitLinks } from "@/lib/links";

/**
 * The text of a message with clickable links, and under it a card for the
 * first link: title, description and picture of the page. The backend reads the
 * page and sends the picture inline, so the linked site never sees the reader.
 */

interface Preview {
  title: string | null;
  description: string | null;
  site_name: string | null;
  image: string | null;
}

const RETRY_MS = 1_500;
/** Previews of this visit, so a list that redraws or a thread opened again asks nothing twice. */
const known = new Map<string, Promise<Preview | null>>();
// Two at a time: a long thread must not keep the server busy.
const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;

async function ask(url: string, retry = true): Promise<Preview | null> {
  const response = await fetch("/api/link-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (response.status === 503 && retry) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    return ask(url, false);
  }
  if (!response.ok) throw new Error(`link preview ${response.status}`);
  const preview = (await response.json()) as Preview;
  return preview.title ? preview : null;
}

function load(url: string): Promise<Preview | null> {
  const old = known.get(url);
  if (old) return old;
  const lane = nextLane++ % lanes.length;
  const answer = lanes[lane]
    .then(() => ask(url))
    .catch(() => {
      known.delete(url); // the next time it is shown tries again
      return null;
    });
  lanes[lane] = answer;
  known.set(url, answer);
  return answer;
}

function LinkCard({ href, onDark }: { href: string; onDark: boolean }) {
  // undefined: loading; null: nothing to show, the link in the text is enough.
  const [preview, setPreview] = useState<Preview | null>();
  useEffect(() => {
    let shown = true;
    load(href).then((value) => shown && setPreview(value));
    return () => {
      shown = false;
    };
  }, [href]);

  if (preview === null) return null;
  // Same height while loading, so the thread does not move when the card fills in.
  const box = `mt-2 flex h-20 w-72 max-w-full overflow-hidden rounded-xl whitespace-normal ${onDark ? "bg-white/15" : "bg-primary/[0.06]"}`;
  if (!preview) return <span className={`${box} animate-pulse motion-reduce:animate-none`} aria-hidden="true" />;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className={`${box} no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 ${
        onDark ? "hover:bg-white/20" : "hover:bg-primary/[0.1]"
      }`}
    >
      {preview.image && (
        // eslint-disable-next-line @next/next/no-img-element -- a small data: picture, nothing to optimize
        <img src={preview.image} alt="" width={80} height={80} className="h-20 w-20 shrink-0 object-cover" />
      )}
      <span className="flex min-w-0 flex-1 flex-col justify-center px-3 text-start text-xs leading-snug">
        <span dir="auto" className="truncate font-semibold">
          {preview.title}
        </span>
        {preview.description && (
          <span dir="auto" className="truncate opacity-80">
            {preview.description}
          </span>
        )}
        {/* The real host, not only the name the page gives itself. */}
        <bdi className="truncate opacity-80">{new URL(href).hostname.replace(/^www\./, "")}</bdi>
      </span>
    </a>
  );
}

export function MessageText({ text, onDark }: { text: string; onDark: boolean }) {
  const parts = useMemo(() => splitLinks(text), [text]);
  const first = parts.find((part) => part.href)?.href;
  return (
    <>
      <span dir="auto" className="block">
        {parts.map((part, i) =>
          part.href ? (
            <a
              key={i}
              href={part.href}
              target="_blank"
              rel="noopener noreferrer nofollow ugc"
              className="break-all rounded underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
            >
              <bdi>{part.text}</bdi>
            </a>
          ) : (
            part.text
          ),
        )}
      </span>
      {first && <LinkCard key={first} href={first} onDark={onDark} />}
    </>
  );
}
