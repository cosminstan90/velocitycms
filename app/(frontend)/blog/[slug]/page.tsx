import { prisma } from '@/lib/prisma'
import { ogImages } from '@/lib/default-og'
import { ArticleDispatcher } from '@/components/frontend/TemplateDispatcher'
import { generatePostSchema } from '@/lib/seo/schema-generator'
import { readSources } from '@/lib/publisher/sources'
import { buildCanonicalUrl } from '@/lib/seo/canonical-builder'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

// ISR: HTML static, regenerat la 24 h si la cerere (lib/revalidate-content.ts) la publicare/editare.
export const revalidate = 86400

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams() {
  // Return empty array — pages are generated on first request and cached by ISR
  // (revalidate = 7200). Pre-rendering all slugs at build time requires a live
  // DB connection which is not available in the Docker build stage.
  return []
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params

  const post = await prisma.post.findFirst({
    where: { slug, status: 'PUBLISHED', categoryId: null },
    include: {
      author: { select: { name: true, email: true, slug: true } },
      category: { select: { name: true, slug: true } },
    },
  })

  if (!post) return { title: 'Articol negăsit' }

  const seo = await prisma.seoSettings.findFirst({ where: { siteId: post.siteId } })
  const siteName = seo?.siteName ?? 'Site'
  const siteUrl = seo?.siteUrl ?? 'http://localhost'

  const title = post.metaTitle ?? post.title
  const description = post.metaDescription ?? post.excerpt ?? undefined

  let ogImageUrl: string | undefined
  if (post.ogImageId) {
    const ogMedia = await prisma.media.findUnique({ where: { id: post.ogImageId }, select: { url: true } })
    ogImageUrl = ogMedia?.url
  } else if (post.featuredImageId) {
    const featMedia = await prisma.media.findUnique({ where: { id: post.featuredImageId }, select: { url: true } })
    ogImageUrl = featMedia?.url
  }
  if (!ogImageUrl && seo?.defaultOgImage) ogImageUrl = seo.defaultOgImage

  const canonical = buildCanonicalUrl(post, { siteUrl }, null)

  return {
    title: `${title} | ${siteName}`,
    description,
    robots: post.noIndex ? { index: false, follow: false } : undefined,
    openGraph: {
      title: post.ogTitle ?? title,
      description: post.ogDescription ?? description,
      url: canonical,
      images: ogImages(siteUrl, ogImageUrl),
      type: 'article',
      publishedTime: post.publishedAt?.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
    },
    twitter: { card: 'summary_large_image', images: ogImages(siteUrl, ogImageUrl) },
    alternates: { canonical },
  }
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params

  const post = await prisma.post.findFirst({
    where: { slug, status: 'PUBLISHED', categoryId: null },
    include: {
      author: { select: { name: true, email: true, slug: true, title: true, bio: true, photo: true, website: true } },
      category: { select: { id: true, name: true, slug: true, parent: { select: { id: true, name: true, slug: true } } } },
      tags: { select: { tag: { select: { id: true, name: true, slug: true } } } },
      fieldValues: {
        include: {
          fieldDefinition: { select: { fieldKey: true, fieldLabel: true, fieldType: true, sortOrder: true } },
        },
        orderBy: { fieldDefinition: { sortOrder: 'asc' } },
      },
    },
  })

  if (!post) notFound()

  const site = await prisma.site.findUnique({ where: { id: post.siteId } })
  const seo = await prisma.seoSettings.findFirst({ where: { siteId: post.siteId } })

  const siteData = {
    siteName: seo?.siteName ?? site?.name ?? 'Site',
    siteUrl: seo?.siteUrl ?? `http://${site?.domain ?? 'localhost'}`,
    defaultOgImage: seo?.defaultOgImage ?? null,
  }

  const navCategories = await prisma.category.findMany({
    where: { siteId: post.siteId, parentId: null },
    include: { _count: { select: { posts: true } } },
    orderBy: { name: 'asc' },
  })

  // Fetch featured image separately
  const featuredImage = post.featuredImageId
    ? await prisma.media.findUnique({
        where: { id: post.featuredImageId },
        select: { url: true, altText: true, width: true, height: true, credit: true, license: true, sourceUrl: true },
      })
    : null

  // Related posts: same site, no category, exclude current, last 3
  const relatedPosts = await prisma.post.findMany({
    where: {
      status: 'PUBLISHED',
      siteId: post.siteId,
      categoryId: null,
      id: { not: post.id },
    },
    take: 6,
    orderBy: { publishedAt: 'desc' },
    include: {
      author: { select: { name: true, email: true } },
      category: { select: { name: true, slug: true, parent: { select: { name: true, slug: true } } } },
    },
  })

  // Fetch featured images for related posts
  const relatedImageIds = relatedPosts.map((p) => p.featuredImageId).filter((id): id is string => !!id)
  const relatedMediaItems =
    relatedImageIds.length > 0
      ? await prisma.media.findMany({
          where: { id: { in: relatedImageIds } },
          select: { id: true, url: true, altText: true },
        })
      : []
  const relatedMediaMap = new Map(relatedMediaItems.map((m) => [m.id, m]))

  const mappedRelatedPosts = relatedPosts.map((p) => {
    const media = p.featuredImageId ? (relatedMediaMap.get(p.featuredImageId) ?? null) : null
    return {
      ...p,
      featuredImage: media ? { url: media.url, altText: media.altText ?? null } : null,
      author: p.author ?? null,
      category: p.category ?? null,
    }
  })

  const schemaPost = {
    id: post.id,
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt ?? null,
    contentJson: post.contentJson as Record<string, unknown>,
    metaTitle: post.metaTitle ?? null,
    metaDescription: post.metaDescription ?? null,
    publishedAt: post.publishedAt ?? null,
    updatedAt: post.updatedAt,
    createdAt: post.createdAt,
    author: post.author ? { name: post.author.name ?? null, email: post.author.email, slug: post.author.slug ?? null } : null,
    featuredImage: featuredImage
      ? { url: featuredImage.url, altText: featuredImage.altText ?? null, credit: featuredImage.credit, license: featuredImage.license, sourceUrl: featuredImage.sourceUrl }
      : null,
    category: post.category ?? null,
    noIndex: post.noIndex,
    canonicalUrl: post.canonicalUrl ?? null,
  }

  const schema = generatePostSchema(schemaPost, siteData)

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }}
      />
      <ArticleDispatcher
        template={site?.template ?? 'default'}
        post={{
          ...post,
          sources: readSources(post.sources),
          featuredImage: featuredImage
            ? { url: featuredImage.url, altText: featuredImage.altText ?? null, width: featuredImage.width ?? null, height: featuredImage.height ?? null, credit: featuredImage.credit, license: featuredImage.license, sourceUrl: featuredImage.sourceUrl }
            : null,
          author: post.author ?? null,
          category: post.category ?? null,
        }}
        relatedPosts={mappedRelatedPosts}
        site={siteData}
        seoSettings={seo ?? null}
        categories={navCategories}
        fieldValues={post.fieldValues}
      />
    </>
  )
}
