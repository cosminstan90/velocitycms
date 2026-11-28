import { describe, it, expect } from 'vitest'
import { isInternalPaginationPath, paginationRewritePath, requestedPage, MAX_REWRITE_PAGE } from './pagination-rewrite'

describe('requestedPage', () => {
  it('only pages >= 2 are rewritten; page 1, invalid and missing values stay on the static page', () => {
    expect(requestedPage('2')).toBe(2)
    expect(requestedPage(' 7 ')).toBe(7)
    for (const v of [null, undefined, '', '1', '0', '-3', 'abc', '2.5', '1e3']) expect(requestedPage(v)).toBeNull()
  })
  it('caps at MAX_REWRITE_PAGE (500)', () => {
    expect(MAX_REWRITE_PAGE).toBe(500)
    expect(requestedPage('500')).toBe(500)
    expect(requestedPage('501')).toBe(500)
    expect(requestedPage('99999999')).toBe(500)
  })
})

describe('paginationRewritePath', () => {
  it('rewrites group, subcategory and static page listings', () => {
    expect(paginationRewritePath('/caini', '2')).toBe('/vcms-paginare/2/caini')
    expect(paginationRewritePath('/caini/rase', '3')).toBe('/vcms-paginare/3/caini/rase')
    expect(paginationRewritePath('/caini/rase/', '3')).toBe('/vcms-paginare/3/caini/rase')
  })
  it('rewrites the prefixed and fixed listings', () => {
    expect(paginationRewritePath('/autor/ana', '2')).toBe('/vcms-paginare/2/autor/ana')
    expect(paginationRewritePath('/eticheta/caini-mari', '4')).toBe('/vcms-paginare/4/eticheta/caini-mari')
    expect(paginationRewritePath('/blog', '2')).toBe('/vcms-paginare/2/blog')
    expect(paginationRewritePath('/comparatie', '2')).toBe('/vcms-paginare/2/comparatie')
  })
  it('leaves page 1 and non-paginated routes alone', () => {
    expect(paginationRewritePath('/caini/rase', '1')).toBeNull()
    expect(paginationRewritePath('/caini/rase', null)).toBeNull()
    expect(paginationRewritePath('/', '2')).toBeNull()
    expect(paginationRewritePath('/caini/rase/doberman', '2')).toBeNull()
    expect(paginationRewritePath('/comparatie/a-vs-b', '2')).toBeNull()
    expect(paginationRewritePath('/autor', '2')).toBeNull()
    expect(paginationRewritePath('/eticheta/a/b', '2')).toBeNull()
    expect(paginationRewritePath('/blog/articol', '2')).toBeNull()
  })
  it('never rewrites dynamic or reserved routes', () => {
    for (const p of ['/cautare', '/director', '/director/veterinari', '/liste', '/liste/x', '/glosar', '/index-a-z',
      '/instrumente', '/admin/posts', '/api/x', '/login', '/vcms-paginare/2', '/feed.xml', '/media/a.webp']) {
      expect(paginationRewritePath(p, '2')).toBeNull()
    }
  })
})

describe('isInternalPaginationPath', () => {
  it('detects direct requests to the hidden route', () => {
    expect(isInternalPaginationPath('/vcms-paginare')).toBe(true)
    expect(isInternalPaginationPath('/vcms-paginare/2/caini')).toBe(true)
    expect(isInternalPaginationPath('/vcms-paginarex')).toBe(false)
    expect(isInternalPaginationPath('/caini')).toBe(false)
  })
})
