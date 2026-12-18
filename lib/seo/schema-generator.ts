/**
 * JSON-LD Schema Generator for VelocityCMS
 * Generates structured data for Articles, Pages, Categories, FAQs, HowTo, Reviews.
 */

import { buildPostPath } from './canonical-builder'
import { reviewInfo, reviewerSchemaNode } from '../review'

// ─── Input types (subset of Prisma models + relations) ────────────────────────

export interface SchemaPost {
  id: string
  title: string
  slug: string
  excerpt: string | null
  contentJson: Record<string, unknown>
  metaTitle: string | null
  metaDescription: string | null
  publishedAt: Date | string | null
  updatedAt: Date | string
  createdAt: Date | string
  author: { name: string | null; email: string; slug?: string | null } | null
  /** Recenzent medical real; se emite in schema doar impreuna cu `reviewedAt`. */
  reviewedBy?: { name: string | null; slug: string | null; title: string | null; credentials: string | null } | null
  reviewedAt?: Date | string | null
  featuredImage: { url: string; altText: string | null; credit?: string | null; license?: string | null; sourceUrl?: string | null } | null
  /** Surse citate (Post.sources); se emit ca `citation`. */
  sources?: Array<{ title: string; url: string; publisher?: string }> | null
  category: { name: string; slug: string; parent?: { name: string; slug: string } | null } | null
  noIndex: boolean
  canonicalUrl: string | null
}

export interface SchemaPage {
  id: string
  title: string
  slug: string
  metaTitle: string | null
  metaDescription: string | null
  publishedAt: Date | string | null
  updatedAt: Date | string
  canonicalUrl: string | null
}

export interface SchemaCategory {
  id: string
  name: string
  slug: string
  description: string | null
  metaTitle: string | null
  metaDesc: string | null
  parent?: { name: string; slug: string } | null
}

export interface SchemaSite {
  siteName: string
  siteUrl: string
  defaultOgImage: string | null
}

export interface SchemaFieldValue {
  fieldDefinition: {
    fieldKey: string
    fieldLabel: string
    showInSchema: boolean
    schemaProperty: string | null
  }
  value: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isoDate(d: Date | string | null | undefined): string | undefined {
  if (!d) return undefined
  return new Date(d).toISOString()
}

/** Strip trailing slashes from the site URL so templates never produce `//`. */
function normalizeSite(site: SchemaSite): SchemaSite {
  return { ...site, siteUrl: site.siteUrl.replace(/\/+$/, '') }
}

function resolveUrl(site: SchemaSite, path: string): string {
  const base = site.siteUrl.replace(/\/$/, '')
  return path.startsWith('http') ? path : `${base}/${path.replace(/^\//, '')}`
}

// ─── Tiptap JSON block traversal ─────────────────────────────────────────────

interface TiptapNode {
  type?: string
  attrs?: Record<string, unknown>
  content?: TiptapNode[]
  text?: string
}

function findBlocksOfType(doc: TiptapNode, type: string): TiptapNode[] {
  const results: TiptapNode[] = []
  function walk(node: TiptapNode) {
    if (node.type === type) results.push(node)
    node.content?.forEach(walk)
  }
  walk(doc)
  return results
}

function extractFirstParagraphText(doc: TiptapNode): string {
  let text = ''
  function walk(node: TiptapNode) {
    if (text) return
    if (node.type === 'paragraph' && node.content) {
      text = node.content.map((n) => n.text ?? '').join('')
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return text
}

// ─── Individual schema builders ───────────────────────────────────────────────

function buildWebSiteSchema(site: SchemaSite) {
  return {
    '@type': 'WebSite',
    '@id': `${site.siteUrl}/#website`,
    url: site.siteUrl,
    name: site.siteName,
    inLanguage: 'ro-RO',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${site.siteUrl}/cautare?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  }
}

function buildBreadcrumbSchema(
  site: SchemaSite,
  crumbs: Array<{ name: string; url: string }>
) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: site.siteName, item: site.siteUrl },
      ...crumbs.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 2,
        name: c.name,
        item: c.url,
      })),
    ],
  }
}

