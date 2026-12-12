import path from "node:path";
import type { NextConfig } from "next";

const monorepoRoot = path.resolve(import.meta.dirname, "../..");

const nextConfig: NextConfig = {
  transpilePackages: ["@genesis/contracts", "@genesis/shared"],
  turbopack: {
    root: monorepoRoot,
  },
};

export default nextConfig;
