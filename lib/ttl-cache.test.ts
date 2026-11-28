import { describe, it, expect } from 'vitest'
import { TtlCache } from './ttl-cache'
import { parseNotFoundReport } from './not-found-report'

describe('TtlCache', () => {
  it('returns values until they expire, including cached nulls', () => {
    let now = 1000
    const c = new TtlCache<string | null>(100, 10, () => now)
    c.set('a', 'x')
    c.set('miss', null, 10)
    expect(c.get('a')).toBe('x')
    expect(c.get('miss')).toBeNull()
    now = 1011
    expect(c.get('miss')).toBeUndefined()
    now = 1100
    expect(c.get('a')).toBeUndefined()
  })
  it('evicts the oldest entry beyond maxEntries', () => {
    const c = new TtlCache<number>(1000, 2)
    c.set('a', 1)
    c.set('b', 2)
    c.set('c', 3)
    expect(c.size).toBe(2)
    expect(c.get('a')).toBeUndefined()
    expect(c.get('c')).toBe(3)
  })
})

describe('parseNotFoundReport', () => {
  it('accepts internal paths', () => {
    expect(parseNotFoundReport({ path: '/caini/nu-exista', referer: 'https://google.com/' })).toEqual({
      path: '/caini/nu-exista',
      referer: 'https://google.com/',
    })
    expect(parseNotFoundReport({ path: '/x' })).toEqual({ path: '/x', referer: null })
  })
  it('rejects junk', () => {
    for (const body of [null, 'x', {}, { path: 5 }, { path: 'relative' }, { path: '//evil.com' },
      { path: '/' + 'a'.repeat(600) }, { path: '/a b' }, { path: '/api/x' }, { path: '/vcms-paginare/2/caini' }]) {
      expect(parseNotFoundReport(body)).toBeNull()
    }
  })
})
