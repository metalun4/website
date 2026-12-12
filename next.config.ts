import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      // The MapLibre worker fetches vector tiles under its own response policy.
      {
        source: "/_next/static/media/maplibre-gl-worker.:hash.mjs",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'self' https://tiles.openfreemap.org" }],
      },
    ];
  },
  async redirects() {
    return ["www.aydemir.website", "baris.aydemir.website", "www.baris.aydemir.website"].map(host => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host.replaceAll(".", "\\.") }],
      destination: "https://aydemir.website/:path*",
      permanent: true,
    }));
  },
  // Isolated previews must not share a cache or dev lock with normal Next.
  distDir: process.env.YKS_ISOLATED === "1" ? ".next-isolated" : ".next",
  devIndicators: process.env.YKS_ISOLATED === "1" ? false : undefined,
  serverExternalPackages: ["pdfjs-dist", "pdf-lib"],
  outputFileTracingIncludes: {
    "/yks27/admin": ["./src/lib/exam-import/pdf-worker.generated.mjs", "./src/lib/exam-import/pdfjs-worker.generated.mjs", "./node_modules/pdfjs-dist/package.json", "./node_modules/pdfjs-dist/legacy/build/pdf.mjs"],
  },
  experimental: {
    agentUpgrade: "security",
    serverActions: { bodySizeLimit: "2300kb" },
  },
};

export default nextConfig;
