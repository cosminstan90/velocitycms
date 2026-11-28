import NextAuth from 'next-auth'
import authConfig from '@/auth.config'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { isInternalPaginationPath, paginationRewritePath } from '@/lib/pagination-rewrite'
import { TtlCache } from '@/lib/ttl-cache'

const { auth } = NextAuth(authConfig)

type RedirectHit = { toPath: string; statusCode: number; id: string } | null

// Rezultatele apelurilor interne, pastrate in procesul Node (proxy ruleaza in runtime-ul nodejs).
// Site-ul unui domeniu se schimba foarte rar; o redirectionare noua din admin se aplica in <= 60 s.
const SITE_TTL_MS = 5 * 60_000
const SITE_MISS_TTL_MS = 30_000
const siteCache = new TtlCache<string | null>(SITE_TTL_MS, 50)
const redirectCache = new TtlCache<RedirectHit>(60_000, 5_000)

async function handle(req: NextRequest, isLoggedIn: boolean) {
  const { pathname } = req.nextUrl
  // In spatele nginx, req.nextUrl descrie serverul intern; domeniul public vine din antetele de forward
  // (invelisul Auth.js il rezolva singur, dar nu mai trecem prin el pe paginile publice).
  const first = (v: string | null) => v?.split(',')[0]?.trim() || null
  const publicHost = first(req.headers.get('x-forwarded-host')) ?? first(req.headers.get('host')) ?? req.nextUrl.host
  const hostname = publicHost.split(':')[0]
  const proto = first(req.headers.get('x-forwarded-proto')) ?? req.nextUrl.protocol.replace(':', '')
  const origin = `${proto}://${publicHost}`
  // Apelurile interne merg direct la procesul Node (loopback), nu prin domeniul public -> nginx -> TLS.
  // next start / server.js seteaza PORT; INTERNAL_ORIGIN il poate suprascrie.
  const internalOrigin =
    process.env.INTERNAL_ORIGIN || (process.env.PORT ? `http://127.0.0.1:${process.env.PORT}` : origin)

  // Always inject pathname so server components (e.g. not-found.tsx) can read it
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set('x-pathname', pathname)

  // Domain-based site resolution via internal Node.js API (prisma/ioredis can't run in Edge)
  let resolvedSiteId: string | null | undefined = siteCache.get(hostname)
  if (resolvedSiteId === undefined) {
    resolvedSiteId = null
    try {
      const siteRes = await fetch(
        new URL(`/api/internal/site-lookup?domain=${encodeURIComponent(hostname)}`, internalOrigin),
        {
          headers: { 'x-internal-key': process.env.INTERNAL_API_KEY ?? '' },
          signal: AbortSignal.timeout(3_000),
        }
      )
      if (siteRes.ok) {
        resolvedSiteId = ((await siteRes.json()) as { siteId: string | null }).siteId
        siteCache.set(hostname, resolvedSiteId, resolvedSiteId ? SITE_TTL_MS : SITE_MISS_TTL_MS)
      }
    } catch {
      // Fail open — never block requests due to lookup failure (nothing cached)
    }
  }

  if (resolvedSiteId) {
    requestHeaders.set('x-site-id', resolvedSiteId)
  }

  // ── 301/302 redirect lookup ───────────────────────────────────────────────
  // Skip static assets, API routes, and admin (handled separately below)
  const isStaticOrApi =
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/admin') ||
    pathname === '/login' ||
    pathname === '/favicon.ico' ||
    /\.(?:ico|png|jpg|jpeg|gif|svg|webp|css|js|woff2?)$/.test(pathname)

  // Ruta interna de paginare nu e o adresa publica (ar dubla continutul paginilor ?page=N).
  if (isInternalPaginationPath(pathname)) {
    return NextResponse.rewrite(new URL('/404', req.url))
  }

  if (!isStaticOrApi && !resolvedSiteId) {
    return NextResponse.rewrite(new URL('/404', req.url))
  }

  if (!isStaticOrApi) {
    try {
      const lookupUrl = new URL('/api/internal/redirect-lookup', internalOrigin)
      lookupUrl.searchParams.set('path', pathname)
      lookupUrl.searchParams.set('domain', hostname)

      const cacheKey = `${hostname}|${pathname}`
      let redirect: RedirectHit | undefined = redirectCache.get(cacheKey)
      if (redirect === undefined) {
        const res = await fetch(lookupUrl.toString(), {
          headers: { 'x-internal-key': process.env.INTERNAL_API_KEY ?? '' },
          signal: AbortSignal.timeout(3_000),
        })
        if (res.ok) {
          redirect = ((await res.json()) as { redirect: RedirectHit }).redirect
          redirectCache.set(cacheKey, redirect)
        }
      }

      if (redirect) {
        const { toPath, statusCode, id } = redirect

        // Fire-and-forget hit increment — non-blocking
        const hitsUrl = new URL(`/api/redirects/${id}/hits`, internalOrigin)
        fetch(hitsUrl.toString(), {
          method: 'PATCH',
          headers: { 'x-internal-key': process.env.INTERNAL_API_KEY ?? '' },
        }).catch(() => {})

        const target = toPath.startsWith('http') ? toPath : new URL(toPath, origin).toString()
        return NextResponse.redirect(target, { status: statusCode })
      }
    } catch {
      // Fail open — never block a legitimate request due to Redis/lookup failure
    }
  }

  // ── Admin auth ────────────────────────────────────────────────────────────
  if (pathname.startsWith('/admin') && !isLoggedIn) {
    const loginUrl = new URL('/login', req.url)
    loginUrl.searchParams.set('callbackUrl', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // Redirect /login → dashboard when already authenticated
  if (pathname === '/login' && isLoggedIn) {
    return NextResponse.redirect(new URL('/admin/dashboard', req.url))
  }

  // ?page=N (N >= 2) pe o pagina de listare -> ruta ISR ascunsa; pagina 1 ramane cea statica.
  if (!isStaticOrApi) {
    const target = paginationRewritePath(pathname, req.nextUrl.searchParams.get('page'))
    if (target) {
      const url = req.nextUrl.clone()
      url.pathname = target
      return NextResponse.rewrite(url, { request: { headers: requestHeaders } })
    }
  }

  return NextResponse.next({
    request: { headers: requestHeaders },
  })
}

const withAuth = auth(async (req) => handle(req, !!req.auth))

/**
 * Sesiunea (si deci cookie-urile Auth.js) este citita doar pentru /admin si /login.
 * Paginile publice nu seteaza cookie-uri: vizitatorii nu au nevoie de ele, iar astfel
 * singurele cookie-uri de pe site sunt cele de publicitate, dupa acord.
 */
export default function proxy(req: NextRequest, event: Parameters<typeof withAuth>[1]) {
  const { pathname } = req.nextUrl
  if (pathname.startsWith('/admin') || pathname === '/login') return withAuth(req, event)
  return handle(req, false)
}

export const config = {
  // Run on all paths except static files and API routes
  // (API routes have their own auth; internal API must not be intercepted)
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|api/).*)'],
}
