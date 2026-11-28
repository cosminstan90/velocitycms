import { ServerResponse } from 'node:http'
import { adjustCacheControl } from './cache-control-policy'

const INSTALLED = Symbol.for('velocitycms.cacheControlPolicy')

type Patched = typeof ServerResponse.prototype & { [INSTALLED]?: boolean }

/**
 * Intercepteaza ServerResponse.writeHead (apelat explicit sau implicit la primul write/end)
 * si rescrie Cache-Control conform politicii. Idempotent.
 */
export function installCacheControlPolicy(proto: Patched = ServerResponse.prototype as Patched): void {
  if (proto[INSTALLED]) return
  proto[INSTALLED] = true
  const original = proto.writeHead
  proto.writeHead = function patchedWriteHead(this: ServerResponse, ...args: unknown[]) {
    try {
      const status = typeof args[0] === 'number' ? args[0] : this.statusCode
      const current = this.getHeader('cache-control')
      const next = adjustCacheControl(status, typeof current === 'string' ? current : undefined)
      if (next) this.setHeader('Cache-Control', next)
      // writeHead(status, [message], headers) cu antetul dat ca obiect
      const headers = args.find((a, i) => i > 0 && a && typeof a === 'object' && !Array.isArray(a)) as
        | Record<string, unknown>
        | undefined
      if (headers) {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() !== 'cache-control') continue
          const v = headers[key]
          const adjusted = adjustCacheControl(status, typeof v === 'string' ? v : undefined)
          if (adjusted) headers[key] = adjusted
        }
      }
    } catch {
      // politica de cache nu trebuie sa strice niciun raspuns
    }
    return (original as (...a: unknown[]) => ServerResponse).apply(this, args)
  } as typeof proto.writeHead
}
