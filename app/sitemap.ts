import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'
import { getListsOverview } from '@/lib/lists-data'
import { contentDate } from '@/lib/content-date'
import { buildSitemapEntries, type SitemapInput } from '@/lib/sitemap-builder'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const seo = await prisma.seoSettings.findFirst()
  const siteUrl = (seo?.siteUrl ?? 'http://localhost:3000').replace(/\/$/, '')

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

  // Home si /index-a-z arata toate articolele publicate: data celei mai recente modificari/publicari.
  const newest = await prisma.post.aggregate({
    where: { status: 'PUBLISHED' },
    _max: { updatedAt: true, publishedAt: true },
  })

  // Liste filtrate (/liste/<slug>): doar cele care trec pragurile (intrari suficiente, filtru selectiv)
  const siteRow = await prisma.site.findFirst({ where: { isActive: true }, select: { id: true } })
  const availableLists = (await getListsOverview(siteRow?.id ?? null)).filter((o) => o.availability.available)

  const stats = await prisma.post.groupBy({
    by: ['categoryId'],
    where: { status: 'PUBLISHED', noIndex: false, categoryId: { not: null } },
    _max: { updatedAt: true },
    _count: { _all: true },
  })
  const categories = await prisma.category.findMany({
    select: { id: true, slug: true, parentId: true, parent: { select: { slug: true } } },
  })

  const pages = await prisma.page.findMany({
    where: { status: 'PUBLISHED', noIndex: false },
    select: { slug: true, updatedAt: true },
  })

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

  // Autori: doar cei cu cel putin un articol publicat
  const authors = await prisma.user.findMany({
    where: { slug: { not: null }, posts: { some: { status: 'PUBLISHED', noIndex: false } } },
    select: {
      slug: true,
      posts: { where: { status: 'PUBLISHED', noIndex: false }, select: { updatedAt: true } },
    },
  })

  // Director: doar cu template-ul `divet` (altfel rutele dau 404) si doar fise publicate.
  const directorySite = await prisma.site.findFirst({
    where: { isActive: true },
    select: { id: true, template: true },
  })
  let directory: SitemapInput['directory'] = null
  if (directorySite?.template === 'divet') {
    const directorySeo = await prisma.seoSettings.findFirst({ where: { siteId: directorySite.id } })
    const listings = await prisma.listing.findMany({
      where: { siteId: directorySite.id, status: 'PUBLISHED' },
      select: { type: true, citySlug: true, slug: true, updatedAt: true },
    })
    directory = { siteUrl: directorySeo?.siteUrl ?? siteUrl, listings }
  }

  return buildSitemapEntries({
    siteUrl,
    newestPostDate: contentDate(newest._max),
    lists: availableLists.map((o) => ({ slug: o.def.slug, lastModified: o.lastModified })),
    categories,
    categoryStats: stats.map((s) => ({ categoryId: s.categoryId, maxUpdatedAt: s._max.updatedAt, count: s._count._all })),
    pages,
    tags: tagRows.map((t) => ({ slug: t.slug, postDates: t.posts.map((p) => p.post.updatedAt) })),
    authors: authors.map((a) => ({ slug: a.slug, postDates: a.posts.map((p) => p.updatedAt) })),
    posts,
    directory,
  })
}
