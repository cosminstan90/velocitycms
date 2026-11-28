import { describe, it, expect, vi, beforeEach } from 'vitest'

const { prisma } = vi.hoisted(() => ({
  prisma: { post: { findMany: vi.fn() }, media: { findMany: vi.fn() } },
}))
vi.mock('@/lib/prisma', () => ({ prisma }))

import { getListsOverview, getQuickGuide, getListsForBreed } from './lists-data'
import { MIN_LIST_ENTRIES } from './lists'

const post = (slug: string, fields: Record<string, string>) => ({
  title: slug,
  slug,
  featuredImageId: null,
  category: { name: 'Rase', slug: 'rase', parent: { slug: 'caini' } },
  fieldValues: Object.entries(fields).map(([fieldKey, value]) => ({ value, fieldDefinition: { fieldKey } })),
})

beforeEach(() => {
  vi.clearAllMocks()
  prisma.media.findMany.mockResolvedValue([])
})

describe('getListsOverview', () => {
  it('computes members and availability from published fiches', async () => {
    const big = Array.from({ length: MIN_LIST_ENTRIES }, (_, i) => post(`mare-${i}`, { talie: 'Mare' }))
    const small = Array.from({ length: 6 }, (_, i) => post(`mic-${i}`, { talie: 'Mic' }))
    prisma.post.findMany.mockResolvedValueOnce([...big, ...small]).mockResolvedValueOnce([])
    const overview = await getListsOverview('s1')
    const mari = overview.find((o) => o.def.slug === 'rase-de-caini-mari')!
    expect(mari.availability.available).toBe(true)
    expect(mari.members).toHaveLength(MIN_LIST_ENTRIES)
    expect(mari.members[0]?.fieldValues?.map((v) => v.fieldDefinition.fieldKey)).toEqual(['talie'])
    const mici = overview.find((o) => o.def.slug === 'rase-de-caini-mici')!
    expect(mici.availability).toMatchObject({ available: false, reason: 'too-few', count: 6 })
  })

  it('dates each list by its newest member (updatedAt/publishedAt), not by the newest post of the group', async () => {
    const big = Array.from({ length: MIN_LIST_ENTRIES }, (_, i) => ({
      ...post(`mare-${i}`, { talie: 'Mare' }),
      updatedAt: new Date(`2026-10-0${(i % 9) + 1}T00:00:00Z`),
      publishedAt: new Date('2026-09-01T00:00:00Z'),
    }))
    // newer, but not in the "mari" list
    const small = [{ ...post('mic-0', { talie: 'Mic' }), updatedAt: new Date('2026-11-27T00:00:00Z'), publishedAt: null }]
    // publishedAt newer than updatedAt counts too
    big[0] = { ...big[0], publishedAt: new Date('2026-10-15T00:00:00Z') }
    prisma.post.findMany.mockResolvedValueOnce([...big, ...small]).mockResolvedValueOnce([])
    const overview = await getListsOverview('s1')
    expect(overview.find((o) => o.def.slug === 'rase-de-caini-mari')!.lastModified).toEqual(new Date('2026-10-15T00:00:00Z'))
    expect(overview.find((o) => o.def.slug === 'rase-de-pisici-linistite')!.lastModified).toBeNull()
  })

  it('queries only published, indexable fiches of the breeds subcategory, scoped to the site', async () => {
    prisma.post.findMany.mockResolvedValue([])
    await getListsOverview('s1')
    const where = prisma.post.findMany.mock.calls[0][0].where
    expect(where).toMatchObject({ siteId: 's1', status: 'PUBLISHED', noIndex: false, category: { slug: 'rase', parent: { slug: 'caini' } } })
  })

  it('returns an empty list without a site or on a database error', async () => {
    expect(await getListsOverview(null)).toEqual([])
    prisma.post.findMany.mockRejectedValue(new Error('db down'))
    expect(await getListsOverview('s1')).toEqual([])
  })
})

describe('getQuickGuide and getListsForBreed', () => {
  const setup = () => {
    const big = Array.from({ length: MIN_LIST_ENTRIES }, (_, i) => post(`mare-${i}`, { talie: 'Mare' }))
    const small = Array.from({ length: 6 }, (_, i) => post(`mic-${i}`, { talie: 'Mic' }))
    prisma.post.findMany.mockResolvedValueOnce([...big, ...small]).mockResolvedValueOnce([])
  }

  it('quick guide lists only available lists of the requested group', async () => {
    setup()
    const guide = await getQuickGuide('s1', 'caini')
    expect(guide.map((g) => g.href)).toEqual(['/liste/rase-de-caini-mari'])
    expect(guide[0].count).toBe(MIN_LIST_ENTRIES)
  })

  it('quick guide is empty for a group without available lists', async () => {
    setup()
    expect(await getQuickGuide('s1', 'pisici')).toEqual([])
  })

  it('"Apare in" lists the available lists that contain the breed, and none for others', async () => {
    setup()
    expect((await getListsForBreed('s1', 'mare-0')).map((l) => l.href)).toEqual(['/liste/rase-de-caini-mari'])
    setup()
    expect(await getListsForBreed('s1', 'mic-0')).toEqual([])
    setup()
    expect(await getListsForBreed('s1', 'nu-exista')).toEqual([])
  })

  it('never links to an unavailable list', async () => {
    prisma.post.findMany.mockResolvedValue([post('mic-0', { talie: 'Mic' })])
    expect(await getListsForBreed('s1', 'mic-0')).toEqual([])
  })
})

describe('curated lists in the overview', () => {
  it('keep the editorial order and appear in "Apare in" only once published members reach the threshold', async () => {
    // fișele vin din baza de date în ordine alfabetică; lista Labrador le cere în ordinea redacției
    const fiches = ['golden-retriever-caracteristici-temperament', 'pointer-englez', 'setter-irlandez', 'vizsla'].map((s) => post(s, {}))
    prisma.post.findMany.mockResolvedValueOnce(fiches).mockResolvedValueOnce([])
    const lab = (await getListsOverview('s1')).find((o) => o.def.slug === 'rase-asemanatoare-cu-labrador')!
    expect(lab.availability).toMatchObject({ available: true, count: 4 })
    expect(lab.members.map((m) => m.slug)).toEqual(['golden-retriever-caracteristici-temperament', 'vizsla', 'pointer-englez', 'setter-irlandez'])

    prisma.post.findMany.mockResolvedValueOnce([post('coton-de-tulear', {}), post('lagotto-romagnolo', {})]).mockResolvedValueOnce([])
    expect(await getListsForBreed('s1', 'coton-de-tulear')).toEqual([])
  })
})
