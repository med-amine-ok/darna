import "server-only";

import { headers } from "next/headers";
import { rethrowNextSignal } from "@/lib/api/client";

/**
 * Best-effort client IP for rate limiting and the audit trail.
 * First entry of X-Forwarded-For, then X-Real-IP, else "unknown".
 * (Only trustworthy behind a proxy that overwrites these headers.)
 */
export async function getClientIp(): Promise<string> {
  try {
    const h = (await headers());
    const forwarded = h.get("x-forwarded-for");
    const first = forwarded?.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
    const real = h.get("x-real-ip")?.trim();
    if (real) return real.slice(0, 64);
  } catch (error) {
    rethrowNextSignal(error);
    // headers() is unavailable outside a request scope
  }
  return "unknown";
}
