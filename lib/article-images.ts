/**
 * Imaginile din corpul articolelor (Post.contentHtml) — transformare pura, fara DB.
 *
 * La randare, fiecare <img> primeste:
 * - width/height din Media (cand imaginea e gasita) -> fara layout shift (CLS);
 * - alt nevid: alt-ul existent, altfel Media.altText -> Media.caption -> titlul articolului;
 * - loading="lazy" + decoding="async"; doar prima imagine poate primi fetchpriority="high"
 *   (cand articolul nu are imagine reprezentativa, prima imagine din text e candidatul LCP).
 *
 * Cautarea in Media se face o singura data pe pagina (lib/article-images-data.ts), dupa cheile
 * intoarse de mediaLookupKeys pentru toate src-urile din bodyImageSrcs.
 */

export type BodyImageMeta = {
  width: number | null
  height: number | null
  altText: string | null
  caption: string | null
}

export type EnhanceBodyImagesOptions = {
  /** Metadate Media indexate dupa oricare dintre cheile din mediaLookupKeys. */
  media?: Map<string, BodyImageMeta>
  /** Ultima varianta de alt (de obicei titlul articolului). */
  fallbackAlt: string
  /** true -> prima imagine primeste fetchpriority="high" si nu e lazy. */
  prioritizeFirst?: boolean
}

/** Primul text nevid (dupa trim) din lista; '' daca nu exista niciunul. */
export function pickAlt(...candidates: Array<string | null | undefined>): string {
  for (const c of candidates) {
    const t = c?.trim()
    if (t) return t
  }
  return ''
}

const IMG_RE = /<img\b((?:[^>"']|"[^"]*"|'[^']*')*?)\s*\/?>/gi
const ATTR_RE = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

type Attr = { name: string; value: string | null }

function parseAttrs(attrs: string): Attr[] {
  const out: Attr[] = []
  for (const m of attrs.matchAll(ATTR_RE)) {
    const value = m[2] ?? m[3] ?? m[4] ?? null
    out.push({ name: m[1], value: value === null ? null : decodeAttr(value) })
  }
  return out
}

function decodeAttr(v: string): string {
  return v
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function escapeAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function serialize(attrs: Attr[]): string {
  return attrs.map((a) => (a.value === null ? ` ${a.name}` : ` ${a.name}="${escapeAttr(a.value)}"`)).join('')
}

function get(attrs: Attr[], name: string): string | null | undefined {
  const a = attrs.find((x) => x.name.toLowerCase() === name)
  return a ? a.value : undefined
}

function set(attrs: Attr[], name: string, value: string): void {
  const a = attrs.find((x) => x.name.toLowerCase() === name)
  if (a) a.value = value
  else attrs.push({ name, value })
}

function remove(attrs: Attr[], name: string): Attr[] {
  return attrs.filter((x) => x.name.toLowerCase() !== name)
}

function positiveInt(v: string | null | undefined): number | null {
  if (v == null) return null
  const n = Number(v.trim())
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

/** src-urile tuturor <img> din HTML, in ordine, fara duplicate. */
export function bodyImageSrcs(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(IMG_RE)) {
    const src = get(parseAttrs(m[1]), 'src')
    if (src && !out.includes(src)) out.push(src)
  }
  return out
}

/**
 * Cheile dupa care un src poate fi gasit in Media.url / Media.urlOriginal: src-ul ca atare,
 * calea fara origine/query (Media.url e salvat ca /media/uploads/...), plus URL-ul tinta al
 * unui /_next/image?url=... .
 */
export function mediaLookupKeys(src: string): string[] {
  const keys = new Set<string>()
  const add = (k: string | null | undefined) => {
    if (k) keys.add(k)
  }
  add(src)
  try {
    const u = new URL(src, 'http://local.invalid')
    if (u.pathname === '/_next/image') {
      const inner = u.searchParams.get('url')
      if (inner) for (const k of mediaLookupKeys(inner)) add(k)
    } else {
      add(u.pathname)
      add(decodeURI(u.pathname))
      if (/^https?:\/\//i.test(src)) add(`${u.origin}${u.pathname}`)
    }
  } catch {
    // src invalid: ramane doar cheia bruta
  }
  return [...keys]
}

function findMeta(src: string, media: Map<string, BodyImageMeta> | undefined): BodyImageMeta | null {
  if (!media || media.size === 0) return null
  for (const k of mediaLookupKeys(src)) {
    const m = media.get(k)
    if (m) return m
  }
  return null
}

/** Adauga dimensiuni, alt, lazy-loading si prioritate LCP pe fiecare <img> din HTML. */
export function enhanceBodyImages(html: string, opts: EnhanceBodyImagesOptions): string {
  if (!/<img/i.test(html)) return html
  let index = 0

  return html.replace(IMG_RE, (_whole, rawAttrs: string) => {
    let attrs = parseAttrs(rawAttrs)
    const src = get(attrs, 'src') ?? ''
    const meta = src ? findMeta(src, opts.media) : null

    // Dimensiuni: pastram ce a scris editorul; completam din Media pastrand proportia.
    const w = positiveInt(get(attrs, 'width'))
    const h = positiveInt(get(attrs, 'height'))
    if ((!w || !h) && meta?.width && meta.height) {
      if (w && !h) set(attrs, 'height', String(Math.round((w * meta.height) / meta.width)))
      else if (h && !w) set(attrs, 'width', String(Math.round((h * meta.width) / meta.height)))
      else {
        set(attrs, 'width', String(meta.width))
        set(attrs, 'height', String(meta.height))
      }
    }

    // Alt: un alt gol in continut e aproape mereu necompletat, nu decorativ.
    set(attrs, 'alt', pickAlt(get(attrs, 'alt'), meta?.altText, meta?.caption, opts.fallbackAlt))

    // Prioritate: doar prima imagine (si doar daca pagina nu are deja un candidat LCP).
    attrs = remove(attrs, 'fetchpriority')
    if (index === 0 && opts.prioritizeFirst) {
      attrs = remove(attrs, 'loading')
      set(attrs, 'fetchpriority', 'high')
    } else {
      set(attrs, 'loading', 'lazy')
    }
    if (!get(attrs, 'decoding')) set(attrs, 'decoding', 'async')

    index++
    return `<img${serialize(attrs)}>`
  })
}
