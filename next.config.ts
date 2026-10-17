import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  logging: { incomingRequests: { ignore: [/^\/q\//] }, serverFunctions: false },
  serverExternalPackages: ["@cantoo/pdf-lib", "@cantoo/fontkit", "sharp"],
  outputFileTracingIncludes: {
    "/*": ["src/server/files/fonts/NotoSans-Regular.ttf"],
  },
  reactStrictMode: true,
};

export default nextConfig;
