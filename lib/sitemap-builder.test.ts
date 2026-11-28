import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { buildSitemapEntries, STATIC_PAGES_LASTMOD, type SitemapInput } from './sitemap-builder'
import { MIN_INDEXABLE_TAG_POSTS } from './seo/tag-index'

const d = (s: string) => new Date(s)

const input = (): SitemapInput => ({
  siteUrl: 'https://divet.ro/',
  newestPostDate: d('2026-11-27T18:07:09.847Z'),
  lists: [
    { slug: 'rase-de-caini-mari', lastModified: d('2026-11-20T10:00:00Z') },
    { slug: 'rase-de-pisici-linistite', lastModified: d('2026-11-25T10:00:00Z') },
  ],
  categories: [
    { id: 'c1', slug: 'caini', parentId: null, parent: null },
    { id: 'c2', slug: 'rase', parentId: 'c1', parent: { slug: 'caini' } },
  ],
  categoryStats: [{ categoryId: 'c2', maxUpdatedAt: d('2026-11-26T08:00:00Z'), count: 50 }],
  pages: [{ slug: 'despre-noi', updatedAt: d('2026-10-01T12:00:00Z') }],
  tags: [
    { slug: 'rase-mici', postDates: Array.from({ length: MIN_INDEXABLE_TAG_POSTS }, (_, i) => d(`2026-11-0${i + 1}T00:00:00Z`)) },
  ],
  authors: [{ slug: 'echipa-divet', postDates: [d('2026-11-01T00:00:00Z'), d('2026-11-27T00:00:00Z')] }],
  posts: [
    {
      slug: 'labrador',
      canonicalUrl: null,
      updatedAt: d('2026-11-26T08:00:00Z'),
      category: { slug: 'rase', parent: { slug: 'caini' } },
    },
  ],
  directory: {
    siteUrl: 'https://divet.ro',
    listings: [{ type: 'VET', citySlug: 'iasi', slug: 'clinica-a', updatedAt: d('2026-09-01T00:00:00Z') }],
  },
})

const byUrl = (entries: ReturnType<typeof buildSitemapEntries>) =>
  Object.fromEntries(entries.map((e) => [e.url, e.lastModified]))

afterEach(() => {
  vi.useRealTimers()
})

describe('buildSitemapEntries', () => {
  it('does not depend on the current time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(d('2026-11-28T06:00:00Z'))
    const first = JSON.stringify(buildSitemapEntries(input()))
    vi.setSystemTime(d('2027-03-15T23:59:59Z'))
    const second = JSON.stringify(buildSitemapEntries(input()))
    expect(second).toBe(first)
    // no entry carries the (fake) request time
    expect(first).not.toContain('2026-11-28T06:00')
    expect(first).not.toContain('2027-03-15')
  })

  it('gives every entry a lastmod and no changefreq/priority', () => {
    const entries = buildSitemapEntries(input())
    for (const e of entries) {
      expect(e.lastModified, e.url).toBeInstanceOf(Date)
      expect(e).not.toHaveProperty('changeFrequency')
      expect(e).not.toHaveProperty('priority')
    }
  })

  it('home and /index-a-z use the newest published post; lists use their own members', () => {
    const m = byUrl(buildSitemapEntries(input()))
    expect(m['https://divet.ro/']).toEqual(d('2026-11-27T18:07:09.847Z'))
    expect(m['https://divet.ro/index-a-z']).toEqual(d('2026-11-27T18:07:09.847Z'))
    expect(m['https://divet.ro/liste/rase-de-caini-mari']).toEqual(d('2026-11-20T10:00:00Z'))
    expect(m['https://divet.ro/liste/rase-de-pisici-linistite']).toEqual(d('2026-11-25T10:00:00Z'))
    // the hub takes the newest of its lists, not the newest post of the site
    expect(m['https://divet.ro/liste']).toEqual(d('2026-11-25T10:00:00Z'))
  })

  it('code-defined pages use the dates maintained in code', () => {
    const m = byUrl(buildSitemapEntries(input()))
    for (const [path, date] of Object.entries(STATIC_PAGES_LASTMOD)) {
      expect(m[`https://divet.ro${path}`]).toEqual(new Date(date))
      expect(Number.isNaN(new Date(date).getTime())).toBe(false)
    }
  })

  it('uses real dates for pages, categories, authors, posts and directory', () => {
    const m = byUrl(buildSitemapEntries(input()))
    expect(m['https://divet.ro/despre-noi']).toEqual(d('2026-10-01T12:00:00Z'))
    expect(m['https://divet.ro/caini']).toEqual(d('2026-11-26T08:00:00Z'))
    expect(m['https://divet.ro/caini/rase']).toEqual(d('2026-11-26T08:00:00Z'))
    expect(m['https://divet.ro/autor/echipa-divet']).toEqual(d('2026-11-27T00:00:00Z'))
    expect(m['https://divet.ro/caini/rase/labrador']).toEqual(d('2026-11-26T08:00:00Z'))
    expect(m['https://divet.ro/director']).toEqual(d('2026-09-01T00:00:00Z'))
  })

  it('omits /liste when no list is available, and lastmod when there is no published post', () => {
    const entries = buildSitemapEntries({ ...input(), lists: [], newestPostDate: null })
    expect(entries.some((e) => e.url.includes('/liste'))).toBe(false)
    expect(entries.find((e) => e.url === 'https://divet.ro/')).toEqual({ url: 'https://divet.ro/' })
  })
})
