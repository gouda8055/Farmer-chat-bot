import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Our project rules live in CLAUDE.md; don't let Next.js generate AGENTS.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The /admin/import page reads the research files in content/ on the server,
  // so they must be shipped with that page when it runs on Vercel.
  outputFileTracingIncludes: {
    "/admin/import": ["./content/**/*.json"],
  },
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
