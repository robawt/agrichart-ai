import type { NextConfig } from 'next';

/**
 * `lib/marketData.ts` reads data/mandi_prices_fallback.json at request time.
 * Next's build tracer (nft) should pick this up automatically since the path
 * is built from literal segments, but serverless file-tracing has a history
 * of silently missing non-`import`ed files (see the many Vercel "ENOENT in
 * production, works in dev" reports for this exact pattern). Declaring it
 * explicitly costs nothing and removes that failure mode entirely.
 */
const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/api/advisory': ['./data/**'],
    '/api/predictions': ['./data/**'],
  },
};

export default nextConfig;
