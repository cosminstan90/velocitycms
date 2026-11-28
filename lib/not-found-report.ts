/**
 * Raportul unei pagini 404, trimis din browser (components/frontend/NotFoundLogger.tsx).
 *
 * Pagina 404 nu mai citeste antetele cererii (headers() ar face toate rutele ISR sa
 * cada cu 500 in productie), asa ca drumul cerut ajunge prin POST /api/not-found-log/report.
 */
export const MAX_REPORTED_PATH = 512

export type NotFoundReport = { path: string; referer: string | null }

/** Valideaza corpul cererii; null daca nu arata ca un drum intern plauzibil. */
export function parseNotFoundReport(body: unknown): NotFoundReport | null {
  if (!body || typeof body !== 'object') return null
  const { path, referer } = body as { path?: unknown; referer?: unknown }
  if (typeof path !== 'string') return null
  const p = path.trim()
  if (!p.startsWith('/') || p.startsWith('//') || p.length > MAX_REPORTED_PATH) return null
  if (/[\s\u0000-\u001f]/.test(p)) return null
  // Drumurile interne nu sunt adrese publice.
  if (p.startsWith('/api/') || p.startsWith('/_next/') || p.startsWith('/vcms-paginare')) return null
  const ref = typeof referer === 'string' && referer.length > 0 && referer.length <= 1024 ? referer : null
  return { path: p, referer: ref }
}
