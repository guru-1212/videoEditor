import type { NextConfig } from "next";

/** `npm run build:mobile`: static phone build (no API routes, no proxy), see src/lib/local. */
const mobile = process.env.NEXT_PUBLIC_LOCAL_MODE === "1";

const nextConfig: NextConfig = {
  // The worker uses these native/binary packages; keep them out of the Next.js bundle.
  serverExternalPackages: ["@napi-rs/canvas", "ffmpeg-static", "ffprobe-static"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(mobile
    ? {
        output: "export",
        distDir: "out-mobile",
        // Only .tsx pages: leaves out the API route handlers (route.ts) and the proxy (proxy.ts).
        pageExtensions: ["tsx"],
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
