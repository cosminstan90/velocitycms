import { describe, it, expect } from 'vitest'
import { normalizeSources, readSources, MAX_SOURCES } from './sources'

describe('normalizeSources', () => {
  it('accepts undefined/null as no sources', () => {
    expect(normalizeSources(undefined)).toEqual({ ok: true, sources: [] })
    expect(normalizeSources(null)).toEqual({ ok: true, sources: [] })
  })

  it('normalizes titles, drops duplicate urls, keeps publisher', () => {
    const r = normalizeSources([
      { title: '  Merck   Veterinary Manual ', url: 'https://www.merckvetmanual.com/x', publisher: ' Merck ' },
      { title: 'Duplicat', url: 'https://www.merckvetmanual.com/x' },
    ])
    expect(r).toEqual({
      ok: true,
      sources: [{ title: 'Merck Veterinary Manual', url: 'https://www.merckvetmanual.com/x', publisher: 'Merck' }],
    })
  })

  it('rejects non-arrays, bad urls, javascript: urls, missing titles and too many items', () => {
    expect(normalizeSources('x').ok).toBe(false)
    expect(normalizeSources([{ title: 'a', url: 'not a url' }]).ok).toBe(false)
    expect(normalizeSources([{ title: 'a', url: 'javascript:alert(1)' }]).ok).toBe(false)
    expect(normalizeSources([{ title: '', url: 'https://a.test' }]).ok).toBe(false)
    const many = Array.from({ length: MAX_SOURCES + 1 }, (_, i) => ({ title: 't', url: `https://a.test/${i}` }))
    expect(normalizeSources(many).ok).toBe(false)
  })

  it('readSources never throws on bad stored data', () => {
    expect(readSources('garbage')).toEqual([])
    expect(readSources(null)).toEqual([])
  })
})
