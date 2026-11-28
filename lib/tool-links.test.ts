import { describe, it, expect } from 'vitest'
import {
  planToolLinks,
  bodyLinksTo,
  findFeedingHeading,
  insertAfterSection,
  linkParagraphHtml,
  dogAgeCopy,
  foodSectionCopy,
  foodCalloutCopy,
  pickVariant,
  DOG_AGE_TOOL_PATH,
  FOOD_TOOL_PATH,
  type ToolLinkSubject,
} from './tool-links'

const BREED_HTML = '<h2>Istoric</h2><p>a</p><h2>Alimentație</h2><p>Hrană uscată.</p><h2>Îngrijire</h2><p>b</p>'

function subject(over: Partial<ToolLinkSubject> = {}): ToolLinkSubject {
  return { slug: 'labrador-retriever', groupSlug: 'caini', subSlug: 'rase', contentHtml: BREED_HTML, tagSlugs: [], ...over }
}

describe('bodyLinksTo', () => {
  it('recunoaste linkuri relative si absolute, cu slash final, query sau hash', () => {
    expect(bodyLinksTo('<a href="/instrumente/varsta-caine">x</a>', DOG_AGE_TOOL_PATH)).toBe(true)
    expect(bodyLinksTo('<a href="https://divet.ro/instrumente/varsta-caine/">x</a>', DOG_AGE_TOOL_PATH)).toBe(true)
    expect(bodyLinksTo("<a class='a' href='/instrumente/varsta-caine?x=1#y'>x</a>", DOG_AGE_TOOL_PATH)).toBe(true)
  })

  it('nu confunda alte cai care incep la fel', () => {
    expect(bodyLinksTo('<a href="/instrumente/varsta-caine-mare">x</a>', DOG_AGE_TOOL_PATH)).toBe(false)
    expect(bodyLinksTo('<a href="/instrumente">x</a>', DOG_AGE_TOOL_PATH)).toBe(false)
    expect(bodyLinksTo('<p>/instrumente/varsta-caine</p>', DOG_AGE_TOOL_PATH)).toBe(false)
  })
})

describe('findFeedingHeading', () => {
  it('gaseste „Alimentație" si variantele compuse', () => {
    expect(findFeedingHeading(BREED_HTML)).toBe('Alimentație')
    expect(findFeedingHeading('<h2 id="x">Îngrijire, exercițiu și <em>alimentație</em></h2>')).toBe('Îngrijire, exercițiu și alimentație')
    expect(findFeedingHeading('<h2>Hrănire</h2>')).toBe('Hrănire')
    expect(findFeedingHeading('<h2>Alimentatie fara diacritice</h2>')).toBe('Alimentatie fara diacritice')
  })

  it('ignora „Hrană" (dieta animalelor salbatice) si H3', () => {
    expect(findFeedingHeading('<h2>Hrană și vânătoare</h2>')).toBeNull()
    expect(findFeedingHeading('<h3>Alimentație</h3>')).toBeNull()
  })
})

describe('planToolLinks: calculatorul de varsta', () => {
  it('apare pe fisele de rasa de caine', () => {
    expect(planToolLinks(subject()).dogAge).toBe(true)
  })

  it('nu apare pe rase de pisici, sanatate sau alte grupuri', () => {
    expect(planToolLinks(subject({ groupSlug: 'pisici' })).dogAge).toBe(false)
    expect(planToolLinks(subject({ groupSlug: 'sanatate', subSlug: 'boli' })).dogAge).toBe(false)
    expect(planToolLinks(subject({ groupSlug: 'caini', subSlug: null })).dogAge).toBe(false)
    expect(planToolLinks(subject({ groupSlug: null, subSlug: null })).dogAge).toBe(false)
  })

  it('nu dubleaza un link deja scris in text', () => {
    const html = BREED_HTML + '<p><a href="/instrumente/varsta-caine">calculator</a></p>'
    expect(planToolLinks(subject({ contentHtml: html })).dogAge).toBe(false)
  })

  it('nu linkeaza pagina spre ea insasi', () => {
    expect(planToolLinks(subject({ groupSlug: 'instrumente', subSlug: null, slug: 'varsta-caine' })).dogAge).toBe(false)
  })
})

