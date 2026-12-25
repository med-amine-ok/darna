import React from "react";
import { BrandStarIcon } from "@/components/icons";
import { cn } from "@/components/ui";

export const STAR_VALUES = [1, 2, 3, 4, 5] as const;

/** One star, filled or empty (the brand star has its own colours, so the empty one overrides them). */
export function Star({ filled, size }: { filled: boolean; size: number }) {
  return (
    <BrandStarIcon
      size={size}
      className={cn("shrink-0", !filled && "[&_path]:fill-transparent [&_path]:stroke-primary-400")}
    />
  );
}

/** Read-only row of five stars; `label` is read by screen readers. */
export default function Stars({ value, label, size = 15 }: { value: number; label: string; size?: number }) {
  return (
    <span role="img" aria-label={label} className="inline-flex items-center gap-0.5">
      {STAR_VALUES.map((n) => (
        <Star key={n} filled={n <= Math.round(value)} size={size} />
      ))}
    </span>
  );
}
