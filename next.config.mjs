/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  // ADR 0002: the app renders plain <img> and never uses next/image, so the built-in Image Optimizer is
  // switched off. This closes the Next 14 Image Optimization advisories (RCE via AVIF/SVG, DoS, disk-cache
  // growth) until the upgrade to Next 15.5.x after MVP RC.
  images: { unoptimized: true },
  // Next 14 loads src/instrumentation.ts (the 60 s hold-expiry scanner) only with this flag.
  // M2: bcryptjs stays external so the password worker threads (password-pool.ts) can require it from node_modules at runtime.
  // The observability branch (M1) adds 'prom-client' to the same list: keep both when merging.
  experimental: { instrumentationHook: true, serverComponentsExternalPackages: ['bcryptjs'] },
  experimental: {
    instrumentationHook: true,
    // prom-client (M1 observability) stays a plain Node module: webpack must not bundle it into route and instrumentation chunks.
    serverComponentsExternalPackages: ['prom-client'],
  },
  // SCH139 (provider schedule page) was removed on 30/11; old links and bookmarks land on the dashboard calendar.
  async redirects() { return [{ source: '/provider/:providerId/schedule', destination: '/provider/:providerId/dashboard#lich', permanent: false }] },
};

export default nextConfig;
