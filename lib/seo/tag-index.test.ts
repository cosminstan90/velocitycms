import { describe, it, expect } from 'vitest'
import { TAG_PAGE_ROBOTS } from './tag-index'

describe('TAG_PAGE_ROBOTS', () => {
  it('etichetele nu se indexeaza, dar link-urile se urmeaza', () => {
    expect(TAG_PAGE_ROBOTS).toEqual({ index: false, follow: true })
  })
})
