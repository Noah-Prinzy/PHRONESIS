import type { NextConfig } from "next"

// Deployed, the backend lives on another domain. Its paths are forwarded from
// here so the browser only ever talks to this site, and the sign-in cookie is
// first-party. Locally BACKEND_ORIGIN is unset and the app calls the backend directly.
const backendOrigin = process.env.BACKEND_ORIGIN?.replace(/\/$/, "")
const backendPaths = ["/api/auth/:path*", "/auth-config", "/health", "/chat", "/speak", "/transcribe", "/observe", "/me", "/me/:path*"]

const nextConfig: NextConfig = {
  // The shared package ships TypeScript source, not a build.
  transpilePackages: ["@phronesis/shared"],
  async rewrites() {
    if (!backendOrigin) return []
    return backendPaths.map((source) => ({ source, destination: `${backendOrigin}${source}` }))
  },
}

export default nextConfig
