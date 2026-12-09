import type { NextConfig } from "next";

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
};

export default nextConfig;
