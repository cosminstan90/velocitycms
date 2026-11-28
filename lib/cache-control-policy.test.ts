import { describe, it, expect } from 'vitest'
import { createServer, request } from 'node:http'
import { adjustCacheControl, NOT_FOUND_CACHE_CONTROL, NO_STORE_CACHE_CONTROL } from './cache-control-policy'
import { installCacheControlPolicy } from './cache-control-install'

const ISR = 's-maxage=86400, stale-while-revalidate=604800'

describe('adjustCacheControl', () => {
  it('adds public to ISR responses', () => {
    expect(adjustCacheControl(200, ISR)).toBe(`public, ${ISR}`)
    expect(adjustCacheControl(308, 's-maxage=31536000')).toBe('public, s-maxage=31536000')
  })
  it('keeps 404s out of long CDN caches (ISR notFound and the static /404)', () => {
    expect(adjustCacheControl(404, ISR)).toBe(NOT_FOUND_CACHE_CONTROL)
    expect(adjustCacheControl(404, 's-maxage=31536000')).toBe(NOT_FOUND_CACHE_CONTROL)
    expect(adjustCacheControl(500, ISR)).toBe(NO_STORE_CACHE_CONTROL)
  })
  it('leaves other headers alone', () => {
    for (const v of [undefined, '', 'public, max-age=3600', 'private, no-cache, no-store, max-age=0, must-revalidate',
      'public, max-age=31536000, immutable', `public, ${ISR}`]) {
      expect(adjustCacheControl(200, v)).toBeUndefined()
    }
    expect(adjustCacheControl(404, 'private, no-cache, no-store, max-age=0, must-revalidate')).toBeUndefined()
  })
})

describe('installCacheControlPolicy', () => {
  it('rewrites the header of real responses, set via setHeader or writeHead', async () => {
    installCacheControlPolicy()
    installCacheControlPolicy() // idempotent
    const server = createServer((req, res) => {
      if (req.url === '/ok') {
        res.setHeader('Cache-Control', ISR)
        res.end('ok')
      } else if (req.url === '/missing') {
        res.statusCode = 404
        res.setHeader('Cache-Control', ISR)
        res.end('nope')
      } else {
        res.writeHead(404, { 'Cache-Control': 's-maxage=31536000' })
        res.end('nope')
      }
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    const port = (server.address() as { port: number }).port
    const get = (path: string) =>
      new Promise<string | undefined>((resolve, reject) => {
        request({ host: '127.0.0.1', port, path }, (res) => {
          res.resume()
          resolve(res.headers['cache-control'])
        }).on('error', reject).end()
      })
    try {
      expect(await get('/ok')).toBe(`public, ${ISR}`)
      expect(await get('/missing')).toBe(NOT_FOUND_CACHE_CONTROL)
      expect(await get('/static-404')).toBe(NOT_FOUND_CACHE_CONTROL)
    } finally {
      server.close()
    }
  })
})
