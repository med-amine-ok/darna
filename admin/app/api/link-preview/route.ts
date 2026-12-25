import { NextResponse } from "next/server";
import { ApiError, api, currentApiToken } from "@/lib/api/client";

export const dynamic = "force-dynamic";

/** A slow page may take 8 s to read (backend apps/messaging/link_preview.py). */
const TIMEOUT_MS = 12_000;
const MAX_URL = 2_048;

/**
 * POST /api/link-preview {url}: title, description and picture of a link in a message.
 * A route and not a server action: the browser runs server actions one after the other,
 * so a slow page would hold back sending and receiving messages.
 */
export async function POST(request: Request) {
  if (!(await currentApiToken())) return new NextResponse(null, { status: 401 });
  const body = await request.json().catch(() => null);
  const url = body?.url;
  if (typeof url !== "string" || !url || url.length > MAX_URL) return new NextResponse(null, { status: 400 });
  try {
    return NextResponse.json(await api("/link-previews", { method: "POST", body: { url }, timeoutMs: TIMEOUT_MS }));
  } catch (error) {
    if (error instanceof ApiError) return new NextResponse(null, { status: error.status });
    throw error;
  }
}
