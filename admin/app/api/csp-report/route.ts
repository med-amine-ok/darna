import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/csp-report: what the Content-Security-Policy (report-only, admin next.config.js)
 * would have blocked. Written as one JSON log line, for example
 *   {"type":"csp","directive":"script-src-elem","blocked":"https://evil.example","page":"/fr/listings/:id"}
 * so the hosting logs (Vercel > Logs, filter "csp") show what to allow or fix before
 * the policy is enforced. Only origins and page paths are kept (no query strings),
 * the body is capped, and at most MAX_PER_MINUTE lines per server process are written.
 */

const MAX_BODY = 8_192;
const MAX_PER_MINUTE = 60;
let windowStart = 0;
let written = 0;

/** Origin of a URL, or a CSP keyword such as "inline" or "eval"; never the full address. */
function origin(value: unknown): string {
  if (typeof value !== "string" || !value) return "?";
  try {
    return new URL(value).origin;
  } catch {
    return value.slice(0, 40);
  }
}

/** Page path with ids replaced by ":id", so the log groups pages, not people. */
function page(value: unknown): string {
  if (typeof value !== "string") return "?";
  try {
    return new URL(value).pathname
      .slice(0, 200)
      .split("/")
      .map((part) => (/\d/.test(part) && part.length >= 8 ? ":id" : part))
      .join("/");
  } catch {
    return "?";
  }
}

export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return new NextResponse(null, { status: 413 });

  const now = Date.now();
  if (now - windowStart > 60_000) {
    windowStart = now;
    written = 0;
  }
  if (written >= MAX_PER_MINUTE) return new NextResponse(null, { status: 204 });

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  // Old format: {"csp-report": {...}}; Reporting API: [{"type":"csp-violation","body":{...}}].
  const items = Array.isArray(data) ? data.map((r) => r?.body) : [(data as Record<string, unknown>)?.["csp-report"]];
  for (const report of items.slice(0, 10)) {
    if (!report || typeof report !== "object" || written >= MAX_PER_MINUTE) continue;
    const r = report as Record<string, unknown>;
    written += 1;
    console.log(
      JSON.stringify({
        type: "csp",
        directive: String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "?").slice(0, 40),
        blocked: origin(r["blocked-uri"] ?? r.blockedURL),
        page: page(r["document-uri"] ?? r.documentURL),
      }),
    );
  }
  return new NextResponse(null, { status: 204 });
}
