"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type MapComponent from "@/components/Map";

type MapProps = ComponentProps<typeof MapComponent>;

/**
 * Leaflet + MapLibre weigh close to 1 MB of JS. On detail pages the map sits far
 * below the fold, so loading it on mount blocked the main thread for seconds and
 * delayed the hero image (Lighthouse TBT/LCP). This wrapper only fetches the map
 * chunk once its slot comes within `rootMargin` of the viewport.
 */
export default function LazyMap({
  fallback,
  rootMargin = "600px",
  slotClassName = "w-full",
  ...mapProps
}: MapProps & { fallback: ReactNode; rootMargin?: string; slotClassName?: string }) {
  const slot = useRef<HTMLDivElement>(null);
  const [Map, setMap] = useState<typeof MapComponent | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      import("@/components/Map").then((mod) => {
        if (!cancelled) setMap(() => mod.default);
      });

    const el = slot.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          load();
        }
      },
      { rootMargin }
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [rootMargin]);

  if (Map) return <Map {...mapProps} />;
  return (
    <div ref={slot} className={slotClassName}>
      {fallback}
    </div>
  );
}
