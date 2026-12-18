import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const { prisma, getSmartScheduledAt } = vi.hoisted(() => ({
  prisma: {
    seoSettings: { findUnique: vi.fn() },
    userSiteAccess: { findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
    post: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    category: { findFirst: vi.fn(), create: vi.fn() },
    media: { create: vi.fn() },
  },
  getSmartScheduledAt: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({ prisma }))
vi.mock('@/lib/publisher/scheduler', () => ({ getSmartScheduledAt }))
vi.mock('@/lib/navigation', () => ({ revalidateNavigation: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('fs/promises', () => ({ default: { mkdir: vi.fn() } }))
vi.mock('@prisma/client', () => ({ Prisma: { JsonNull: 'JsonNull' } }))
vi.mock('@/lib/media/image-processor', () => ({
  processImage: vi.fn(),
  saveProcessedImage: vi.fn(),
  generateAltText: vi.fn(),
}))
vi.mock('@/lib/media/storage', () => ({ siteUploadDir: vi.fn(), sitePublicPrefix: vi.fn() }))
vi.mock('@/lib/seo/geo-scorer', () => ({
  calculateGeoScore: vi.fn(() => ({
    score: 50,
    breakdown: {},
    directAnswerText: null,
    speakableSections: [],
  })),
}))
vi.mock('@/lib/seo/schema-generator', () => ({ generatePostSchema: vi.fn(() => ({})) }))
vi.mock('@/lib/seo/speakable-schema', () => ({
  addSpeakableSchema: vi.fn((s: unknown) => s),
  getFaqItemCount: vi.fn(() => 0),
}))
vi.mock('@/lib/tiptap/server-html-parser', () => ({
  serverHtmlToTiptapJson: vi.fn(() => ({ type: 'doc', content: [] })),
}))

import { POST } from './route'

const TOKEN = 'secret-token'
const SLOT = new Date('2030-01-01T10:00:00.000Z')
const ORIGINAL_PUBLISHED_AT = new Date('2024-05-05T08:00:00.000Z')

const send = (overrides: Record<string, unknown> = {}, token: string = TOKEN) =>
  POST(
    new NextRequest('http://localhost/api/publisher/receive', {
      method: 'POST',
      headers: { 'x-cms-token': token },
      body: JSON.stringify({
        siteId: 's1',
        title: 'Titlu',
        slug: 'titlu',
        contentHtml: '<p>Salut</p>',
        status: 'published',
        publisherPageId: 'pp1',
        ...overrides,
      }),
    })
  )

const existingPost = (status: 'DRAFT' | 'PUBLISHED') => ({
  id: 'p1',
  status,
  publishedAt: status === 'PUBLISHED' ? ORIGINAL_PUBLISHED_AT : null,
  publisherCampaign: null,
  featuredImageId: null,
  categoryId: null,
})

beforeEach(() => {
  vi.clearAllMocks()
  prisma.seoSettings.findUnique.mockResolvedValue({
    publisherToken: TOKEN,
    siteName: 'S',
    siteUrl: 'http://x.test',
    defaultOgImage: null,
  })
  prisma.userSiteAccess.findFirst.mockResolvedValue({ userId: 'u1' })
  prisma.post.findFirst.mockResolvedValue(null)
  prisma.post.update.mockResolvedValue({ id: 'p1', slug: 'titlu' })
  prisma.post.create.mockResolvedValue({ id: 'p2', slug: 'titlu' })
  getSmartScheduledAt.mockResolvedValue(SLOT)
})

describe('POST /api/publisher/receive', () => {
  it('401 without the right token', async () => {
    const res = await send({}, 'wrong')
    expect(res.status).toBe(401)
    expect(prisma.post.update).not.toHaveBeenCalled()
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('keeps an already PUBLISHED post published and skips the scheduler', async () => {
    prisma.post.findFirst.mockResolvedValue(existingPost('PUBLISHED'))
    const res = await send()
    expect(res.status).toBe(200)
    expect(getSmartScheduledAt).not.toHaveBeenCalled()
    const data = prisma.post.update.mock.calls[0][0].data
    expect(data.status).toBe('PUBLISHED')
    expect(data.scheduledAt).toBeNull()
    expect(data.publishedAt).toBe(ORIGINAL_PUBLISHED_AT)
    expect((await res.json()).scheduledAt).toBeNull()
  })

  it('still schedules a NEW post as DRAFT', async () => {
    const res = await send()
    expect(res.status).toBe(201)
    expect(getSmartScheduledAt).toHaveBeenCalledWith('s1')
    const data = prisma.post.create.mock.calls[0][0].data
    expect(data.status).toBe('DRAFT')
    expect(data.scheduledAt).toBe(SLOT)
    expect(data.publishedAt).toBeNull()
  })

  it('still schedules an existing DRAFT post', async () => {
    prisma.post.findFirst.mockResolvedValue(existingPost('DRAFT'))
    const res = await send()
    expect(res.status).toBe(200)
    expect(getSmartScheduledAt).toHaveBeenCalledWith('s1')
    const data = prisma.post.update.mock.calls[0][0].data
    expect(data.status).toBe('DRAFT')
    expect(data.scheduledAt).toBe(SLOT)
    expect(data.publishedAt).toBeNull()
  })

  describe('explicit scheduledAt', () => {
    const future = () => new Date(Date.now() + 3 * 86_400_000).toISOString()

    it('stores a NEW post as DRAFT with that scheduledAt and skips the scheduler', async () => {
      const at = future()
      const res = await send({ scheduledAt: at })
      expect(res.status).toBe(201)
      expect(getSmartScheduledAt).not.toHaveBeenCalled()
      const data = prisma.post.create.mock.calls[0][0].data
      expect(data.status).toBe('DRAFT')
      expect(data.scheduledAt).toEqual(new Date(at))
      expect(data.publishedAt).toBeNull()
      expect((await res.json()).scheduledAt).toBe(at)
    })

    it('schedules an existing DRAFT post explicitly', async () => {
      prisma.post.findFirst.mockResolvedValue(existingPost('DRAFT'))
      const at = future()
      const res = await send({ scheduledAt: at })
      expect(res.status).toBe(200)
      expect(getSmartScheduledAt).not.toHaveBeenCalled()
      expect(prisma.post.update.mock.calls[0][0].data.scheduledAt).toEqual(new Date(at))
    })

    it('400 on an invalid date', async () => {
      const res = await send({ scheduledAt: 'not-a-date' })
      expect(res.status).toBe(400)
      expect(prisma.post.create).not.toHaveBeenCalled()
    })

    it('400 on a past date or one less than a minute ahead', async () => {
      expect((await send({ scheduledAt: '2020-01-01T00:00:00.000Z' })).status).toBe(400)
      const soon = new Date(Date.now() + 30_000).toISOString()
      expect((await send({ scheduledAt: soon })).status).toBe(400)
      expect(prisma.post.create).not.toHaveBeenCalled()
    })

    it('400 when the post is already PUBLISHED', async () => {
      prisma.post.findFirst.mockResolvedValue(existingPost('PUBLISHED'))
      const res = await send({ scheduledAt: future() })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('post already published')
      expect(prisma.post.update).not.toHaveBeenCalled()
    })
  })
})

describe('medical review (reviewerSlug + reviewedAt)', () => {
  const past = '2026-11-01T10:00:00.000Z'

  it('does not touch the review when neither field is sent', async () => {
    await send()
    const data = prisma.post.create.mock.calls[0][0].data
    expect(data).not.toHaveProperty('reviewedById')
    expect(data).not.toHaveProperty('reviewedAt')
  })

  it('stores the reviewer and date on create', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'vet1' })
    const res = await send({ reviewerSlug: 'radu', reviewedAt: past })
    expect(res.status).toBe(201)
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { slug: 'radu' }, select: { id: true } })
    const data = prisma.post.create.mock.calls[0][0].data
    expect(data.reviewedById).toBe('vet1')
    expect(data.reviewedAt).toEqual(new Date(past))
  })

  it('keeps a stored review when an existing post is re-sent without the fields', async () => {
    prisma.post.findFirst.mockResolvedValue(existingPost('PUBLISHED'))
    await send()
    const data = prisma.post.update.mock.calls[0][0].data
    expect(data).not.toHaveProperty('reviewedById')
  })

  it('clears the review only when both are explicitly null', async () => {
    prisma.post.findFirst.mockResolvedValue(existingPost('PUBLISHED'))
    await send({ reviewerSlug: null, reviewedAt: null })
    const data = prisma.post.update.mock.calls[0][0].data
    expect(data.reviewedById).toBeNull()
    expect(data.reviewedAt).toBeNull()
  })

  it('400 when only one of the two is sent, or the date is invalid or in the future', async () => {
    for (const extra of [
      { reviewerSlug: 'radu' },
      { reviewedAt: past },
      { reviewerSlug: 'radu', reviewedAt: 'nu-e-data' },
      { reviewerSlug: 'radu', reviewedAt: new Date(Date.now() + 86_400_000).toISOString() },
    ]) {
      expect((await send(extra)).status).toBe(400)
    }
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('422 when the reviewer does not exist', async () => {
    prisma.user.findUnique.mockResolvedValue(null)
    expect((await send({ reviewerSlug: 'nu-exista', reviewedAt: past })).status).toBe(422)
    expect(prisma.post.create).not.toHaveBeenCalled()
  })
})

describe('draft-only token', () => {
  const DRAFT = 'draft-only-token'
  const sendDraft = (overrides: Record<string, unknown> = {}, token: string = DRAFT) =>
    POST(
      new NextRequest('http://localhost/api/publisher/receive', {
        method: 'POST',
        headers: { 'x-cms-token': token },
        body: JSON.stringify({
          siteId: 's1',
          title: 'Basenji',
          slug: 'basenji',
          contentHtml: '<p>Salut</p>',
          categorySlug: 'caini',
          subCategorySlug: 'rase',
          ...overrides,
        }),
      })
    )

  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', 'test-secret')
    prisma.seoSettings.findUnique.mockResolvedValue({
      publisherToken: TOKEN,
      publisherDraftToken: DRAFT,
      siteName: 'S',
      siteUrl: 'http://x.test',
      defaultOgImage: null,
    })
    prisma.category.findFirst.mockImplementation(async ({ where }: { where: { slug: string } }) => ({ id: `c-${where.slug}`, name: where.slug, slug: where.slug }))
    prisma.post.create.mockResolvedValue({ id: 'p9', slug: 'basenji' })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('creates a DRAFT, never schedules, and returns slug, status and a signed previewUrl', async () => {
    const res = await sendDraft({ sources: [{ title: 'Merck', url: 'https://www.merckvetmanual.com/a' }] })
    expect(res.status).toBe(201)
    expect(getSmartScheduledAt).not.toHaveBeenCalled()
    const data = prisma.post.create.mock.calls[0][0].data
    expect(data.status).toBe('DRAFT')
    expect(data.scheduledAt).toBeNull()
    expect(data.sources).toEqual([{ title: 'Merck', url: 'https://www.merckvetmanual.com/a' }])
    const body = await res.json()
    expect(body).toMatchObject({ success: true, postId: 'p9', slug: 'basenji', status: 'DRAFT' })
    expect(body.previewUrl).toMatch(/^http:\/\/x\.test\/previzualizare\/p9\?exp=\d+&sig=[0-9a-f]{64}$/)
    expect(prisma.category.create).not.toHaveBeenCalled()
  })

  it('still rejects an unknown token', async () => {
    expect((await sendDraft({}, 'nope')).status).toBe(401)
  })

  it('403 when asked to publish, schedule or set the medical review', async () => {
    for (const extra of [
      { status: 'published' },
      { scheduledAt: new Date(Date.now() + 86_400_000).toISOString() },
      { reviewerSlug: 'radu', reviewedAt: '2026-01-01T00:00:00.000Z' },
      { reviewerSlug: null, reviewedAt: null },
    ]) {
      expect((await sendDraft(extra)).status).toBe(403)
    }
    expect(prisma.post.create).not.toHaveBeenCalled()
    expect(prisma.post.update).not.toHaveBeenCalled()
  })

  it('400 for an invalid slug or a missing category/subcategory', async () => {
    expect((await sendDraft({ slug: 'Bașenji' })).status).toBe(400)
    expect((await sendDraft({ slug: 'a_b' })).status).toBe(400)
    expect((await sendDraft({ subCategorySlug: undefined })).status).toBe(400)
    expect((await sendDraft({ categorySlug: undefined, subCategorySlug: undefined })).status).toBe(400)
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('409 when the slug exists (even a published post) and never overwrites', async () => {
    prisma.post.findFirst.mockResolvedValue({ id: 'p1', slug: 'basenji', status: 'PUBLISHED' })
    const res = await sendDraft()
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ postId: 'p1', slug: 'basenji', status: 'PUBLISHED' })
    expect(prisma.post.update).not.toHaveBeenCalled()
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('422 for a category that does not exist, without creating it', async () => {
    prisma.category.findFirst.mockResolvedValue(null)
    expect((await sendDraft({ categorySlug: 'caniini' })).status).toBe(422)
    expect(prisma.category.create).not.toHaveBeenCalled()
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('400 when a featured image has no credit, license and source page', async () => {
    const base = { featuredImageUrl: 'https://upload.wikimedia.org/x.jpg' }
    expect((await sendDraft(base)).status).toBe(400)
    expect((await sendDraft({ ...base, featuredImageCredit: 'Ion', featuredImageLicense: 'CC BY-SA 4.0' })).status).toBe(400)
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('422 when the image cannot be downloaded (no silent post without image)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })))
    const res = await sendDraft({
      featuredImageUrl: 'https://upload.wikimedia.org/x.jpg',
      featuredImageCredit: 'Ion',
      featuredImageLicense: 'CC BY-SA 4.0',
      featuredImageSourceUrl: 'https://commons.wikimedia.org/wiki/File:x.jpg',
    })
    vi.unstubAllGlobals()
    expect(res.status).toBe(422)
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('stores credit, license and source page on the image', async () => {
    const { processImage, saveProcessedImage, generateAltText } = await import('@/lib/media/image-processor')
    vi.mocked(processImage).mockResolvedValue({ webpFilename: 'x.webp', webpBuffer: Buffer.from('w'), size: 10, width: 1200, height: 630 } as never)
    vi.mocked(saveProcessedImage).mockResolvedValue({ url: '/uploads/x.webp', urlOriginal: '/uploads/x.jpg' } as never)
    vi.mocked(generateAltText).mockResolvedValue('Un basenji' as never)
    prisma.media.create.mockResolvedValue({ id: 'm1' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(Buffer.from('img'), { status: 200, headers: { 'content-type': 'image/jpeg' } })))
    const res = await sendDraft({
      featuredImageUrl: 'https://upload.wikimedia.org/x.jpg',
      featuredImageCredit: 'Foto: Ion Popescu',
      featuredImageLicense: 'CC BY-SA 4.0',
      featuredImageSourceUrl: 'https://commons.wikimedia.org/wiki/File:x.jpg',
    })
    vi.unstubAllGlobals()
    expect(res.status).toBe(201)
    expect(prisma.media.create.mock.calls[0][0].data).toMatchObject({
      originalName: 'x.jpg',
      credit: 'Foto: Ion Popescu',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:x.jpg',
    })
    expect(prisma.post.create.mock.calls[0][0].data.featuredImageId).toBe('m1')
  })
})

describe('sources (full token)', () => {
  it('400 on an invalid source and writes nothing', async () => {
    expect((await send({ sources: [{ title: 'x', url: 'ftp://x' }] })).status).toBe(400)
    expect(prisma.post.create).not.toHaveBeenCalled()
  })

  it('leaves stored sources alone when the field is omitted, and clears them with []', async () => {
    prisma.post.findFirst.mockResolvedValue(existingPost('PUBLISHED'))
    await send()
    expect(prisma.post.update.mock.calls[0][0].data).not.toHaveProperty('sources')
    await send({ sources: [] })
    expect(prisma.post.update.mock.calls[1][0].data.sources).toBe('JsonNull')
  })

  it('the full token can still publish and keeps working next to a draft token', async () => {
    prisma.seoSettings.findUnique.mockResolvedValue({ publisherToken: TOKEN, publisherDraftToken: 'd', siteName: 'S', siteUrl: 'http://x.test', defaultOgImage: null })
    prisma.post.findFirst.mockResolvedValue(existingPost('PUBLISHED'))
    const res = await send()
    expect(res.status).toBe(200)
    expect(prisma.post.update.mock.calls[0][0].data.status).toBe('PUBLISHED')
  })
})
