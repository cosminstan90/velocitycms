/**
 * POST /api/publisher/receive
 * Receives content from SEO Publisher, processes it, and creates/updates a Post.
 * Protected by X-CMS-Token header (timing-safe comparison).
 */

import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { prisma } from '@/lib/prisma'
import { revalidatePosts } from '@/lib/revalidate-content'
import { processImage, saveProcessedImage, generateAltText } from '@/lib/media/image-processor'
import { siteUploadDir, sitePublicPrefix } from '@/lib/media/storage'
import { calculateGeoScore } from '@/lib/seo/geo-scorer'
import { generatePostSchema } from '@/lib/seo/schema-generator'
import { addSpeakableSchema, getFaqItemCount } from '@/lib/seo/speakable-schema'
import { serverHtmlToTiptapJson } from '@/lib/tiptap/server-html-parser'
import { getSmartScheduledAt } from '@/lib/publisher/scheduler'
import { buildPublicPath, humanizeSlug } from '@/lib/publisher-paths'
import { buildPreviewPath } from '@/lib/preview-token'
import { normalizeSources } from '@/lib/publisher/sources'
import fs from 'fs/promises'
import { Prisma } from '@prisma/client'

// Prisma v7 Json field helper — casts any value for use in Json columns
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asJson = (v: unknown): any => v

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']
const MAX_IMAGE_BYTES = 20 * 1024 * 1024