describe('planToolLinks: verificatorul de alimente', () => {
  it('pe fisele de rasa (caini si pisici) vine la finalul sectiunii de alimentatie', () => {
    expect(planToolLinks(subject()).food).toEqual({ kind: 'section', headingText: 'Alimentație' })
    expect(planToolLinks(subject({ groupSlug: 'pisici', slug: 'maine-coon' })).food).toEqual({
      kind: 'section',
      headingText: 'Alimentație',
    })
  })

  it('fisa de rasa fara sectiune de alimentatie nu primeste link', () => {
    expect(planToolLinks(subject({ contentHtml: '<h2>Istoric</h2><p>a</p>' })).food).toBeNull()
  })

  it('articolele din substante-toxice primesc caseta, chiar fara sectiune de alimentatie', () => {
    const s = subject({ groupSlug: 'sanatate', subSlug: 'substante-toxice', slug: 'ciocolata', contentHtml: '<h2>Simptome</h2>' })
    expect(planToolLinks(s).food).toEqual({ kind: 'callout' })
  })

  it('articolele etichetate cu alimentatie/nutritie primesc caseta', () => {
    const s = subject({ groupSlug: 'sanatate', subSlug: 'boli', contentHtml: '<p>x</p>', tagSlugs: ['nutritie-caini'] })
    expect(planToolLinks(s).food).toEqual({ kind: 'callout' })
    expect(planToolLinks({ ...s, tagSlugs: ['alimentatie'] }).food).toEqual({ kind: 'callout' })
    expect(planToolLinks({ ...s, tagSlugs: ['realimentatiex'] }).food).toBeNull()
  })

  it('animalele salbatice cu sectiunea „Hrană" nu primesc link', () => {
    const s = subject({ groupSlug: 'salbatice', subSlug: 'mamifere', slug: 'lup', contentHtml: '<h2>Hrană</h2><p>x</p>' })
    expect(planToolLinks(s)).toEqual({ dogAge: false, food: null })
  })

  it('nu dubleaza un link deja scris in text si nu linkeaza pagina spre ea insasi', () => {
    const html = '<p><a href="https://divet.ro/instrumente/aliment-periculos">verifică</a></p>'
    expect(planToolLinks(subject({ groupSlug: 'sanatate', subSlug: 'substante-toxice', contentHtml: html })).food).toBeNull()
    expect(planToolLinks(subject({ groupSlug: 'instrumente', subSlug: null, slug: 'aliment-periculos' })).food).toBeNull()
  })
})

describe('insertAfterSection', () => {
  const snippet = '<p data-x>LINK</p>'

  it('insereaza inainte de urmatorul H2', () => {
    expect(insertAfterSection(BREED_HTML, 'Alimentație', snippet)).toBe(
      '<h2>Istoric</h2><p>a</p><h2>Alimentație</h2><p>Hrană uscată.</p><p data-x>LINK</p><h2>Îngrijire</h2><p>b</p>'
    )
  })

  it('insereaza la final cand sectiunea e ultima; suporta id-uri si tag-uri in H2', () => {
    const html = '<h2>A</h2><p>a</p><h2 id="alimentatie"><strong>Alimentație</strong></h2><p>z</p>'
    expect(insertAfterSection(html, 'Alimentație', snippet)).toBe(html + snippet)
  })

  it('lasa HTML-ul neschimbat daca H2-ul lipseste', () => {
    expect(insertAfterSection(BREED_HTML, 'Comportament', snippet)).toBe(BREED_HTML)
  })
})

describe('textele linkurilor', () => {
  it('alegerea variantei e stabila pentru acelasi slug', () => {
    expect(pickVariant('beagle', ['a', 'b'])).toBe(pickVariant('beagle', ['a', 'b']))
    const seen = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((s) => pickVariant(s, ['x', 'y'])))
    expect(seen.size).toBe(2)
  })

  it('ancorele sunt in romana, cu diacritice corecte (ș, ț cu virgula)', () => {
    for (const slug of ['a', 'b', 'c', 'd']) {
      const texts = [dogAgeCopy(slug), foodSectionCopy(slug, 'caini'), foodSectionCopy(slug, 'pisici'), foodCalloutCopy(slug)]
      for (const t of texts) {
        expect(t.anchor.length).toBeGreaterThan(10)
        expect(`${t.before}${t.anchor}${t.after}`).not.toMatch(/[şţŞŢ]/)
      }
    }
    expect(foodSectionCopy('x', 'pisici').anchor).toMatch(/pentru pisici$/)
    expect(foodSectionCopy('x', 'caini').anchor).toMatch(/pentru câini$/)
  })

  it('paragraful HTML contine un singur link spre instrument', () => {
    const html = linkParagraphHtml({ before: 'Vezi ', anchor: 'lista <alimentelor>', after: '.' }, FOOD_TOOL_PATH)
    expect(html).toBe(
      '<p data-tool-link="/instrumente/aliment-periculos">Vezi <a href="/instrumente/aliment-periculos">lista &lt;alimentelor&gt;</a>.</p>'
    )
    expect(bodyLinksTo(html, FOOD_TOOL_PATH)).toBe(true)
  })
})
