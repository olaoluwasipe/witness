import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@witnessai/db", "@witnessai/schema"],
  serverExternalPackages: ["@prisma/client", "bullmq", "ioredis"],
};

export default nextConfig;
