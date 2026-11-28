import { describe, it, expect } from 'vitest'
import { bodyImageSrcs, enhanceBodyImages, mediaLookupKeys, pickAlt, type BodyImageMeta } from './article-images'

const meta = (m: Partial<BodyImageMeta> = {}): BodyImageMeta => ({ width: 1200, height: 800, altText: null, caption: null, ...m })

const SRC = '/media/uploads/site1/lup-123.webp'

describe('pickAlt', () => {
  it('intoarce primul text nevid, dupa trim', () => {
    expect(pickAlt(null, '  ', undefined, ' Lup cenușiu ', 'Titlu')).toBe('Lup cenușiu')
  })
  it("intoarce '' cand nu exista niciun candidat", () => {
    expect(pickAlt(null, '', undefined)).toBe('')
  })
})

describe('bodyImageSrcs', () => {
  it('extrage src-urile in ordine, fara duplicate, cu ghilimele simple, duble sau fara', () => {
    const html = `<p><img src="/a.webp"><img alt='x' src='/b.webp' /><img src=/c.webp><img src="/a.webp"></p>`
    expect(bodyImageSrcs(html)).toEqual(['/a.webp', '/b.webp', '/c.webp'])
  })
  it('ignora <img> fara src', () => {
    expect(bodyImageSrcs('<img alt="x">')).toEqual([])
  })
})

describe('mediaLookupKeys', () => {
  it('pentru un URL absolut adauga calea (Media.url e relativ)', () => {
    expect(mediaLookupKeys(`https://divet.ro${SRC}?v=2`)).toEqual(
      expect.arrayContaining([`https://divet.ro${SRC}?v=2`, SRC, `https://divet.ro${SRC}`]),
    )
  })
  it('despacheteaza /_next/image?url=...', () => {
    const src = `/_next/image?url=${encodeURIComponent(`https://divet.ro${SRC}`)}&w=640&q=75`
    expect(mediaLookupKeys(src)).toContain(SRC)
  })
})

describe('enhanceBodyImages', () => {
  it('nu modifica HTML-ul fara imagini', () => {
    const html = '<p>Fără imagini</p>'
    expect(enhanceBodyImages(html, { fallbackAlt: 'T' })).toBe(html)
  })

  it('adauga width/height din Media, gasite si dupa URL absolut', () => {
    const media = new Map([[SRC, meta()]])
    const out = enhanceBodyImages(`<img src="https://divet.ro${SRC}">`, { media, fallbackAlt: 'T' })
    expect(out).toContain('width="1200"')
    expect(out).toContain('height="800"')
  })

  it('pastreaza dimensiunile scrise de editor si completeaza latura lipsa proportional', () => {
    const media = new Map([[SRC, meta()]])
    expect(enhanceBodyImages(`<img src="${SRC}" width="600" height="300">`, { media, fallbackAlt: 'T' })).toMatch(
      /width="600" height="300"/,
    )
    const half = enhanceBodyImages(`<img src="${SRC}" width="600">`, { media, fallbackAlt: 'T' })
    expect(half).toContain('width="600"')
    expect(half).toContain('height="400"')
  })

  it('fara Media nu inventeaza dimensiuni', () => {
    const out = enhanceBodyImages('<img src="https://upload.wikimedia.org/x.jpg">', { fallbackAlt: 'T' })
    expect(out).not.toMatch(/width=|height=/)
  })

  it('alt: pastreaza alt-ul existent', () => {
    const media = new Map([[SRC, meta({ altText: 'Din Media' })]])
    expect(enhanceBodyImages(`<img src="${SRC}" alt="Scris de editor">`, { media, fallbackAlt: 'T' })).toContain(
      'alt="Scris de editor"',
    )
  })

  it('alt: lant de rezerva Media.altText -> caption -> titlu (si pentru alt gol)', () => {
    const withAlt = new Map([[SRC, meta({ altText: 'Lup în zăpadă', caption: 'Legendă' })]])
    const withCaption = new Map([[SRC, meta({ altText: ' ', caption: 'Legendă foto' })]])
    expect(enhanceBodyImages(`<img src="${SRC}" alt="">`, { media: withAlt, fallbackAlt: 'T' })).toContain('alt="Lup în zăpadă"')
    expect(enhanceBodyImages(`<img src="${SRC}">`, { media: withCaption, fallbackAlt: 'T' })).toContain('alt="Legendă foto"')
    expect(enhanceBodyImages(`<img src="${SRC}">`, { fallbackAlt: 'Lupul cenușiu' })).toContain('alt="Lupul cenușiu"')
  })

  it('escapeaza valorile atributelor', () => {
    const out = enhanceBodyImages('<img src="/x.webp">', { fallbackAlt: 'Câini & "pisici" <3' })
    expect(out).toContain('alt="Câini &amp; &quot;pisici&quot; &lt;3"')
  })

  it('pastreaza celelalte atribute (inclusiv entitatile din ele)', () => {
    const out = enhanceBodyImages('<img class="rounded" src="/x.webp?a=1&amp;b=2" title="T &amp; C" data-id="7">', {
      fallbackAlt: 'T',
    })
    expect(out).toContain('class="rounded"')
    expect(out).toContain('src="/x.webp?a=1&amp;b=2"')
    expect(out).toContain('title="T &amp; C"')
    expect(out).toContain('data-id="7"')
  })

  it('toate imaginile sunt lazy + decoding async cand pagina are alt candidat LCP', () => {
    const out = enhanceBodyImages('<img src="/a.webp" loading="eager" fetchpriority="high"><img src="/b.webp">', {
      fallbackAlt: 'T',
    })
    expect(out.match(/loading="lazy"/g)).toHaveLength(2)
    expect(out.match(/decoding="async"/g)).toHaveLength(2)
    expect(out).not.toContain('fetchpriority')
    expect(out).not.toContain('eager')
  })

  it('prioritizeFirst: prima imagine primeste fetchpriority="high" si nu e lazy; restul raman lazy', () => {
    const out = enhanceBodyImages('<p><img src="/a.webp" loading="lazy"></p><p><img src="/b.webp"></p>', {
      fallbackAlt: 'T',
      prioritizeFirst: true,
    })
    const [first, second] = out.match(/<img[^>]*>/g)!
    expect(first).toContain('fetchpriority="high"')
    expect(first).not.toContain('loading=')
    expect(second).toContain('loading="lazy"')
    expect(second).not.toContain('fetchpriority')
  })

  it('pastreaza decoding-ul existent si accepta <img ... /> sau atribute fara valoare', () => {
    const out = enhanceBodyImages('<img src="/a.webp" decoding="sync" ismap />', { fallbackAlt: 'T' })
    expect(out).toContain('decoding="sync"')
    expect(out).toMatch(/ ismap[ >]/)
    expect(out.endsWith('>')).toBe(true)
  })

  it('nu atinge textul din afara tag-urilor <img>', () => {
    const html = '<h2 id="a">Titlu</h2><p>Text <strong>bold</strong></p><figure><img src="/a.webp"><figcaption>L</figcaption></figure>'
    const out = enhanceBodyImages(html, { fallbackAlt: 'T' })
    expect(out.replace(/<img[^>]*>/, '<IMG>')).toBe(html.replace(/<img[^>]*>/, '<IMG>'))
  })
})
