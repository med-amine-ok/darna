import { NextResponse } from "next/server";
import { probeBackend } from "@/lib/api/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/health: is the Django backend awake?
 * Polled by <BackendWakeNotice/> while Render's free instance starts. Each poll
 * is also a request to the backend, so it keeps the wake-up going.
 */
export async function GET() {
  const up = await probeBackend(4_000);
  return NextResponse.json({ backend: up ? "up" : "waking" }, { status: up ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
