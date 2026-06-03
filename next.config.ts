import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Stop the browser / Vercel edge from holding onto a stale copy of the
  // page after we ship a new UI. Static assets (`/_next/static/*`) still
  // get aggressively cached by their content-hashed filenames.
  async headers() {
    return [
      {
        source: "/",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, max-age=0, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
