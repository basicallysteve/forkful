import type { NextConfig } from 'next'
import { withSentryConfig } from '@sentry/nextjs'

const nextConfig: NextConfig = {
  // Next 16.5 `next dev` writes agent instructions into apps/web/AGENTS.md; we keep our own in CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // @forkful/core ships TypeScript source (no build step), so Next compiles it (#652).
  transpilePackages: ['@forkful/core'],
  // /sitemap.xml is the sitemap index. A route handler can't live at that path (it collides with
  // app/sitemap.ts's generateSitemaps routes), so it is served from /sitemap-index.xml.
  async rewrites() {
    return { beforeFiles: [{ source: '/sitemap.xml', destination: '/sitemap-index.xml' }] }
  },
  // Lets the Sentry browser profiler (instrumentation-client.ts) run. Without this
  // header browsers silently refuse to start the JS Self-Profiling API.
  async headers() {
    return [{ source: '/(.*)', headers: [{ key: 'Document-Policy', value: 'js-profiling' }] }]
  },
}

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // Strips Sentry SDK debug logging from webpack bundles only. Turbopack (the default for
  // `next dev` and `next build` in Next 16) ignores it, so no-op there. Sentry Logs are unaffected.
  webpack: { treeshake: { removeDebugLogging: true } },
})
