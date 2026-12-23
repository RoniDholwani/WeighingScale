import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Stop `next dev` from writing AGENTS.md into the project.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
