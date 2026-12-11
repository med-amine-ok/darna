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

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return ["/brand/:path*", "/assets/:path*", "/icons/:path*"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: PUBLIC_ASSET_CACHE }],
    }));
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
