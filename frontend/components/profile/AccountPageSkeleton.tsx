import React from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";

const widths = {
  narrow: "max-w-3xl",
  default: "max-w-6xl",
  wide: "max-w-7xl",
} as const;

/**
 * Loading placeholder in the geometry of <AccountPage> (eyebrow, serif title, subtitle),
 * so routes that render through it can show a skeleton instead of a frozen page while
 * their data loads. Pass the body placeholder as children.
 */
export default function AccountPageSkeleton({
  width = "default",
  label,
  children,
}: {
  width?: keyof typeof widths;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-darnaBg pb-20 pt-8 sm:pt-12" aria-busy="true">
      <span className="sr-only" role="status">
        {label}
      </span>
      <div className={cn("mx-auto w-full px-4 sm:px-6 lg:px-8", widths[width])}>
        <Skeleton shape="pill" className="h-3 w-28" />
        <Skeleton className="mt-4 h-10 w-64 max-w-full rounded-xl" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full rounded-md" />
        <div className="mt-8 sm:mt-10">{children}</div>
      </div>
    </div>
  );
}
