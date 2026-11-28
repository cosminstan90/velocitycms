import { describe, it, expect, vi, beforeEach } from 'vitest'

const { revalidatePath, revalidateTag } = vi.hoisted(() => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath, revalidateTag, unstable_cache: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import {
  applyRevalidation,
  planCategoryRevalidation,
  planPageRevalidation,
  planPostRevalidation,
  postPaths,
  revalidatePosts,
} from './revalidate-content'

beforeEach(() => vi.clearAllMocks())

describe('postPaths', () => {
  it('article in a subcategory: article, group and subcategory', () => {
    expect(postPaths({ slug: 'doberman', category: { slug: 'rase', parent: { slug: 'caini' } } })).toEqual([
      '/caini/rase/doberman',
      '/caini',
      '/caini/rase',
    ])
  })
  it('article in a root category and without category', () => {
    expect(postPaths({ slug: 'x', category: { slug: 'sanatate', parent: null } })).toEqual(['/sanatate/x', '/sanatate'])
    expect(postPaths({ slug: 'x', category: null })).toEqual(['/blog/x'])
  })
})

describe('plans', () => {
  it('post plan: old + new paths, site-wide lists and sitemap, no duplicates', () => {
    const plan = planPostRevalidation([
      { slug: 'a', category: { slug: 'rase', parent: { slug: 'caini' } } },
      { slug: 'a', category: { slug: 'rase', parent: { slug: 'caini' } } },
    ])
    expect(plan.paths.filter((p) => p === '/caini/rase/a')).toHaveLength(1)
    expect(plan.paths).toEqual(expect.arrayContaining(['/', '/index-a-z', '/liste', '/comparatie', '/sitemap.xml', '/feed.xml']))
    // /echipa lists the authors/reviewers of published posts (T7) and is ISR (T1)
    expect(plan.paths).toContain('/echipa')
    expect(plan.patterns).toEqual(expect.arrayContaining(['/liste/[slug]', '/comparatie/[slug]', '/eticheta/[slug]', '/autor/[slug]']))
    expect(plan.patterns).toContain('/vcms-paginare/[page]/[slug]/[subSlug]')
  })
  it('page plan covers the page, home and sitemap', () => {
    expect(planPageRevalidation(['despre-noi', '']).paths).toEqual(['/despre-noi', '/', '/sitemap.xml', '/llms.txt', '/llms-full.txt'])
  })
  it('category plan invalidates every frontend listing (menu counts appear everywhere)', () => {
    const plan = planCategoryRevalidation([{ slug: 'rase', parent: { slug: 'caini' } }])
    expect(plan.paths).toEqual(expect.arrayContaining(['/caini', '/caini/rase', '/']))
    expect(plan.patterns).toEqual(expect.arrayContaining(['/[slug]', '/[slug]/[subSlug]', '/[slug]/[subSlug]/[articleSlug]']))
  })
})

describe('applyRevalidation', () => {
  it('literal paths without type, patterns as route files of the (frontend) group with type page', () => {
    applyRevalidation({ paths: ['/caini/rase'], patterns: ['/liste/[slug]'] })
    expect(revalidatePath).toHaveBeenCalledWith('/caini/rase')
    expect(revalidatePath).toHaveBeenCalledWith('/(frontend)/liste/[slug]', 'page')
    expect(revalidateTag).toHaveBeenCalledWith('navigation', { expire: 0 })
  })
  it('never throws outside a Next request context', () => {
    revalidatePath.mockImplementation(() => {
      throw new Error('Invariant: static generation store missing')
    })
    expect(() => revalidatePosts([{ slug: 'a', category: null }])).not.toThrow()
  })
})