function resolvePostUrl(post: SchemaPost, site: SchemaSite): string {
  return post.canonicalUrl ?? resolveUrl(site, buildPostPath({ slug: post.slug }, post.category))
}

function buildArticleSchema(
  post: SchemaPost,
  site: SchemaSite,
  url: string,
  fieldValues?: SchemaFieldValue[]
) {
  const rawImage = post.featuredImage?.url ?? site.defaultOgImage
  const imageUrl = rawImage ? resolveUrl(site, rawImage) : null
  const authorUrl = post.author?.slug ? resolveUrl(site, `/autor/${post.author.slug}`) : null

  const isAnimalPost = fieldValues?.some(
    (fv) => ['breed', 'species'].includes(fv.fieldDefinition.fieldKey)
  )

  const article: Record<string, unknown> = {
    '@type': isAnimalPost ? 'Pet' : 'Article',
    '@id': `${url}/#article`,
    ...(isAnimalPost && { additionalType: 'https://schema.org/Pet' }),
    headline: post.metaTitle ?? post.title,
    description: post.metaDescription ?? post.excerpt ?? undefined,
    url,
    inLanguage: 'ro-RO',
    isPartOf: { '@id': `${site.siteUrl}/#website` },
    ...(imageUrl && {
      image: {
        '@type': 'ImageObject',
        url: imageUrl,
        ...(post.featuredImage?.altText && { caption: post.featuredImage.altText }),
        ...(post.featuredImage?.credit && { creditText: post.featuredImage.credit }),
        ...(post.featuredImage?.license && /^https?:\/\//.test(post.featuredImage.license) && { license: post.featuredImage.license }),
        ...(post.featuredImage?.sourceUrl && { acquireLicensePage: post.featuredImage.sourceUrl }),
      },
    }),
    ...(post.sources?.length && {
      citation: post.sources.map((src) => ({
        '@type': 'CreativeWork',
        name: src.title,
        url: src.url,
        ...(src.publisher && { publisher: { '@type': 'Organization', name: src.publisher } }),
      })),
    }),
    ...(post.author && {
      author: {
        '@type': 'Person',
        name: post.author.name ?? post.author.email,
        ...(authorUrl && { '@id': `${authorUrl}/#person`, url: authorUrl }),
      },
    }),
    publisher: {
      '@type': 'Organization',
      '@id': `${site.siteUrl}/#organization`,
      name: site.siteName,
      url: site.siteUrl,
      logo: { '@type': 'ImageObject', url: resolveUrl(site, site.defaultOgImage ?? '/opengraph-image') },
    },
    ...(post.publishedAt && { datePublished: isoDate(post.publishedAt) }),
    dateModified: isoDate(post.updatedAt),
    ...(!isAnimalPost && {
      // Titlul si blocul „Pe scurt" (TldrCard) sunt pasajele potrivite pentru citire vocala / citare de catre AI.
      speakable: { '@type': 'SpeakableSpecification', cssSelector: ['article h1', '[data-speakable="tldr"]'] },
    }),
    ...(post.category && {
      articleSection: post.category.name,
    }),
  }

  // Articolele din grupul `sanatate` sunt si MedicalWebPage. Fara recenzent real nu pretindem `reviewedBy`.
  if (post.category?.parent?.slug === 'sanatate') {
    article['@type'] = ['Article', 'MedicalWebPage']
    article.audience = { '@type': 'Audience', audienceType: 'Proprietari de animale de companie' }
    const subject = (post.title.split(/:\s|\s[-–—]\s/)[0] ?? post.title).trim()
    // Recenzentul si data revizuirii vin impreuna (lib/review.ts); altfel nicio cheie reviewedBy/lastReviewed.
    const review = reviewInfo(post.reviewedBy, post.reviewedAt)
    const reviewer = reviewerSchemaNode(review, (path) => resolveUrl(site, path))
    if (review && reviewer) {
      article.reviewedBy = reviewer
      article.lastReviewed = isoDate(review.reviewedAt)
    }
    if (post.category.slug === 'boli') article.about = { '@type': 'MedicalCondition', name: subject }
    else if (post.category.slug === 'simptome') article.about = { '@type': 'MedicalSignOrSymptom', name: subject }
  }

  // Additional properties from custom fields
  const schemaFields = fieldValues?.filter(
    (fv) => fv.fieldDefinition.showInSchema && fv.fieldDefinition.schemaProperty
  )
  if (schemaFields?.length) {
    article.additionalProperty = schemaFields.map((fv) => ({
      '@type': 'PropertyValue',
      name: fv.fieldDefinition.schemaProperty,
      value: fv.value,
    }))
  }

  return article
}

function buildFAQSchema(faqBlocks: TiptapNode[]) {
  interface FAQItem { question: string; answer: string }
  const items: FAQItem[] = faqBlocks.flatMap((block) => {
    const raw = block.attrs?.['items']
    if (!raw) return []
    try {
      const parsed: FAQItem[] = typeof raw === 'string' ? JSON.parse(raw) : (raw as FAQItem[])
      return parsed.filter((i) => i.question && i.answer)
    } catch { return [] }
  })

  if (!items.length) return null

  return {
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  }
}

function buildHowToSchema(howToBlocks: TiptapNode[]) {
  if (!howToBlocks.length) return null
  const block = howToBlocks[0]
  const steps: Array<{ name: string; text: string; image?: string }> = (() => {
    try {
      const raw = block.attrs?.['steps']
      return typeof raw === 'string' ? JSON.parse(raw) : (raw as typeof steps) ?? []
    } catch { return [] }
  })()

  const toolsValue = block.attrs?.['tools']
  const toolsArray = toolsValue
    ? String(toolsValue).split(',').map((t) => ({ '@type': 'HowToTool', name: t.trim() }))
    : undefined

  return {
    '@type': 'HowTo',
    name: block.attrs?.['title'] ?? '',
    description: block.attrs?.['description'] ?? undefined,
    ...(toolsArray && { tool: toolsArray }),
    step: steps.map((s, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name: s.name,
      text: s.text,
      ...(s.image && { image: s.image }),
    })),
  }
}

