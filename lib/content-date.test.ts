import { describe, it, expect } from 'vitest'
import { contentDate, latestDate } from './content-date'

const d = (s: string) => new Date(s)

describe('contentDate', () => {
  it('takes the newer of updatedAt and publishedAt', () => {
    expect(contentDate({ updatedAt: d('2026-11-01'), publishedAt: d('2026-11-05') })).toEqual(d('2026-11-05'))
    expect(contentDate({ updatedAt: d('2026-11-09'), publishedAt: d('2026-11-05') })).toEqual(d('2026-11-09'))
  })
  it('falls back to whichever date exists, or null', () => {
    expect(contentDate({ updatedAt: d('2026-11-01'), publishedAt: null })).toEqual(d('2026-11-01'))
    expect(contentDate({ updatedAt: null, publishedAt: d('2026-11-02') })).toEqual(d('2026-11-02'))
    expect(contentDate({})).toBeNull()
  })
})

describe('latestDate', () => {
  it('returns the newest date and skips empty values', () => {
    expect(latestDate([d('2026-01-01'), null, d('2026-03-01'), undefined, d('2026-02-01')])).toEqual(d('2026-03-01'))
  })
  it('returns null for no dates', () => {
    expect(latestDate([])).toBeNull()
    expect(latestDate([null, undefined])).toBeNull()
  })
})
