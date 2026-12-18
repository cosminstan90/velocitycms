/**
 * Sursele unui articol: [{ title, url, publisher? }]. Validate la primire (publisher/receive) si
 * afisate ca lista „Surse" + `citation` in JSON-LD.
 */
export type ArticleSource = { title: string; url: string; publisher?: string }

export const MAX_SOURCES = 20

export type SourcesResult = { ok: true; sources: ArticleSource[] } | { ok: false; error: string }

export function normalizeSources(input: unknown): SourcesResult {
  if (input === undefined || input === null) return { ok: true, sources: [] }
  if (!Array.isArray(input)) return { ok: false, error: 'sources must be an array of { title, url, publisher? }' }
  if (input.length > MAX_SOURCES) return { ok: false, error: `sources: at most ${MAX_SOURCES} items` }
  const out: ArticleSource[] = []
  const seen = new Set<string>()
  for (const [i, raw] of input.entries()) {
    const item = raw as { title?: unknown; url?: unknown; publisher?: unknown } | null
    const title = typeof item?.title === 'string' ? item.title.replace(/\s+/g, ' ').trim() : ''
    const urlStr = typeof item?.url === 'string' ? item.url.trim() : ''
    let url: URL
    try {
      url = new URL(urlStr)
    } catch {
      return { ok: false, error: `sources[${i}].url must be an absolute http(s) URL` }
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { ok: false, error: `sources[${i}].url must be http(s)` }
    }
    if (!title || title.length > 300) return { ok: false, error: `sources[${i}].title is required (max 300 chars)` }
    if (seen.has(url.href)) continue
    seen.add(url.href)
    const publisher = typeof item?.publisher === 'string' ? item.publisher.replace(/\s+/g, ' ').trim().slice(0, 150) : ''
    out.push({ title, url: url.href, ...(publisher && { publisher }) })
  }
  return { ok: true, sources: out }
}

/** Citirea defensiva a coloanei Json din baza de date. */
export function readSources(value: unknown): ArticleSource[] {
  const r = normalizeSources(value)
  return r.ok ? r.sources : []
}
