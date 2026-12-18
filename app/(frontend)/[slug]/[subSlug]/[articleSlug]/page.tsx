/**
 * Route: /[slug]/[subSlug]/[articleSlug]
 * Article inside a subcategory.
 *
 * Param mapping:
 *   [slug]        = top-level category slug  (was [categorySlug])
 *   [subSlug]     = subcategory slug         (was [slug] / [subCategorySlug])
 *   [articleSlug] = article slug
 */
import { prisma } from '@/lib/prisma'
import { ogImages } from '@/lib/default-og'
import { ArticleView, ARTICLE_INCLUDE, getSiteData } from '@/components/frontend/ArticleView'
import { buildCanonicalUrl } from '@/lib/seo/canonical-builder'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

// ISR: HTML static, regenerat la 24 h si la cerere (lib/revalidate-content.ts) la publicare/editare.
export const revalidate = 86400

type Props = {
  params: Promise<{ slug: string; subSlug: string; articleSlug: string }>
}

export async function generateStaticParams() {
  // Return empty array — pages are generated on first request and cached by ISR
  // (revalidate = 7200). Pre-rendering at build time requires a live DB connection.
  return []
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug: categorySlug, subSlug: subCategorySlug, articleSlug: slug } = await params

  const post = await prisma.post.findFirst({
    where: {
      slug,
      status: 'PUBLISHED',
      category: { slug: subCategorySlug, parent: { slug: categorySlug, parentId: null } },
    },
    include: { author: { select: { name: true, email: true, slug: true } } },
  })

  if (!post) return { title: 'Articol negăsit' }

  const { siteName, siteUrl, defaultOgImage, seo } = await getSiteData(post.siteId)
  const title = post.metaTitle ?? post.title
  const description = post.metaDescription ?? post.excerpt ?? undefined

  let ogImageUrl: string | undefined
  for (const imageId of [post.ogImageId, post.featuredImageId]) {
    if (imageId) {
      const m = await prisma.media.findUnique({ where: { id: imageId }, select: { url: true } })
      if (m?.url) { ogImageUrl = m.url; break }
    }
  }
  if (!ogImageUrl && defaultOgImage) ogImageUrl = defaultOgImage

  const canonical = buildCanonicalUrl(
    post,
    { siteUrl },
    { slug: subCategorySlug, parent: { slug: categorySlug } }
  )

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

export default async function SubCategoryPostPage({ params }: Props) {
  const { slug: categorySlug, subSlug: subCategorySlug, articleSlug: slug } = await params

  const post = await prisma.post.findFirst({
    where: {
      slug,
      status: 'PUBLISHED',
      category: { slug: subCategorySlug, parent: { slug: categorySlug, parentId: null } },
    },
    include: ARTICLE_INCLUDE,
  })

  if (!post) notFound()

  return <ArticleView post={post} categorySlug={categorySlug} subCategorySlug={subCategorySlug} />
}
