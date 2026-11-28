/**
 * Paginare fara a face paginile de listare dinamice.
 *
 * Paginile de listare sunt ISR (statice), deci nu pot citi `searchParams`: un singur acces la
 * `searchParams` ar face ruta dinamica la fiecare cerere. URL-urile publice raman insa `?page=N`.
 * proxy.ts rescrie intern `/caini/rase?page=3` in `/vcms-paginare/3/caini/rase`, o ruta ascunsa
 * care reexporta aceeasi pagina si primeste numarul paginii ca parametru de ruta (`params.page`),
 * deci este si ea ISR, cate o intrare in cache pe fiecare pagina. Pagina 1 (URL-ul canonic,
 * fara `?page` sau cu `?page=1` / valoare invalida, ca pana acum) nu este rescrisa.
 */
export const PAGINATION_PREFIX = '/vcms-paginare'

/**
 * Cea mai mare pagina rescrisa; numerele mai mari ajung toate pe aceasta (un singur raspuns 404 in cache).
 * Cea mai lunga listare are cateva zeci de pagini; paginile peste ultima dau 404 (isPageOutOfRange).
 */
export const MAX_REWRITE_PAGE = 500

/** Primul segment al rutelor statice/rezervate: nu sunt prinse de [slug] / [slug]/[subSlug]. */
const RESERVED_FIRST_SEGMENTS = new Set([
  'admin',
  'login',
  'api',
  'cautare',
  'director',
  'glosar',
  'index-a-z',
  'instrumente',
  'liste',
  'media',
  'vcms-paginare',
  '_next',
])

/** Rute cu paginare proprie si un singur segment fix. */
const STATIC_LISTINGS = new Set(['blog', 'comparatie'])
/** Rute cu paginare de forma /<prefix>/<slug>. */
const PREFIXED_LISTINGS = new Set(['autor', 'eticheta'])

/** Numarul paginii din `?page=` doar daca cere o pagina >= 2 (altfel se serveste pagina 1). */
export function requestedPage(raw: string | null | undefined): number | null {
  const v = raw?.trim()
  if (!v || !/^\d+$/.test(v)) return null
  const n = Number(v)
  if (n < 2) return null
  return Math.min(n, MAX_REWRITE_PAGE)
}

/**
 * Drumul intern pentru o cerere paginata, sau null daca cererea nu se rescrie.
 * `pageParam` este prima valoare a lui `?page=` (URLSearchParams.get).
 */
export function paginationRewritePath(pathname: string, pageParam: string | null | undefined): string | null {
  const page = requestedPage(pageParam)
  if (page === null) return null

  const trimmed = pathname.replace(/\/+$/, '')
  if (!trimmed.startsWith('/')) return null
  const segments = trimmed.split('/').slice(1)
  if (segments.length === 0 || segments.length > 2) return null
  if (segments.some((s) => s === '' || s.includes('.'))) return null

  const [first] = segments
  if (RESERVED_FIRST_SEGMENTS.has(first)) return null

  if (STATIC_LISTINGS.has(first)) {
    // /blog si /comparatie au paginare; /comparatie/<slug> este o pagina de comparatie, fara paginare.
    return segments.length === 1 ? `${PAGINATION_PREFIX}/${page}/${first}` : null
  }
  if (PREFIXED_LISTINGS.has(first)) {
    return segments.length === 2 ? `${PAGINATION_PREFIX}/${page}/${segments.join('/')}` : null
  }
  // /[slug] (categorie radacina / pagina statica) si /[slug]/[subSlug] (subcategorie / articol).
  return `${PAGINATION_PREFIX}/${page}/${segments.join('/')}`
}

/** Cererile directe catre ruta ascunsa nu sunt URL-uri publice. */
export function isInternalPaginationPath(pathname: string): boolean {
  return pathname === PAGINATION_PREFIX || pathname.startsWith(`${PAGINATION_PREFIX}/`)
}

/** Tiparele de ruta ale paginilor ascunse, pentru revalidatePath(..., 'page'). */
export const PAGINATED_ROUTE_PATTERNS = [
  `${PAGINATION_PREFIX}/[page]/[slug]`,
  `${PAGINATION_PREFIX}/[page]/[slug]/[subSlug]`,
  `${PAGINATION_PREFIX}/[page]/autor/[slug]`,
  `${PAGINATION_PREFIX}/[page]/eticheta/[slug]`,
  `${PAGINATION_PREFIX}/[page]/blog`,
  `${PAGINATION_PREFIX}/[page]/comparatie`,
] as const
