import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'
import { buildCanonicalUrl } from '@/lib/seo/canonical-builder'
import { categoryLastModified } from '@/lib/sitemap-categories'
import { categoryTotals, isCategoryIndexable } from '@/lib/category-visibility'
import { buildDirectoryPaths } from '@/lib/director'
import { isTagIndexable } from '@/lib/seo/tag-index'
import { getListsOverview } from '@/lib/lists-data'

// Static (ISR): regenerated hourly and on demand when content is published (lib/revalidate-content.ts).
export const revalidate = 3600

function latest(dates: Date[]): Date | undefined {
  return dates.reduce<Date | undefined>((max, d) => (!max || d > max ? d : max), undefined)
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const seo = await prisma.seoSettings.findFirst()
  const siteUrl = (seo?.siteUrl ?? 'http://localhost:3000').replace(/\/$/, '')

  // Posts (also used for the /index-a-z lastModified)
  const posts = await prisma.post.findMany({
    where: { status: 'PUBLISHED', noIndex: false },
    select: {
      slug: true,
      updatedAt: true,
      canonicalUrl: true,
      category: { select: { slug: true, parent: { select: { slug: true } } } },
    },
    orderBy: { publishedAt: 'desc' },
  })
  const newestPostUpdate = posts.reduce<Date | null>(
    (max, p) => (!max || p.updatedAt > max ? p.updatedAt : max),
    null,
  )

  const entries: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: newestPostUpdate ?? undefined, changeFrequency: 'daily', priority: 1.0 },
    { url: `${siteUrl}/glosar`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${siteUrl}/instrumente`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${siteUrl}/instrumente/varsta-caine`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${siteUrl}/instrumente/aliment-periculos`, changeFrequency: 'weekly', priority: 0.6 },
    {
      url: `${siteUrl}/index-a-z`,
      lastModified: newestPostUpdate ?? undefined,
      changeFrequency: 'daily',
      priority: 0.6,
    },
  ]

  // Liste filtrate (/liste/<slug>): doar cele care trec pragurile (intrari suficiente, filtru selectiv)
  const siteRow = await prisma.site.findFirst({ where: { isActive: true }, select: { id: true } })
  const availableLists = (await getListsOverview(siteRow?.id ?? null)).filter((o) => o.availability.available)
  if (availableLists.length > 0) {
    entries.push({ url: `${siteUrl}/liste`, lastModified: newestPostUpdate ?? undefined, changeFrequency: 'weekly', priority: 0.6 })
    for (const o of availableLists) {
      entries.push({ url: `${siteUrl}/liste/${o.def.slug}`, lastModified: newestPostUpdate ?? undefined, changeFrequency: 'weekly', priority: 0.7 })
    }
  }

  // Categories: only indexable ones (>= CATEGORY_INDEX_MIN published articles; a group counts its subcategories)
  const stats = await prisma.post.groupBy({
    by: ['categoryId'],
    where: { status: 'PUBLISHED', noIndex: false, categoryId: { not: null } },
    _max: { updatedAt: true },
    _count: { _all: true },
  })
  const categories = await prisma.category.findMany({
    select: { id: true, slug: true, parentId: true, parent: { select: { slug: true } } },
  })
  const lastMod = categoryLastModified(
    categories,
    stats.map((s) => ({ categoryId: s.categoryId, maxUpdatedAt: s._max.updatedAt })),
  )
  const totals = categoryTotals(
    categories.map((c) => ({
      id: c.id,
      parentId: c.parentId,
      directCount: stats.find((s) => s.categoryId === c.id)?._count._all ?? 0,
    })),
  )
  for (const cat of categories) {
    const lastModified = lastMod.get(cat.id)
    if (!lastModified) continue
    if (!isCategoryIndexable(totals.get(cat.id) ?? 0)) continue
    if (cat.parentId === null) {
      entries.push({ url: `${siteUrl}/${cat.slug}`, lastModified, changeFrequency: 'weekly', priority: 0.8 })
    } else if (cat.parent) {
      entries.push({ url: `${siteUrl}/${cat.parent.slug}/${cat.slug}`, lastModified, changeFrequency: 'weekly', priority: 0.7 })
    }
  }

  // Published pages
  const pages = await prisma.page.findMany({
    where: { status: 'PUBLISHED', noIndex: false },
    select: { slug: true, updatedAt: true },
  })
  for (const page of pages) {
    entries.push({ url: `${siteUrl}/${page.slug}`, lastModified: page.updatedAt, changeFrequency: 'monthly', priority: 0.5 })
  }

  // Tag pages: only tags with enough published posts to be more than a thin page (lib/seo/tag-index.ts)
  const tagRows = await prisma.tag.findMany({
    where: { posts: { some: { post: { status: 'PUBLISHED', noIndex: false } } } },
    select: {
      slug: true,
      posts: {
        where: { post: { status: 'PUBLISHED', noIndex: false } },
        select: { post: { select: { updatedAt: true } } },
      },
    },
  })
  const tags = tagRows.filter((t) => isTagIndexable(t.posts.length))
  for (const tag of tags) {
    entries.push({ url: `${siteUrl}/eticheta/${tag.slug}`, lastModified: latest(tag.posts.map((p) => p.post.updatedAt)), changeFrequency: 'weekly', priority: 0.5 })
  }

  // Author pages: only authors with at least one published post
  const authors = await prisma.user.findMany({
    where: { slug: { not: null }, posts: { some: { status: 'PUBLISHED', noIndex: false } } },
    select: {
      slug: true,
      posts: { where: { status: 'PUBLISHED', noIndex: false }, select: { updatedAt: true } },
    },
  })
  for (const author of authors) {
    if (!author.slug) continue
    entries.push({ url: `${siteUrl}/autor/${author.slug}`, lastModified: latest(author.posts.map((p) => p.updatedAt)), changeFrequency: 'monthly', priority: 0.6 })
  }

  for (const post of posts) {
    entries.push({
      url: buildCanonicalUrl(post, { siteUrl }, post.category),
      lastModified: post.updatedAt,
      changeFrequency: 'monthly',
      priority: 0.6,
    })
  }

  // Director: doar cu template-ul `divet` (altfel rutele dau 404) si doar fise publicate.
  const directorySite = await prisma.site.findFirst({
    where: { isActive: true },
    select: { id: true, template: true },
  })
  if (directorySite?.template === 'divet') {
    const directorySeo = await prisma.seoSettings.findFirst({ where: { siteId: directorySite.id } })
    const directoryUrl = (directorySeo?.siteUrl ?? siteUrl).replace(/\/$/, '')
    const listings = await prisma.listing.findMany({
      where: { siteId: directorySite.id, status: 'PUBLISHED' },
      select: { type: true, citySlug: true, slug: true, updatedAt: true },
    })
    for (const e of buildDirectoryPaths(listings)) {
      entries.push({
        url: `${directoryUrl}${e.path}`,
        lastModified: e.lastModified,
        changeFrequency: 'weekly',
        priority: e.priority,
      })
    }
  }

  return entries
}