// ── Timing-safe token comparison ────────────────────────────────────────────
function tokenMatches(received: string, expected: string): boolean {
  try {
    const a = Buffer.from(received, 'utf8')
    const b = Buffer.from(expected, 'utf8')
    if (a.length !== b.length) {
      // Still run a comparison to avoid timing oracle on length mismatch
      timingSafeEqual(a, Buffer.alloc(a.length))
      return false
    }
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export interface PublisherPayload {
  title: string
  slug: string
  /** Titlul din <title>, fara sufixul de site; implicit se foloseste titlul articolului. */
  metaTitle?: string | null
  metaDescription?: string | null
  contentHtml: string
  schemaMarkup?: Record<string, unknown> | null
  faqItems?: Array<{ question: string; answer: string }>
  focusKeyword?: string | null
  categorySlug?: string | null
  subCategorySlug?: string | null
  status?: 'draft' | 'published'
  publisherPageId?: string | null
  publisherCampaign?: string | null
  featuredImageUrl?: string | null
  /** Autorul / furnizorul imaginii (ex. "Foto: Ion Popescu / Unsplash"). Obligatoriu cu tokenul draft-only. */
  featuredImageCredit?: string | null
  /** Licenta imaginii (ex. "CC BY-SA 4.0", "Unsplash License"). Obligatoriu cu tokenul draft-only. */
  featuredImageLicense?: string | null
  /** Pagina sursa a imaginii (Unsplash / Wikimedia Commons). Obligatoriu cu tokenul draft-only. */
  featuredImageSourceUrl?: string | null
  /** Surse citate: [{ title, url, publisher? }], maxim 20. Lipsa campului lasa sursele existente neschimbate. */
  sources?: Array<{ title: string; url: string; publisher?: string }>
  siteId: string
  model?: string | null
  geoScore?: number | null
  geoBreakdown?: Record<string, unknown> | null
  directAnswer?: string | null
  speakableSections?: string[] | null
  /** Custom field values — cheia trebuie să corespundă unui FieldDefinition.fieldKey existent pe site */
  fieldValues?: Array<{ fieldKey: string; value: string }>
  /** Tag slugs — create if missing, then attach to post */
  tags?: string[]
  /** ISO 8601 date. With status 'published' and a future date, the post is stored as DRAFT and published at that time. */
  scheduledAt?: string | null
  /**
   * Recenzie medicala reala: slug-ul unui utilizator existent (cu pagina /autor/<slug>) si data revizuirii (ISO 8601).
   * Se trimit IMPREUNA; ambele null sterg recenzia. Fara ele, recenzia existenta ramane neschimbata.
   */
  reviewerSlug?: string | null
  reviewedAt?: string | null
}

export async function POST(req: NextRequest) {
  // ── Parse body first to get siteId for per-site token lookup ────────────
  let body: PublisherPayload
  try {
    body = (await req.json()) as PublisherPayload
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { siteId } = body
  if (!siteId) return NextResponse.json({ error: 'siteId required' }, { status: 400 })

  // ── Auth: per-site token → env fallback ─────────────────────────────────
  const receivedToken = req.headers.get('x-cms-token') ?? ''
  let expectedToken = process.env.CMS_PUBLISHER_TOKEN ?? ''

  const seoSettings = await prisma.seoSettings
    .findUnique({ where: { siteId }, select: { publisherToken: true, publisherDraftToken: true, siteName: true, siteUrl: true, defaultOgImage: true } })
    .catch(() => null)

  if (seoSettings?.publisherToken) expectedToken = seoSettings.publisherToken

  // Doua tokenuri: cel complet (publica, programeaza, actualizeaza) si cel draft-only al sistemului editorial.
  const fullAccess = !!expectedToken && tokenMatches(receivedToken, expectedToken)
  const draftOnly =
    !fullAccess && !!seoSettings?.publisherDraftToken && tokenMatches(receivedToken, seoSettings.publisherDraftToken)
  if (!fullAccess && !draftOnly) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // ── Validate required fields ─────────────────────────────────────────────
  const {
    title,
    slug,
    metaTitle,
    metaDescription,
    contentHtml,
    faqItems = [],
    focusKeyword,
    categorySlug,
    subCategorySlug,
    status: rawStatus = 'draft',
    publisherPageId,
    publisherCampaign,
    featuredImageUrl,
    featuredImageCredit,
    featuredImageLicense,
    featuredImageSourceUrl,
    geoScore: providedGeoScore = null,
    geoBreakdown: providedGeoBreakdown = null,
    directAnswer: providedDirectAnswer = null,
    speakableSections: providedSpeakable = null,
    fieldValues: rawFieldValues = [],
    tags: rawTags = [],
    scheduledAt: rawScheduledAt = null,
    reviewerSlug,
    reviewedAt: rawReviewedAt,
  } = body

  if (!title || !slug || !contentHtml) {
    return NextResponse.json({ error: 'title, slug, contentHtml required' }, { status: 400 })
  }
  if (subCategorySlug && !categorySlug) {
    return NextResponse.json({ error: 'subCategorySlug requires categorySlug' }, { status: 400 })
  }

  // ── Surse (optional) ──────────────────────────────────────────────────────
  const sourcesParsed = normalizeSources(body.sources)
  if (!sourcesParsed.ok) return NextResponse.json({ error: sourcesParsed.error }, { status: 400 })
  const sourcesUpdate =
    body.sources === undefined
      ? {}
      : { sources: sourcesParsed.sources.length ? asJson(sourcesParsed.sources) : Prisma.JsonNull }

  // ── Tokenul draft-only: doar creeaza drafturi noi, fara efecte laterale ──────
  // Orice incalcare se respinge INAINTE de a crea categorii, a descarca imagini sau a scrie articolul.
  if (draftOnly) {
    if (rawStatus !== 'draft') {
      return NextResponse.json({ error: 'this token can only create drafts (status must be "draft")' }, { status: 403 })
    }
    if (rawScheduledAt !== null && rawScheduledAt !== undefined && rawScheduledAt !== '') {
      return NextResponse.json({ error: 'this token cannot schedule posts (scheduledAt not allowed)' }, { status: 403 })
    }
    if (reviewerSlug !== undefined || rawReviewedAt !== undefined) {
      return NextResponse.json(
        { error: 'this token cannot set the medical review (reviewerSlug/reviewedAt); it is set by a human in the admin' },
        { status: 403 }
      )
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return NextResponse.json({ error: 'slug must be lowercase ASCII letters, digits and hyphens' }, { status: 400 })
    }
    if (!categorySlug || !subCategorySlug) {
      return NextResponse.json({ error: 'categorySlug and subCategorySlug are required' }, { status: 400 })
    }
    if (featuredImageUrl && (!featuredImageCredit?.trim() || !featuredImageLicense?.trim() || !featuredImageSourceUrl?.trim())) {
      return NextResponse.json(
        { error: 'featuredImageUrl requires featuredImageCredit, featuredImageLicense and featuredImageSourceUrl' },
        { status: 400 }
      )
    }

    const clash = await prisma.post.findFirst({
      where: { siteId, OR: [{ slug }, ...(publisherPageId ? [{ publisherPageId }] : [])] },
      select: { id: true, slug: true, status: true },
    })
    if (clash) {
      return NextResponse.json(
        { error: 'slug already exists (or publisherPageId already used); this token cannot overwrite posts', postId: clash.id, slug: clash.slug, status: clash.status },
        { status: 409 }
      )
    }

    const root = await prisma.category.findFirst({ where: { siteId, slug: categorySlug, parentId: null }, select: { id: true } })
    const child = root
      ? await prisma.category.findFirst({ where: { siteId, slug: subCategorySlug, parentId: root.id }, select: { id: true } })
      : null
    if (!root || !child) {
      return NextResponse.json(
        { error: `unknown category "${categorySlug}/${subCategorySlug}"; this token cannot create categories` },
        { status: 422 }
      )
    }
  }

  // ── Recenzie medicala (optionala) ─────────────────────────────────────────
  // undefined = nu se atinge; ambele null = se sterge; ambele setate = se salveaza.
  let reviewUpdate: { reviewedById: string | null; reviewedAt: Date | null } | null = null
  if (reviewerSlug !== undefined || rawReviewedAt !== undefined) {
    if (reviewerSlug === null && rawReviewedAt === null) {
      reviewUpdate = { reviewedById: null, reviewedAt: null }
    } else {
      const reviewedAt = rawReviewedAt ? new Date(rawReviewedAt) : null
      if (!reviewerSlug || !reviewedAt || Number.isNaN(reviewedAt.getTime()) || reviewedAt.getTime() > Date.now() + 60_000) {
        return NextResponse.json(
          { error: 'reviewerSlug and reviewedAt (valid ISO 8601 date, not in the future) must be provided together' },
          { status: 400 }
        )
      }
      const reviewer = await prisma.user.findUnique({ where: { slug: reviewerSlug }, select: { id: true } })
      if (!reviewer) {
        return NextResponse.json({ error: `reviewer "${reviewerSlug}" not found` }, { status: 422 })
      }
      reviewUpdate = { reviewedById: reviewer.id, reviewedAt }
    }
  }

  // ── Validate explicit scheduledAt (before any side effect) ───────────────
  let explicitSchedule: Date | null = null
  if (rawScheduledAt !== null && rawScheduledAt !== undefined && rawScheduledAt !== '') {
    const parsed = typeof rawScheduledAt === 'string' ? new Date(rawScheduledAt) : new Date(NaN)
    if (Number.isNaN(parsed.getTime())) {
      return NextResponse.json(
        { error: 'scheduledAt must be a valid ISO 8601 date (e.g. 2026-10-23T05:00:00.000Z)' },
        { status: 400 }
      )
    }
    if (rawStatus === 'published') {
      if (parsed.getTime() <= Date.now() + 60_000) {
        return NextResponse.json(
          { error: 'scheduledAt must be more than 1 minute in the future' },
          { status: 400 }
        )
      }
      explicitSchedule = parsed
    }
  }

  // ── Find or create category (rădăcină + subcategorie opțională) ──────────
  // Categoriile create automat primesc showInNav: false — altfel o greșeală de
  // tastare în payload ar apărea în bara de navigație. Se publică în meniu din admin.
  let categoryId: string | null = null
  let leafCategory: { name: string; slug: string } | null = null
  if (categorySlug) {
    let root = await prisma.category.findFirst({
      where: { siteId, slug: categorySlug, parentId: null },
    })
    if (!root) {
      root = await prisma.category.create({
        data: { siteId, slug: categorySlug, name: humanizeSlug(categorySlug), showInNav: false },
      })
    }
    let leaf = root
    if (subCategorySlug) {
      let child = await prisma.category.findFirst({
        where: { siteId, slug: subCategorySlug, parentId: root.id },
      })
      if (!child) {
        child = await prisma.category.create({
          data: {
            siteId,
            slug: subCategorySlug,
            name: humanizeSlug(subCategorySlug),
            parentId: root.id,
            showInNav: false,
          },
        })
      }
      leaf = child
    }
    categoryId = leaf.id
    leafCategory = { name: leaf.name, slug: leaf.slug }
  }

  // ── Download + process featured image ───────────────────────────────────
  let featuredImageId: string | null = null
  if (featuredImageUrl) {
    try {
      const imgRes = await fetch(featuredImageUrl, {
        headers: { 'User-Agent': 'VelocityCMS/1.0 Publisher' },
        signal: AbortSignal.timeout(15_000),
      })
      if (imgRes.ok) {
        const ct = imgRes.headers.get('content-type')?.split(';')[0].trim() ?? 'image/jpeg'
        if (ALLOWED_IMAGE_TYPES.includes(ct)) {
          const buf = Buffer.from(await imgRes.arrayBuffer())
          if (buf.byteLength <= MAX_IMAGE_BYTES) {
            const uploadDir = siteUploadDir(siteId)
            const publicPrefix = sitePublicPrefix(siteId)
            await fs.mkdir(uploadDir, { recursive: true })
            const originalName =
              new URL(featuredImageUrl).pathname.split('/').pop() || 'image.jpg'
            const processed = await processImage(buf, originalName)
            const urls = await saveProcessedImage(processed, uploadDir, publicPrefix)
            const altText = await generateAltText(processed.webpBuffer)
            const media = await prisma.media.create({
              data: {
                siteId,
                filename: processed.webpFilename,
                originalName,
                credit: featuredImageCredit?.trim() || null,
                license: featuredImageLicense?.trim() || null,
                sourceUrl: featuredImageSourceUrl?.trim() || null,
                mimeType: 'image/webp',
                size: processed.size,
                width: processed.width,
                height: processed.height,
                url: urls.url,
                urlOriginal: urls.urlOriginal,
                altText,
              },
            })
            featuredImageId = media.id
          }
        }
      }
    } catch {
      // Non-fatal — post saved without featured image
    }
  }

  // Cu tokenul draft-only, o imagine care nu s-a putut descarca/procesa nu se ignora in tacere.
  if (draftOnly && featuredImageUrl && !featuredImageId) {
    return NextResponse.json(
      { error: 'featuredImageUrl could not be downloaded or processed (must be jpeg/png/gif/webp/avif, max 20 MB)' },
      { status: 422 }
    )
  }

  // ── Generate contentJson from contentHtml ───────────────────────────────
  const contentJson = serverHtmlToTiptapJson(contentHtml) as Record<string, unknown>

  // Append FAQBlock node if faqItems provided
  const validFaqItems = (faqItems ?? []).filter((f) => f.question && f.answer)
  if (validFaqItems.length > 0) {
    const doc = contentJson as { type: string; content: unknown[] }
    doc.content = [...doc.content, { type: 'faqBlock', attrs: { items: validFaqItems } }]
  }

  // ── Find default author for site (needed for GEO scoring and schema) ────
  // Preferam un autor cu pagina publica (slug), ex. "Redactia"; altfel primul utilizator al site-ului.
  const authorSelect = { userId: true, user: { select: { name: true, email: true, title: true, slug: true } } } as const
  const siteAccess =
    (await prisma.userSiteAccess.findFirst({
      where: { siteId, user: { slug: { not: null } } },
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
      select: authorSelect,
    })) ??
    (await prisma.userSiteAccess.findFirst({
      where: { siteId },
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
      select: authorSelect,
    }))
  if (!siteAccess) {
    return NextResponse.json({ error: 'No users found for site' }, { status: 422 })
  }
  const authorId = siteAccess.userId
  const authorUser = siteAccess.user

  // ── GEO scoring ─────────────────────────────────────────────────────────
  let geoScore: number | null = providedGeoScore
  let geoBreakdown: Record<string, unknown> | null = providedGeoBreakdown
  let directAnswer: string | null = providedDirectAnswer
  let speakableSections: string[] = providedSpeakable ?? []

  if (geoScore === null) {
    const geoResult = calculateGeoScore({
      contentHtml,
      contentJson,
      focusKeyword: focusKeyword ?? null,
      metaDescription: metaDescription ?? null,
      author: authorUser ? { name: authorUser.name, credentials: authorUser.title ?? null } : null,
    })
    geoScore = geoResult.score
    geoBreakdown = geoResult.breakdown as unknown as Record<string, unknown>
    directAnswer = geoResult.directAnswerText
    speakableSections = geoResult.speakableSections
  }

  // ── Generate JSON-LD schema ──────────────────────────────────────────────
  const siteData = {
    siteName: seoSettings?.siteName ?? 'Site',
    siteUrl: seoSettings?.siteUrl ?? 'http://localhost',
    defaultOgImage: seoSettings?.defaultOgImage ?? null,
  }

  const now = new Date()
  const baseSchema = generatePostSchema(
    {
      id: publisherPageId ?? slug,
      title,
      slug,
      excerpt: metaDescription ?? null,
      contentJson,
      metaTitle: null,
      metaDescription: metaDescription ?? null,
      publishedAt: rawStatus === 'published' ? now : null,
      updatedAt: now,
      createdAt: now,
      author: authorUser
        ? { name: authorUser.name, email: authorUser.email, slug: authorUser.slug }
        : null,
      featuredImage: null,
      category: leafCategory,
      noIndex: false,
      canonicalUrl: null,
    },
    siteData
  )

  const faqCount = getFaqItemCount(baseSchema as Record<string, unknown>)
  const finalSchema = addSpeakableSchema(
    baseSchema as Record<string, unknown>,
    speakableSections,
    faqCount
  )

  // ── Find existing post (needed before scheduling decisions) ─────────────
  const existingInclude = { category: { select: { slug: true, parent: { select: { slug: true } } } } } as const
  const existing = publisherPageId
    ? await prisma.post.findFirst({ where: { siteId, publisherPageId }, include: existingInclude })
    : await prisma.post.findFirst({ where: { siteId, slug }, include: existingInclude })

  // ── Smart scheduler ──────────────────────────────────────────────────────
  // The scheduler spaces NEW publications; it must never unpublish a live post.
  const keepPublished = rawStatus === 'published' && existing?.status === 'PUBLISHED'
  let scheduledAt: Date | null = null
  let finalStatus: 'DRAFT' | 'PUBLISHED' = rawStatus === 'published' ? 'PUBLISHED' : 'DRAFT'

  if (explicitSchedule && keepPublished) {
    return NextResponse.json({ error: 'post already published' }, { status: 400 })
  }

  if (explicitSchedule) {
    scheduledAt = explicitSchedule
    finalStatus = 'DRAFT' // Scheduler cron will publish at scheduledAt
  } else if (rawStatus === 'published' && !keepPublished) {
    const slot = await getSmartScheduledAt(siteId)
    if (slot) {
      scheduledAt = slot
      finalStatus = 'DRAFT' // Scheduler will publish at scheduledAt
    }
  }

  // ── Upsert post ─────────────────────────────────────────────────────────
  let post: { id: string; slug: string }

  if (existing) {
    post = await prisma.post.update({
      where: { id: existing.id },
      data: {
        title,
        contentJson: asJson(contentJson),
        contentHtml,
        metaDescription: metaDescription ?? null,
        ...(metaTitle !== undefined ? { metaTitle: metaTitle || null } : {}),
        focusKeyword: focusKeyword ?? null,
        status: finalStatus,
        scheduledAt,
        publishedAt: finalStatus === 'PUBLISHED' && !keepPublished ? now : existing.publishedAt,
        geoScore,
        geoBreakdown: geoBreakdown !== null ? asJson(geoBreakdown) : Prisma.JsonNull,
        directAnswer,
        speakableSections: asJson(speakableSections),
        schemaMarkup: asJson(finalSchema),
        ...sourcesUpdate,
        publisherCampaign: publisherCampaign ?? existing.publisherCampaign,
        featuredImageId: featuredImageId ?? existing.featuredImageId,
        categoryId: categoryId ?? existing.categoryId,
        ...(reviewUpdate ?? {}),
      },
      select: { id: true, slug: true },
    })
  } else {
    // Ensure slug uniqueness
    let finalSlug = slug
    const slugConflict = await prisma.post.findFirst({ where: { siteId, slug } })
    if (slugConflict) finalSlug = `${slug}-${Date.now()}`

    post = await prisma.post.create({
      data: {
        siteId,
        title,
        slug: finalSlug,
        contentJson: asJson(contentJson),
        contentHtml,
        metaDescription: metaDescription ?? null,
        metaTitle: metaTitle || null,
        focusKeyword: focusKeyword ?? null,
        status: finalStatus,
        scheduledAt,
        publishedAt: finalStatus === 'PUBLISHED' ? now : null,
        categoryId,
        authorId,
        geoScore,
        geoBreakdown: geoBreakdown !== null ? asJson(geoBreakdown) : Prisma.JsonNull,
        directAnswer,
        speakableSections: asJson(speakableSections),
        schemaMarkup: asJson(finalSchema),
        ...sourcesUpdate,
        publisherPageId: publisherPageId ?? null,
        publisherCampaign: publisherCampaign ?? null,
        featuredImageId,
        sourceType: 'publisher',
        ...(reviewUpdate ?? {}),
      },
      select: { id: true, slug: true },
    })
  }

  // ── Upsert custom field values ──────────────────────────────────────────
  if (rawFieldValues.length > 0) {
    // Fetch all matching FieldDefinitions for this site in one query
    const fieldKeys = rawFieldValues.map((fv) => fv.fieldKey)
    const definitions = await prisma.fieldDefinition.findMany({
      where: { siteId, fieldKey: { in: fieldKeys } },
      select: { id: true, fieldKey: true },
    })
    const defMap = new Map(definitions.map((d) => [d.fieldKey, d.id]))

    await Promise.all(
      rawFieldValues
        .filter((fv) => fv.value.trim() !== '' && defMap.has(fv.fieldKey))
        .map((fv) =>
          prisma.fieldValue.upsert({
            where: { postId_fieldDefinitionId: { postId: post.id, fieldDefinitionId: defMap.get(fv.fieldKey)! } },
            create: { postId: post.id, fieldDefinitionId: defMap.get(fv.fieldKey)!, value: fv.value },
            update: { value: fv.value },
          })
        )
    )
  }

  // ── Upsert tags and attach to post ─────────────────────────────────────
  if (rawTags.length > 0) {
    const cleanTags = rawTags.map((t) => t.trim().toLowerCase()).filter(Boolean)

    // Upsert each tag by slug (create if missing), collect IDs
    const tagRecords = await Promise.all(
      cleanTags.map((slug) => {
        const name = slug
          .split('-')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
        return prisma.tag.upsert({
          where: { siteId_slug: { siteId, slug } },
          create: { siteId, slug, name },
          update: {},
          select: { id: true },
        })
      })
    )

    // Remove existing PostTag rows for this post, then insert fresh ones
    await prisma.postTag.deleteMany({ where: { postId: post.id } })
    await prisma.postTag.createMany({
      data: tagRecords.map((t) => ({ postId: post.id, tagId: t.id })),
      skipDuplicates: true,
    })
  }

  // ── Revalidate public paths ─────────────────────────────────────────────
  const publicPath = buildPublicPath({ categorySlug, subCategorySlug, postSlug: post.slug })
  // Drumul nou + cel vechi (daca articolul era deja publicat), categoriile lor si listele site-ului.
  const newCategory = categorySlug
    ? subCategorySlug
      ? { slug: subCategorySlug, parent: { slug: categorySlug } }
      : { slug: categorySlug, parent: null }
    : null
  revalidatePosts([
    { slug: post.slug, category: newCategory },
    ...(existing?.status === 'PUBLISHED' ? [{ slug: existing.slug, category: existing.category }] : []),
  ])

  const publicUrl = `${siteData.siteUrl}${publicPath}`
  // Link de previzualizare (valabil 7 zile) doar pentru drafturi din subcategorie, singurele randate de /previzualizare.
  const previewPath = finalStatus === 'DRAFT' && categorySlug && subCategorySlug ? buildPreviewPath(post.id) : null

  return NextResponse.json(
    {
      success: true,
      postId: post.id,
      slug: post.slug,
      status: finalStatus,
      url: publicUrl,
      previewUrl: previewPath ? `${siteData.siteUrl.replace(/\/$/, '')}${previewPath}` : null,
      scheduledAt: scheduledAt?.toISOString() ?? null,
      revalidated: true,
    },
    { status: existing ? 200 : 201 }
  )
}
