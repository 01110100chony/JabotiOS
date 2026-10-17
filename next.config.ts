import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  logging: { incomingRequests: { ignore: [/^\/q\//] }, serverFunctions: false },
  serverExternalPackages: ["@cantoo/pdf-lib", "@cantoo/fontkit", "sharp"],
  outputFileTracingIncludes: {
    "/*": [
      "src/server/files/fonts/NotoSans-Regular.ttf",
      "node_modules/sharp/**/*",
      "node_modules/@cantoo/pdf-lib/**/*",
      "node_modules/.pnpm/@img+sharp-*/node_modules/@img/sharp-*/**/*",
    ],
  },
  reactStrictMode: true,
};

export default nextConfig;
