/**
 * Randarea unui articol din subcategorie (/[grup]/[subcategorie]/[articol]), partajata de pagina publica
 * (ISR, doar PUBLISHED) si de previzualizarea drafturilor (/previzualizare/[id], dinamica, cu link semnat).
 */
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { ArticleDispatcher } from '@/components/frontend/TemplateDispatcher'
import { generatePostSchema } from '@/lib/seo/schema-generator'
import { getHealthLinks } from '@/lib/health-data'
import { getComparisonsFor } from '@/lib/comparison-data'
import { getListsForBreed } from '@/lib/lists-data'
import { getRelatedPosts } from '@/lib/related-data'
import { HEALTH_KEYS } from '@/lib/health'
import { readSources } from '@/lib/publisher/sources'

export async function getSiteData(siteId: string) {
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

export const ARTICLE_INCLUDE = {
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
} satisfies Prisma.PostInclude

export type ArticleViewPost = Prisma.PostGetPayload<{ include: typeof ARTICLE_INCLUDE }>

export async function ArticleView({
  post,
  categorySlug,
  subCategorySlug,
}: {
  post: ArticleViewPost
  categorySlug: string
  subCategorySlug: string
}) {
  const { siteName, siteUrl, defaultOgImage, template, seo } = await getSiteData(post.siteId)

  const navCategories = await prisma.category.findMany({
    where: { siteId: post.siteId, parentId: null },
    include: { _count: { select: { posts: true } } },
    orderBy: { name: 'asc' },
  })

  const featuredImage = post.featuredImageId
    ? await prisma.media.findUnique({
        where: { id: post.featuredImageId },
        select: { url: true, altText: true, width: true, height: true, credit: true, license: true, sourceUrl: true },
      })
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

  const subCategory = post.category ? { name: post.category.name, slug: post.category.slug } : null
  const sources = readSources(post.sources)

  const schemaPost = {
    id: post.id, title: post.title, slug: post.slug, excerpt: post.excerpt ?? null,
    contentJson: post.contentJson as Record<string, unknown>,
    metaTitle: post.metaTitle ?? null, metaDescription: post.metaDescription ?? null,
    publishedAt: post.publishedAt ?? null, updatedAt: post.updatedAt, createdAt: post.createdAt,
    author: post.author ? { name: post.author.name ?? null, email: post.author.email, slug: post.author.slug ?? null } : null,
    reviewedBy: post.reviewedBy ?? null,
    reviewedAt: post.reviewedAt ?? null,
    featuredImage: featuredImage
      ? {
          url: featuredImage.url,
          altText: featuredImage.altText ?? null,
          credit: featuredImage.credit,
          license: featuredImage.license,
          sourceUrl: featuredImage.sourceUrl,
        }
      : null,
    sources,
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
          sources,
          featuredImage: featuredImage
            ? {
                url: featuredImage.url,
                altText: featuredImage.altText ?? null,
                width: featuredImage.width ?? null,
                height: featuredImage.height ?? null,
                credit: featuredImage.credit ?? null,
                license: featuredImage.license ?? null,
                sourceUrl: featuredImage.sourceUrl ?? null,
              }
            : null,
          author: post.author ?? null,
          category: post.category ?? null,
        }}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
