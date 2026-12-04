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

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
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
