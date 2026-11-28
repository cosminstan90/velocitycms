import { prisma } from '@/lib/prisma'
import { bodyImageSrcs, enhanceBodyImages, mediaLookupKeys, type BodyImageMeta } from '@/lib/article-images'

/**
 * Metadatele Media pentru toate imaginile din HTML — o singura interogare pe pagina
 * (Media.url sau Media.urlOriginal in lista de chei). Fara <img> in HTML: nicio interogare.
 */
export async function loadBodyImageMeta(html: string): Promise<Map<string, BodyImageMeta>> {
  const keys = [...new Set(bodyImageSrcs(html).flatMap(mediaLookupKeys))]
  const map = new Map<string, BodyImageMeta>()
  if (keys.length === 0) return map

  const rows = await prisma.media.findMany({
    where: { OR: [{ url: { in: keys } }, { urlOriginal: { in: keys } }] },
    select: { url: true, urlOriginal: true, width: true, height: true, altText: true, caption: true },
  })
  for (const r of rows) {
    const meta: BodyImageMeta = { width: r.width, height: r.height, altText: r.altText, caption: r.caption }
    for (const k of [r.url, r.urlOriginal]) if (k && !map.has(k)) map.set(k, meta)
  }
  return map
}

/** HTML-ul articolului cu imaginile pregatite pentru randare (dimensiuni, alt, lazy, prioritate LCP). */
export async function prepareBodyHtml(
  html: string,
  opts: { fallbackAlt: string; prioritizeFirst?: boolean },
): Promise<string> {
  if (!/<img/i.test(html)) return html
  const media = await loadBodyImageMeta(html)
  return enhanceBodyImages(html, { media, ...opts })
}
