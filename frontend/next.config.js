const createNextIntlPlugin = require("next-intl/plugin");

const withNextIntl = createNextIntlPlugin("./i18n.ts");

// Uploaded pictures: Cloudinary in production (res.cloudinary.com below); in
// development the local media backend serves them from the API itself.
const apiOrigin = new URL(process.env.BACKEND_API_URL || "http://localhost:8000/api/v1");
const apiMediaHost = {
  protocol: apiOrigin.protocol.replace(":", ""),
  hostname: apiOrigin.hostname,
  ...(apiOrigin.port ? { port: apiOrigin.port } : {}),
  pathname: "/api/v1/media/**",
};

// Files of public/ have no hash in their name, so Next.js sends them with max-age=0 and
// every visit asks for them again. One day in the browser, a week served stale while it
// refreshes: a changed logo still shows up within a day. (/_next/static is already immutable.)
const PUBLIC_ASSET_CACHE = "public, max-age=86400, stale-while-revalidate=604800";

// Security headers on every page (security audit, 2026-12-11).
// The Content-Security-Policy starts in report-only mode: browsers block nothing yet and
// send what they would have blocked to /api/csp-report. Once the reports stay quiet,
// rename the header to "Content-Security-Policy" to enforce it.
const isDev = process.env.NODE_ENV !== "production";
const CSP = [
  "default-src 'self'",
  // Next.js inlines small scripts in each page; development also needs eval for fast refresh.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // Listing photos may come from any https host (photos added by web address).
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // Map style, tiles and glyphs (OpenFreeMap); development hot reload uses a websocket.
  `connect-src 'self' https://tiles.openfreemap.org${isDev ? " ws: http://localhost:*" : ""}`,
  // The map library draws in web workers created from blob: URLs.
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "report-uri /api/csp-report",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy-Report-Only", value: CSP },
  // Browsers use HTTPS only for this site for one year (no includeSubDomains until every
  // bladus.dz subdomain is known to run on HTTPS; browsers ignore it on plain http).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Location is used by "near me" search and the host address picker; nothing else is.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=(), usb=(), geolocation=(self)" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      ...["/brand/:path*", "/assets/:path*", "/icons/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: PUBLIC_ASSET_CACHE }],
      })),
    ];
  },
  images: {
    // AVIF first (typically 20 to 50% smaller than WebP for photos), WebP for older browsers.
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "ui-avatars.com",
      },
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "picsum.photos",
      },
      apiMediaHost,
    ],
  },
};

module.exports = withNextIntl(nextConfig);
