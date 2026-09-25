import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The shared package ships TypeScript source, not a build.
  transpilePackages: ["@phronesis/shared"],
}

export default nextConfig
