/**
 * Revalidarea paginilor ISR dupa o schimbare de continut (articol, pagina statica, categorie).
 *
 * Cum potriveste Next 16 (next/dist/server/lib/implicit-tags.js):
 *  - o pagina randata primeste tagul drumului concret (`/caini/rase/doberman`) si taguri derivate
 *    din FISIERUL rutei, cu tot cu grupul: `/(frontend)/[slug]/[subSlug]/page`, `/(frontend)/layout`...
 *  - `revalidatePath('/caini/rase')` (fara `type`) loveste tagul drumului concret;
 *    `revalidatePath('/caini/rase', 'page')` produce `/caini/rase/page`, care NU exista: apelurile vechi
 *    de acest fel nu invalidau nimic. Pentru un tipar se trece fisierul rutei cu grup + 'page'.
 *  - Revalidarea e lenesa: pagina se regenereaza la urmatoarea vizita, deci un tipar e ieftin.
 */
import { revalidatePath } from 'next/cache'
import { buildPostPath } from '@/lib/seo/canonical-builder'
import { revalidateNavigation } from '@/lib/navigation'
import { PAGINATED_ROUTE_PATTERNS } from '@/lib/pagination-rewrite'
import { TEAM_PAGE_SLUG } from '@/lib/team'

export type PathCategory = { slug: string; parent?: { slug: string } | null } | null | undefined
export type PathPost = { slug: string; category?: PathCategory }

const FRONTEND_GROUP = '/(frontend)'

/** Pagini care listeaza articole din tot site-ul. */
export const SITE_WIDE_PATHS = [
  '/',
  '/index-a-z',
  '/liste',
  '/comparatie',
  '/blog',
  '/sitemap.xml',
  '/sitemap-images.xml',
  '/feed.xml',
  '/llms.txt',
  '/llms-full.txt',
  // /echipa: membrii sunt autorii/recenzentii articolelor publicate (lib/team-data.ts)
  `/${TEAM_PAGE_SLUG}`,
] as const

/** Tipare de ruta (fara grup) ale caror pagini depind de lista articolelor publicate. */
export const SITE_WIDE_ROUTE_PATTERNS = [
  '/liste/[slug]',
  '/comparatie/[slug]',
  '/eticheta/[slug]',
  '/autor/[slug]',
  ...PAGINATED_ROUTE_PATTERNS,
] as const

export type RevalidationPlan = { paths: string[]; patterns: string[] }

/** Articolul, subcategoria si grupul (radacina) lui. */
export function postPaths(post: PathPost): string[] {
  const category = post.category ?? null
  const paths = [buildPostPath({ slug: post.slug }, category)]
  if (category) {
    if (category.parent) paths.push(`/${category.parent.slug}`, `/${category.parent.slug}/${category.slug}`)
    else paths.push(`/${category.slug}`)
  }
  return paths
}

/** Grupul si subcategoria (pagina de listare a unei categorii). */
export function categoryPaths(category: { slug: string; parent?: { slug: string } | null }): string[] {
  return category.parent ? [`/${category.parent.slug}`, `/${category.parent.slug}/${category.slug}`] : [`/${category.slug}`]
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

/**
 * Planul pentru unul sau mai multe articole schimbate. Se trec si starea veche si cea noua
 * (slug sau categorie schimbate, depublicare): ambele drumuri trebuie invalidate.
 */
export function planPostRevalidation(posts: PathPost[]): RevalidationPlan {
  return {
    paths: unique([...posts.flatMap(postPaths), ...SITE_WIDE_PATHS]),
    patterns: [...SITE_WIDE_ROUTE_PATTERNS],
  }
}

/** Pagina statica (model Page) la /<slug>. */
export function planPageRevalidation(slugs: string[]): RevalidationPlan {
  return {
    paths: unique([...slugs.filter(Boolean).map((s) => `/${s}`), '/', '/sitemap.xml', '/llms.txt', '/llms-full.txt']),
    patterns: [],
  }
}

/** Categorie creata/editata/stearsa: listarea ei, plus tot ce afiseaza meniul si numaratorile. */
export function planCategoryRevalidation(
  categories: Array<{ slug: string; parent?: { slug: string } | null }>,
): RevalidationPlan {
  return {
    paths: unique([...categories.flatMap(categoryPaths), ...SITE_WIDE_PATHS]),
    // Meniul (numaratori pe categorii) apare pe toate paginile: invalidam tot frontend-ul.
    patterns: [...SITE_WIDE_ROUTE_PATTERNS, '/[slug]/[subSlug]/[articleSlug]', '/[slug]/[subSlug]', '/[slug]'],
  }
}

/** Aplica planul. Nu arunca niciodata (in afara unui context Next, revalidatePath arunca). */
export function applyRevalidation(plan: RevalidationPlan): string[] {
  const done: string[] = []
  for (const path of plan.paths) {
    try {
      revalidatePath(path)
      done.push(path)
    } catch {
      // teste / scripturi fara context Next
    }
  }
  for (const pattern of plan.patterns) {
    try {
      revalidatePath(`${FRONTEND_GROUP}${pattern}`, 'page')
      done.push(`${FRONTEND_GROUP}${pattern}`)
    } catch {
      // idem
    }
  }
  revalidateNavigation()
  return done
}

export function revalidatePosts(posts: PathPost[]): string[] {
  return applyRevalidation(planPostRevalidation(posts))
}

export function revalidatePages(slugs: string[]): string[] {
  return applyRevalidation(planPageRevalidation(slugs))
}

export function revalidateCategories(categories: Array<{ slug: string; parent?: { slug: string } | null }>): string[] {
  return applyRevalidation(planCategoryRevalidation(categories))
}
