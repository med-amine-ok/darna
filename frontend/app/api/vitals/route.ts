import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/vitals: one Core Web Vitals measure from a visitor's browser
 * (components/WebVitals.tsx). Written as one JSON log line, for example
 *   {"type":"web-vital","name":"LCP","value":2310,"rating":"good","path":"/fr/listings/:id","net":"4g"}
 * so the hosting logs (Vercel > Logs, filter "web-vital") give real-user
 * LCP, INP and CLS per page. Ids in the path are replaced by ":id" so the
 * log groups pages, not people.
 */

const NAMES = new Set(["LCP", "INP", "CLS", "FCP", "TTFB"]);
const RATINGS = new Set(["good", "needs-improvement", "poor"]);
const NETS = new Set(["slow-2g", "2g", "3g", "4g"]);
const MAX_BODY = 1_024;

function pagePattern(path: unknown): string {
  if (typeof path !== "string" || !path.startsWith("/")) return "?";
  return path
    .slice(0, 200)
    .split("/")
    .map((part) => (/\d/.test(part) && part.length >= 8 ? ":id" : part))
    .join("/");
}

export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return new NextResponse(null, { status: 413 });
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const name = String(data.name);
  const value = Number(data.value);
  if (!NAMES.has(name) || !Number.isFinite(value) || value < 0) return new NextResponse(null, { status: 400 });

  console.log(
    JSON.stringify({
      type: "web-vital",
      name,
      value: name === "CLS" ? Math.round(value * 1000) / 1000 : Math.round(value),
      rating: RATINGS.has(String(data.rating)) ? data.rating : undefined,
      nav: typeof data.nav === "string" ? data.nav.slice(0, 20) : undefined,
      path: pagePattern(data.path),
      net: NETS.has(String(data.net)) ? data.net : undefined,
    }),
  );
  return new NextResponse(null, { status: 204 });
}
