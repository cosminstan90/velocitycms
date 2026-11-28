import type { MetadataRoute } from 'next'
import { buildCanonicalUrl, type CanonicalCategory } from '@/lib/seo/canonical-builder'
import { categoryLastModified } from '@/lib/sitemap-categories'
import { categoryTotals, isCategoryIndexable } from '@/lib/category-visibility'
import { buildDirectoryPaths } from '@/lib/director'
import { isTagIndexable } from '@/lib/seo/tag-index'
import { latestDate } from '@/lib/content-date'
import type { ListingType } from '@/lib/listings'

/**
 * Ultima modificare de continut a paginilor definite in cod (nu au rand in baza de date).
 * Actualizeaza data cand schimbi continutul paginii sau datele pe care le afiseaza
 * (lib/glossary.ts, lib/tools/*). Nu folosi niciodata momentul cererii: Google ignora
 * lastmod-ul intregului sitemap daca vede date care se schimba la fiecare cerere.
 */
export const STATIC_PAGES_LASTMOD: Readonly<Record<string, string>> = {
  '/glosar': '2026-11-04T19:50:04Z',
  '/instrumente': '2026-11-04T07:49:30Z',
  '/instrumente/varsta-caine': '2026-11-04T07:49:30Z',
  '/instrumente/aliment-periculos': '2026-11-04T07:49:30Z',
}

export type SitemapInput = {
  siteUrl: string
  /** Cea mai recenta modificare (updatedAt/publishedAt) dintre articolele publicate: home si /index-a-z. */
  newestPostDate: Date | null
  /** Listele /liste/<slug> disponibile, cu data celei mai recente fise incluse. */
  lists: Array<{ slug: string; lastModified: Date | null }>
  categories: Array<{ id: string; slug: string; parentId: string | null; parent: { slug: string } | null }>
  categoryStats: Array<{ categoryId: string | null; maxUpdatedAt: Date | null; count: number }>
  pages: Array<{ slug: string; updatedAt: Date }>
  tags: Array<{ slug: string; postDates: Date[] }>
  authors: Array<{ slug: string | null; postDates: Date[] }>
  posts: Array<{ slug: string; canonicalUrl: string | null; updatedAt: Date; category: CanonicalCategory | null }>
  directory: {
    siteUrl: string
    listings: Array<{ type: ListingType; citySlug: string; slug: string; updatedAt: Date }>
  } | null
}

const lastMod = (d: Date | null | undefined) => (d ? { lastModified: d } : {})

/**
 * Intrarile sitemap.xml. Functie pura: aceleasi date de intrare => acelasi rezultat, indiferent de ora
 * cererii. Fara changefreq/priority (Google le ignora); lastmod vine doar din date reale de continut.
 */
export function buildSitemapEntries(input: SitemapInput): MetadataRoute.Sitemap {
  const siteUrl = input.siteUrl.replace(/\/$/, '')
  const entries: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, ...lastMod(input.newestPostDate) },
    ...Object.entries(STATIC_PAGES_LASTMOD).map(([path, date]) => ({
      url: `${siteUrl}${path}`,
      lastModified: new Date(date),
    })),
    { url: `${siteUrl}/index-a-z`, ...lastMod(input.newestPostDate) },
  ]

  // Liste filtrate (/liste/<slug>): doar cele disponibile; hub-ul /liste ia data celei mai noi liste.
  if (input.lists.length > 0) {
    entries.push({ url: `${siteUrl}/liste`, ...lastMod(latestDate(input.lists.map((l) => l.lastModified))) })
    for (const l of input.lists) entries.push({ url: `${siteUrl}/liste/${l.slug}`, ...lastMod(l.lastModified) })
  }

  // Categorii: doar cele indexabile (>= CATEGORY_INDEX_MIN articole publicate; un grup isi numara subcategoriile)
  const catLastMod = categoryLastModified(input.categories, input.categoryStats)
  const totals = categoryTotals(
    input.categories.map((c) => ({
      id: c.id,
      parentId: c.parentId,
      directCount: input.categoryStats.find((s) => s.categoryId === c.id)?.count ?? 0,
    })),
  )
  for (const cat of input.categories) {
    const lastModified = catLastMod.get(cat.id)
    if (!lastModified) continue
    if (!isCategoryIndexable(totals.get(cat.id) ?? 0)) continue
    if (cat.parentId === null) {
      entries.push({ url: `${siteUrl}/${cat.slug}`, lastModified })
    } else if (cat.parent) {
      entries.push({ url: `${siteUrl}/${cat.parent.slug}/${cat.slug}`, lastModified })
    }
  }

  for (const page of input.pages) {
    entries.push({ url: `${siteUrl}/${page.slug}`, lastModified: page.updatedAt })
  }

  // Etichete: doar cele cu destule articole publicate (lib/seo/tag-index.ts)
  for (const tag of input.tags) {
    if (!isTagIndexable(tag.postDates.length)) continue
    entries.push({ url: `${siteUrl}/eticheta/${tag.slug}`, ...lastMod(latestDate(tag.postDates)) })
  }

  for (const author of input.authors) {
    if (!author.slug) continue
    entries.push({ url: `${siteUrl}/autor/${author.slug}`, ...lastMod(latestDate(author.postDates)) })
  }

  for (const post of input.posts) {
    entries.push({ url: buildCanonicalUrl(post, { siteUrl }, post.category), lastModified: post.updatedAt })
  }

  if (input.directory) {
    const directoryUrl = input.directory.siteUrl.replace(/\/$/, '')
    for (const e of buildDirectoryPaths(input.directory.listings)) {
      entries.push({ url: `${directoryUrl}${e.path}`, lastModified: e.lastModified })
    }
  }

  return entries
}
