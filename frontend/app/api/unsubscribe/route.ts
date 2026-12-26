import { NextRequest, NextResponse } from "next/server";
import { ApiError, api } from "@/lib/api/client";

export const dynamic = "force-dynamic";

const MAX_TOKEN = 500;

/**
 * Stop optional emails with the signed link of an email, without signing in.
 *
 * Two callers:
 * - the /unsubscribe page, with JSON { token, all };
 * - mail apps (their own "Unsubscribe" button, RFC 8058), which POST
 *   "List-Unsubscribe=One-Click" to this address with ?token=.
 * The signed token is the permission, so no session or Origin check is needed.
 * GET does nothing on purpose: mail scanners open links.
 */
export async function POST(request: NextRequest) {
  const isJson = request.headers.get("content-type")?.toLowerCase().startsWith("application/json");
  const body = isJson ? await request.json().catch(() => null) : null;
  const token = typeof body?.token === "string" ? body.token : request.nextUrl.searchParams.get("token");
  if (!token || token.length > MAX_TOKEN) return NextResponse.json({ ok: false, code: "INVALID" }, { status: 400 });

  try {
    await api("/notifications/unsubscribe", { method: "POST", anonymous: true, body: { token, all: body?.all === true } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) {
      return NextResponse.json({ ok: false, code: "INVALID" }, { status: 400 });
    }
    console.error("[unsubscribe]", error);
    return NextResponse.json({ ok: false, code: "SERVER_ERROR" }, { status: 502 });
  }
}
