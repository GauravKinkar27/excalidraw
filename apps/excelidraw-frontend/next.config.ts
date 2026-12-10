import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @repo/common ships TypeScript source (shared zod schemas), so Next has to compile it.
  transpilePackages: ["@repo/common"],
};

export default nextConfig;
