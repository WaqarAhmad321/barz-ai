import path from "node:path";
import type { NextConfig } from "next";
import { readAppUrl } from "./src/lib/app-links";

readAppUrl(process.env.NEXT_PUBLIC_APP_URL);

// The compiled engine (pnpm prepare:shared), relative to this app; Turbopack has no custom
// export conditions and does not map the engine's ".js" imports back to its ".ts" sources.
const ENGINE_BUILD = "../shared/dist/engine/index.js";
const IMMUTABLE = "public, max-age=31536000, immutable";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: {
    root: path.resolve(import.meta.dirname, ".."),
    resolveAlias: { "@barz/shared/engine": ENGINE_BUILD },
  },
  headers() {
    return Promise.resolve([
      { source: "/:path*", headers: securityHeaders },
      { source: "/engine/:file*", headers: [{ key: "Cache-Control", value: IMMUTABLE }] },
    ]);
  },
};

export default nextConfig;
