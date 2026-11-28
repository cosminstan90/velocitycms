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
import { ArticleDispatcher } from '@/components/frontend/TemplateDispatcher'
import { generatePostSchema } from '@/lib/seo/schema-generator'
import { buildCanonicalUrl } from '@/lib/seo/canonical-builder'
import { getHealthLinks } from '@/lib/health-data'
import { getComparisonsFor } from '@/lib/comparison-data'
import { getListsForBreed } from '@/lib/lists-data'
import { getRelatedPosts } from '@/lib/related-data'
import { HEALTH_KEYS } from '@/lib/health'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

// ISR: HTML static, regenerat la 24 h si la cerere (lib/revalidate-content.ts) la publicare/editare.
export const revalidate = 86400

type Props = {
  params: Promise<{ slug: string; subSlug: string; articleSlug: string }>
}

async function getSiteData(siteId: string) {
  const [site, seo] = await Promise.all([
    prisma.site.findUnique({ where: { id: siteId } }),
    prisma.seoSettings.findFirst({ where: { siteId } }),
  ])
  return {
    siteName: seo?.siteName ?? site?.name ?? 'Site',
    siteUrl: seo?.siteUrl ?? `http://${site?.domain ?? 'localhost'}`,
    defaultOgImage: seo?.defaultOgImage ?? null,
    template: site?.template ?? 'default',
    seo,
  }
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
    include: {
      author: { select: { name: true, email: true, slug: true, title: true, bio: true, photo: true, website: true } },
      reviewedBy: { select: { name: true, slug: true, title: true, credentials: true } },
      category: { select: { id: true, name: true, slug: true, parent: { select: { id: true, name: true, slug: true } } } },
      tags: { include: { tag: { select: { id: true, name: true, slug: true } } } },
      fieldValues: {
        include: {
          fieldDefinition: { select: { fieldKey: true, fieldLabel: true, fieldType: true, sortOrder: true } },
        },
        orderBy: { fieldDefinition: { sortOrder: 'asc' } },
      },
    },
  })

  if (!post) notFound()

  const { siteName, siteUrl, defaultOgImage, template, seo } = await getSiteData(post.siteId)

  const navCategories = await prisma.category.findMany({
    where: { siteId: post.siteId, parentId: null },
    include: { _count: { select: { posts: true } } },
    orderBy: { name: 'asc' },
  })

  const featuredImage = post.featuredImageId
    ? await prisma.media.findUnique({ where: { id: post.featuredImageId }, select: { url: true, altText: true, width: true, height: true } })
    : null

  // Articole inrudite: scor dupa etichete comune, subcategorie, grup si campuri (lib/related.ts), calculat la randare.
  const relatedPosts = await getRelatedPosts(post.siteId, {
    id: post.id,
    groupSlug: post.category?.parent?.slug ?? post.category?.slug ?? null,
    subSlug: post.category?.parent ? post.category.slug : null,
    tagSlugs: post.tags.map((t) => t.tag.slug),
    fields: Object.fromEntries(post.fieldValues.map((f) => [f.fieldDefinition.fieldKey, f.value])),
    publishedAt: post.publishedAt,
  })

  const parentCategory = await prisma.category.findFirst({
    where: { slug: categorySlug, parentId: null },
    select: { name: true, slug: true },
  })

  const subCategory = post.category
    ? { name: post.category.name, slug: post.category.slug }
    : null

  const schemaPost = {
    id: post.id, title: post.title, slug: post.slug, excerpt: post.excerpt ?? null,
    contentJson: post.contentJson as Record<string, unknown>,
    metaTitle: post.metaTitle ?? null, metaDescription: post.metaDescription ?? null,
    publishedAt: post.publishedAt ?? null, updatedAt: post.updatedAt, createdAt: post.createdAt,
    author: post.author ? { name: post.author.name ?? null, email: post.author.email, slug: post.author.slug ?? null } : null,
    reviewedBy: post.reviewedBy ?? null,
    reviewedAt: post.reviewedAt ?? null,
    featuredImage: featuredImage ? { url: featuredImage.url, altText: featuredImage.altText ?? null } : null,
    category: post.category ?? null, noIndex: post.noIndex, canonicalUrl: post.canonicalUrl ?? null,
  }
  const schema = generatePostSchema(schemaPost, { siteName, siteUrl, defaultOgImage })

  const healthLinks = await getHealthLinks({
    siteId: post.siteId,
    postSlug: post.slug,
    postTitle: post.title,
    groupSlug: categorySlug,
    subSlug: subCategorySlug,
    breedsValue: post.fieldValues.find((f) => f.fieldDefinition.fieldKey === HEALTH_KEYS.breeds)?.value ?? null,
  })

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }}
      />
      <ArticleDispatcher
        template={template}
        post={{
          ...post,
          featuredImage: featuredImage
            ? { url: featuredImage.url, altText: featuredImage.altText ?? null, width: featuredImage.width ?? null, height: featuredImage.height ?? null }
            : null,
          author: post.author ?? null,
          category: post.category ?? null,
        }}
        relatedPosts={relatedPosts as any}
        site={{ siteName, siteUrl }}
        subCategory={subCategory}
        breadcrumbExtra={parentCategory ? [{ name: parentCategory.name, href: `/${categorySlug}` }] : []}
        seoSettings={seo}
        categories={navCategories}
        fieldValues={post.fieldValues}
        healthLinks={{
          ...healthLinks,
          comparisons: await getComparisonsFor(post.siteId, post.slug),
          lists: await getListsForBreed(post.siteId, post.slug),
        }}
      />
    </>
  )
}