function buildReviewSchema(reviewBlocks: TiptapNode[]) {
  if (!reviewBlocks.length) return null
  const block = reviewBlocks[0]
  const attrs = block.attrs ?? {}
  const pros: string[] = (() => { try { const r = attrs['pros']; return typeof r === 'string' ? JSON.parse(r) : (r as string[]) ?? [] } catch { return [] } })()
  const cons: string[] = (() => { try { const r = attrs['cons']; return typeof r === 'string' ? JSON.parse(r) : (r as string[]) ?? [] } catch { return [] } })()

  return {
    '@type': 'Review',
    itemReviewed: {
      '@type': 'Thing',
      name: attrs['itemName'] ?? '',
    },
    reviewRating: {
      '@type': 'Rating',
      ratingValue: attrs['rating'] ?? 5,
      bestRating: 5,
      worstRating: 1,
    },
    author: {
      '@type': 'Person',
      name: attrs['reviewerName'] ?? '',
    },
    reviewBody: attrs['reviewText'] ?? '',
    ...(pros.length && { positiveNotes: { '@type': 'ItemList', itemListElement: pros.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p })) } }),
    ...(cons.length && { negativeNotes: { '@type': 'ItemList', itemListElement: cons.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c })) } }),
  }
}

// ─── Main exports ─────────────────────────────────────────────────────────────

