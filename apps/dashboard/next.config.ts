import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@relay-ai/postgres", "@relay-ai/runtime", "@relay-ai/core"],
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
};

export default config;
