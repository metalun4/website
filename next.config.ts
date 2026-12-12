import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

function buildCsp({ mapTiles = false }: { mapTiles?: boolean } = {}) {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${mapTiles ? " https://tiles.openfreemap.org" : ""}`,
    `worker-src 'self'${mapTiles ? " blob:" : ""}`,
    ...(mapTiles ? ["child-src 'self' blob:"] : []),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}

const baseSecurityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Content-Security-Policy", value: buildCsp() },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: baseSecurityHeaders,
      },
      {
        source: "/nobetci-eczaneler",
        headers: [{ key: "Content-Security-Policy", value: buildCsp({ mapTiles: true }) }],
      },
      {
        source: "/nobetci-eczaneler/:path*",
        headers: [{ key: "Content-Security-Policy", value: buildCsp({ mapTiles: true }) }],
      },
      // The MapLibre worker fetches vector tiles under its own response policy.
      {
        source: "/_next/static/media/maplibre-gl-worker.:hash.mjs",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'self' https://tiles.openfreemap.org" }],
      },
      {
        source: "/yks27/:path*",
        // Native form POSTs need their origin for Server Actions. Never send the report URL off-site.
        headers: [{ key: "Referrer-Policy", value: "same-origin" }],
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
