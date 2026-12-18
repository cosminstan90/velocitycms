import { describe, it, expect, afterEach, vi } from 'vitest'
import { buildPreviewPath, verifyPreview, PREVIEW_TTL_SECONDS } from './preview-token'

const parse = (path: string) => {
  const u = new URL(path, 'http://x.test')
  return { id: u.pathname.split('/')[2], exp: u.searchParams.get('exp') ?? undefined, sig: u.searchParams.get('sig') ?? undefined }
}

afterEach(() => vi.unstubAllEnvs())

describe('preview token', () => {
  it('signs and verifies a link', () => {
    vi.stubEnv('AUTH_SECRET', 'secret-a')
    const { id, exp, sig } = parse(buildPreviewPath('post1')!)
    expect(id).toBe('post1')
    expect(verifyPreview('post1', exp, sig)).toBe(true)
  })

  it('rejects another post id, a tampered signature and a different secret', () => {
    vi.stubEnv('AUTH_SECRET', 'secret-a')
    const { exp, sig } = parse(buildPreviewPath('post1')!)
    expect(verifyPreview('post2', exp, sig)).toBe(false)
    expect(verifyPreview('post1', exp, sig!.replace(/.$/, sig!.endsWith('0') ? '1' : '0'))).toBe(false)
    expect(verifyPreview('post1', String(Number(exp) + 1), sig)).toBe(false)
    vi.stubEnv('AUTH_SECRET', 'secret-b')
    expect(verifyPreview('post1', exp, sig)).toBe(false)
  })

  it('expires after the TTL', () => {
    vi.stubEnv('AUTH_SECRET', 'secret-a')
    const now = Date.now()
    const { exp, sig } = parse(buildPreviewPath('post1', now)!)
    expect(verifyPreview('post1', exp, sig, now + (PREVIEW_TTL_SECONDS - 5) * 1000)).toBe(true)
    expect(verifyPreview('post1', exp, sig, now + (PREVIEW_TTL_SECONDS + 5) * 1000)).toBe(false)
  })

  it('issues and accepts nothing without a secret', () => {
    vi.stubEnv('AUTH_SECRET', '')
    vi.stubEnv('NEXTAUTH_SECRET', '')
    expect(buildPreviewPath('post1')).toBeNull()
    expect(verifyPreview('post1', '9999999999', 'a'.repeat(64))).toBe(false)
  })

  it('rejects malformed params', () => {
    vi.stubEnv('AUTH_SECRET', 'secret-a')
    expect(verifyPreview('post1', undefined, undefined)).toBe(false)
    expect(verifyPreview('post1', 'abc', 'zz')).toBe(false)
  })
})
