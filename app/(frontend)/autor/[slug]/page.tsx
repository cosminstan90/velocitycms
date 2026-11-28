import { prisma } from '@/lib/prisma'
import { ogImages } from '@/lib/default-og'
import { parsePageParam, isPageOutOfRange } from '@/lib/pagination'
import { AuthorDispatcher } from '@/components/frontend/TemplateDispatcher'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CARD_META_KEYS } from '@/lib/fields'
import { truncateAtWord } from '@/lib/seo/author-schema'

// ISR: HTML static, regenerat la 24 h si la cerere (lib/revalidate-content.ts) la publicare/editare.
export const revalidate = 86400

const POSTS_PER_PAGE = 12

type Props = {
  params: Promise<{ slug: string ; page?: string }>
}

export async function generateStaticParams() {
  return []
}

async function getSiteData() {
  const site = await prisma.site.findFirst({ where: { isActive: true } })
  const seo = site ? await prisma.seoSettings.findFirst({ where: { siteId: site.id } }) : null
  return {
    siteId: site?.id ?? null,
    template: site?.template ?? 'default',
    siteName: seo?.siteName ?? site?.name ?? 'Site',
    siteUrl: seo?.siteUrl ?? `http://${site?.domain ?? 'localhost'}`,
    seo,
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const { siteName, siteUrl } = await getSiteData()

  const author = await prisma.user.findUnique({ where: { slug } })
  if (!author) return { title: 'Autor negăsit' }

  const name = author.name ?? author.email
  const title = `${name} | ${siteName}`
  const description = truncateAtWord(author.bio ?? `Articole scrise de ${name} pe ${siteName}`)
  const canonical = `${siteUrl.replace(/\/$/, '')}/autor/${slug}`

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      images: ogImages(siteUrl, author.photo),
    },
  }
}

export default async function AuthorPage({ params }: Props) {
  // `page` exista doar pe ruta interna /vcms-paginare/[page]/... (rescriere ?page=N din proxy.ts);
  // pe URL-ul canonic lipseste, deci pagina 1 ramane statica (ISR).
  const { slug, page: pageParam } = await params
  const currentPage = parsePageParam(pageParam)
  const skip = (currentPage - 1) * POSTS_PER_PAGE

  const { siteId, template, siteName, siteUrl, seo } = await getSiteData()
  if (!siteId) notFound()

  const author = await prisma.user.findUnique({ where: { slug } })
  if (!author) notFound()

  const [rawPosts, totalCount] = await Promise.all([
    prisma.post.findMany({
      where: { status: 'PUBLISHED', siteId: siteId!, OR: [{ authorId: author.id }, { reviewedById: author.id }] },
      take: POSTS_PER_PAGE,
      skip,
      orderBy: { publishedAt: 'desc' },
      include: {
        category: { select: { name: true, slug: true, parent: { select: { name: true, slug: true } } } },
        fieldValues: {
          where: { fieldDefinition: { fieldKey: { in: [...CARD_META_KEYS] } } },
          select: { value: true, fieldDefinition: { select: { fieldKey: true } } },
        },
      },
    }),
    prisma.post.count({ where: { status: 'PUBLISHED', siteId: siteId!, OR: [{ authorId: author.id }, { reviewedById: author.id }] } }),
  ])
  const totalPages = Math.ceil(totalCount / POSTS_PER_PAGE)
  // Pagina peste ultima: 404, nu o intrare ISR noua pe fiecare numar de pagina (pagina 1 e mereu valida).
  if (isPageOutOfRange(currentPage, totalPages)) notFound()

  const imageIds = rawPosts.map((p) => p.featuredImageId).filter((id): id is string => !!id)
  const mediaMap = new Map(
    imageIds.length
      ? (await prisma.media.findMany({ where: { id: { in: imageIds } }, select: { id: true, url: true, altText: true } })).map((m) => [m.id, m])
      : []
  )

  const posts = rawPosts.map((p) => ({
    ...p,
    featuredImage: p.featuredImageId ? (mediaMap.get(p.featuredImageId) ?? null) : null,
    author: null,
    category: p.category ?? null,
  }))

  let navCategories: any[] = []
  try {
    navCategories = await prisma.category.findMany({
      where: { siteId: siteId!, parentId: null },
      include: { _count: { select: { posts: true } } },
      orderBy: { name: 'asc' },
    })
  } catch { /* no-op */ }

  return (
    <AuthorDispatcher
      template={template}
      author={{
        name: author.name,
        slug: author.slug,
        title: author.title,
        bio: author.bio,
        photo: author.photo,
        website: author.website,
        credentials: author.credentials,
      }}
      posts={posts}
      pagination={{ currentPage, totalPages, totalCount }}
      site={{ siteName, siteUrl }}
      categories={navCategories}
      seoSettings={seo}
    />
  )
}
