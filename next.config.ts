import type { NextConfig } from 'next'
import { LEGACY_STATIC_REDIRECTS } from './lib/legacy-static-redirects'
import { isValidIndexNowKey } from './lib/indexnow'

// Origins allowed to call the public headless API.
// Populate via env: CORS_ALLOWED_ORIGINS=https://site1.com,https://site2.com
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

// Domeniile Google necesare pentru AdSense si mesajul de consimtamant.
const googleAdsHosts = [
  'https://pagead2.googlesyndication.com',
  'https://fundingchoicesmessages.google.com',
  'https://googleads.g.doubleclick.net',
  'https://tpc.googlesyndication.com',
  'https://www.googletagservices.com',
  'https://partner.googleadservices.com',
  'https://www.google.com',
  'https://*.adtrafficquality.google',
  'https://ep2.adtrafficquality.google',
].join(' ')

const nextConfig: NextConfig = {
  // ── TypeScript ────────────────────────────────────────────────────────────
  // Type errors are checked locally via `tsc --noEmit`. During production
  // builds on the VPS the generated Prisma types can differ slightly from
  // the local dev environment, causing false-positive implicit-any errors.
  typescript: { ignoreBuildErrors: true },

  // ── Output ────────────────────────────────────────────────────────────────
  // Standalone mode: produces a self-contained build for Docker deployment.
  // The build output in .next/standalone includes a minimal server.js.
  output: 'standalone',

  // ── Caching ───────────────────────────────────────────────────────────────
  // Paginile ISR (revalidate = 86400) trimit `s-maxage=86400, stale-while-revalidate=604800`:
  // stale-while-revalidate = expireTime - revalidate (7 zile de servire "stale" pentru un CDN).
  expireTime: 86400 + 604800,
  poweredByHeader: false,

  // ── Images ────────────────────────────────────────────────────────────────
  images: {
    formats: ['image/avif', 'image/webp'],
    // Coloana de continut are max 1100px; fara 2048/3840, crawlerele nu mai cer variante uriase
    // (/_next/image?w=3840 coincidea cu depasirea memoriei si restarturile pm2).
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    // Variantele optimizate raman 30 de zile in cache-ul de pe disc (implicit 4 h): mai putin sharp.
    minimumCacheTTL: 2592000,
    // Sursele sunt imagini de articol (<= cativa MB); limita protejeaza memoria procesului unic.
    maximumResponseBody: 15_000_000,
    // In dezvoltare, uploadurile vin de pe localhost; optimizatorul blocheaza implicit IP-urile locale.
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== 'production',
    // Doar hosturile folosite efectiv: uploaduri proprii + sursele de imagini ale articolelor (Wikimedia Commons, Unsplash).
    // Alt host de imagini se adauga aici explicit; nu mai optimizam orice URL https.
    remotePatterns: [
      { protocol: 'https', hostname: 'divet.ro' },
      { protocol: 'https', hostname: 'upload.wikimedia.org' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'http', hostname: 'localhost' },
    ],
  },

  experimental: {
    // Implicit sharp foloseste toate nucleele in paralel; pe un singur proces cu limita de memorie,
    // 2 conversii simultane tin varfurile de RAM (libvips, in afara heap-ului V8) sub control.
    imgOptConcurrency: 2,
  },

  // ── HTTP headers ──────────────────────────────────────────────────────────
  async headers() {
    const securityHeaders = [
      { key: 'X-Frame-Options',           value: 'DENY' },
      { key: 'X-Content-Type-Options',    value: 'nosniff' },
      { key: 'Referrer-Policy',           value: 'strict-origin-when-cross-origin' },
      // Doar in productie (HTTPS); pe localhost ar fixa browserul pe HTTPS.
      ...(process.env.NODE_ENV === 'production'
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
        : []),
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), payment=()',
      },
      {
        key: 'Content-Security-Policy',
        // Reasonably strict CSP — tighten further in production if no inline scripts are needed
        value: [
          "default-src 'self'",
          `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${googleAdsHosts}`, // unsafe-eval needed by Next.js HMR
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https:",
          "font-src 'self' data:",
          "connect-src 'self' https:",
          // Reclame Google AdSense + mesajul de consimtamant (Privacy & messaging) ruleaza in iframe-uri Google.
          `frame-src 'self' ${googleAdsHosts}`,
          "frame-ancestors 'none'",
        ].join('; '),
      },
    ]

    // CORS origin header builder for public API
    const corsOrigin =
      allowedOrigins.length > 0
        ? allowedOrigins.join(', ')
        : '*' // fallback: open (restrict in production via env)

    return [
      // ── Security headers on all routes ──────────────────────────────────
      {
        source: '/(.*)',
        headers: securityHeaders,
      },

      // ── CORS: public headless API only ───────────────────────────────────
      {
        source: '/api/public/(.*)',
        headers: [
          { key: 'Access-Control-Allow-Origin',  value: corsOrigin },
          { key: 'Access-Control-Allow-Methods', value: 'GET, OPTIONS' },
          {
            key: 'Access-Control-Allow-Headers',
            value: 'Content-Type, X-API-Key',
          },
          { key: 'Access-Control-Max-Age', value: '86400' },
        ],
      },

      // ── Long-lived cache for immutable Next.js assets ────────────────────
    ]
  },

  // ── Rewrites ──────────────────────────────────────────────────────────────
  // Files written to public/media/uploads at runtime are unknown to Next's
  // startup scan of public/. Anything Next cannot resolve falls through to a
  // route handler that reads from disk per request.
  async rewrites() {
    return {
      beforeFiles: [] as { source: string; destination: string }[],
      afterFiles: [],
      fallback: [
        { source: '/media/uploads/:path*', destination: '/api/media-file/:path*' },
      ],
      // IndexNow: fisierul-cheie /{INDEXNOW_KEY}.txt (cheia se citeste la build/start; fara ea, nu exista rewrite).
      ...(isValidIndexNowKey(process.env.INDEXNOW_KEY)
        ? { beforeFiles: [{ source: `/${process.env.INDEXNOW_KEY}.txt`, destination: '/api/indexnow-key' }] }
        : {}),
    }
  },

  // ── Redirects ─────────────────────────────────────────────────────────────
  // Note: runtime redirects are handled by the custom middleware (Redis lookup).
  // Only add static build-time redirects here.
  async redirects() {
    return [...LEGACY_STATIC_REDIRECTS]
  },
}

export default nextConfig