export function generatePostSchema(
  post: SchemaPost,
  rawSite: SchemaSite,
  fieldValues?: SchemaFieldValue[]
): Record<string, unknown> {
  const site = normalizeSite(rawSite)
  const doc = post.contentJson as TiptapNode

  const faqBlocks = findBlocksOfType(doc, 'faqBlock')
  const howToBlocks = findBlocksOfType(doc, 'howToBlock')
  const reviewBlocks = findBlocksOfType(doc, 'reviewBlock')

  const crumbs: Array<{ name: string; url: string }> = []
  const { category } = post
  if (category) {
    if (category.parent) {
      crumbs.push({ name: category.parent.name, url: resolveUrl(site, `/${category.parent.slug}`) })
      crumbs.push({
        name: category.name,
        url: resolveUrl(site, `/${category.parent.slug}/${category.slug}`),
      })
    } else {
      crumbs.push({ name: category.name, url: resolveUrl(site, `/${category.slug}`) })
    }
  }
  const articleUrl = resolvePostUrl(post, site)
  crumbs.push({ name: post.title, url: articleUrl })

  const graph: unknown[] = [
    buildWebSiteSchema(site),
    buildBreadcrumbSchema(site, crumbs),
    buildArticleSchema(post, site, articleUrl, fieldValues),
  ]

  const faq = buildFAQSchema(faqBlocks)
  if (faq) graph.push(faq)

  const howTo = buildHowToSchema(howToBlocks)
  if (howTo) graph.push(howTo)

  const review = buildReviewSchema(reviewBlocks)
  if (review) graph.push(review)

  return { '@context': 'https://schema.org', '@graph': graph }
}

export function generatePageSchema(page: SchemaPage, rawSite: SchemaSite): Record<string, unknown> {
  const site = normalizeSite(rawSite)
  const url = page.canonicalUrl ?? resolveUrl(site, `/${page.slug}`)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      buildWebSiteSchema(site),
      buildBreadcrumbSchema(site, [{ name: page.title, url }]),
      {
        '@type': 'WebPage',
        '@id': `${url}/#webpage`,
        url,
        name: page.metaTitle ?? page.title,
        description: page.metaDescription ?? undefined,
        isPartOf: { '@id': `${site.siteUrl}/#website` },
        inLanguage: 'ro-RO',
        ...(page.publishedAt && { datePublished: isoDate(page.publishedAt) }),
        dateModified: isoDate(page.updatedAt),
      },
    ],
  }
}

export function generateCategorySchema(
  category: SchemaCategory,
  rawSite: SchemaSite
): Record<string, unknown> {
  const site = normalizeSite(rawSite)
  const { parent } = category
  const url = resolveUrl(site, parent ? `/${parent.slug}/${category.slug}` : `/${category.slug}`)
  const crumbs = [
    ...(parent ? [{ name: parent.name, url: resolveUrl(site, `/${parent.slug}`) }] : []),
    { name: category.name, url },
  ]
  return {
    '@context': 'https://schema.org',
    '@graph': [
      buildWebSiteSchema(site),
      buildBreadcrumbSchema(site, crumbs),
      {
        '@type': 'CollectionPage',
        '@id': `${url}/#collectionpage`,
        url,
        name: category.metaTitle ?? category.name,
        description: category.metaDesc ?? category.description ?? undefined,
        isPartOf: { '@id': `${site.siteUrl}/#website` },
        inLanguage: 'ro-RO',
      },
    ],
  }
}

/** Serialize schema to an inline <script type="application/ld+json"> string */
export function schemaToScriptTag(schema: Record<string, unknown>): string {
  return `<script type="application/ld+json">${JSON.stringify(schema, null, 2)}</script>`
}

/** Detect which schema blocks are present in contentJson */
export function detectContentBlocks(contentJson: Record<string, unknown>) {
  const doc = contentJson as TiptapNode
  return {
    hasFAQ: findBlocksOfType(doc, 'faqBlock').length > 0,
    hasHowTo: findBlocksOfType(doc, 'howToBlock').length > 0,
    hasReview: findBlocksOfType(doc, 'reviewBlock').length > 0,
    hasComparison: findBlocksOfType(doc, 'comparisonBlock').length > 0,
    hasCallout: findBlocksOfType(doc, 'calloutBlock').length > 0,
    firstParagraph: extractFirstParagraphText(doc),
  }
}
