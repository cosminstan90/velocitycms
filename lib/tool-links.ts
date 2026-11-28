/**
 * Linkuri contextuale spre instrumente (/instrumente/varsta-caine, /instrumente/aliment-periculos), adaugate la
 * randare, fara modificari in baza de date. Logica e pura: ArticleTemplate (divet) decide aici daca si unde apare
 * linkul, iar scriptul de verificare poate numara aceleasi reguli pe articolele publicate.
 *
 * Reguli:
 *  - varsta-caine: pe fisele de rasa de caine (/caini/rase/*), langa randul „Speranță de viață".
 *  - aliment-periculos: pe articolele din /sanatate/substante-toxice/*, pe fisele de rasa (caini, pisici) care au
 *    o sectiune de alimentatie (linkul vine la finalul ei) si pe articolele etichetate cu alimentatie/nutritie.
 *  - niciun link daca textul articolului linkeaza deja instrumentul sau daca articolul este chiar pagina instrumentului.
 * Importuri relative (fara alias @/), ca modulul sa poata fi folosit si din scripturi ts-node.
 */

export const DOG_AGE_TOOL_PATH = '/instrumente/varsta-caine'
export const FOOD_TOOL_PATH = '/instrumente/aliment-periculos'

/** Cheia campului langa care sta linkul spre calculatorul de varsta. */
export const LIFE_EXPECTANCY_KEY = 'speranta_viata'

export type ToolLinkSubject = {
  slug: string
  groupSlug: string | null
  subSlug: string | null
  contentHtml: string
  tagSlugs?: string[]
}

export type FoodLinkPlacement =
  /** Paragraf adaugat la finalul sectiunii de alimentatie (H2) din textul articolului. */
  | { kind: 'section'; headingText: string }
  /** Caseta scurta sub text (articole fara sectiune de alimentatie, ex. substante toxice). */
  | { kind: 'callout' }

export type ToolLinkPlan = {
  dogAge: boolean
  food: FoodLinkPlacement | null
}

const BREED_SUB = 'rase'
const PET_GROUPS = new Set(['caini', 'pisici'])
const FOOD_TAG_RE = /(^|-)(alimentatie|nutritie|hranire|dieta)(-|$)/

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** True daca HTML-ul are deja un link (relativ sau absolut, orice domeniu) spre `path`. */
export function bodyLinksTo(html: string, path: string): boolean {
  const re = new RegExp(`href\\s*=\\s*["'](?:https?://[^/"']+)?${escapeRe(path)}/?(?:[?#][^"']*)?["']`, 'i')
  return re.test(html)
}

function postPath(s: ToolLinkSubject): string {
  if (s.groupSlug && s.subSlug) return `/${s.groupSlug}/${s.subSlug}/${s.slug}`
  if (s.groupSlug) return `/${s.groupSlug}/${s.slug}`
  return `/${s.slug}`
}

const H2_RE = /<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/gi
// „Alimentație", „Îngrijire, exercițiu și alimentație", „Hrănire", „Nutriție". NU „Hrană" (dieta animalelor salbatice).
const FEEDING_HEADING_RE = /\b(alimentati[ea]|hranire[a]?|nutriti[ea]|dieta)\b/

function headingText(inner: string): string {
  return inner.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Textul primului H2 despre alimentatie/hranire, sau null. */
export function findFeedingHeading(html: string): string | null {
  for (const m of html.matchAll(H2_RE)) {
    const text = headingText(m[1])
    if (text && FEEDING_HEADING_RE.test(normalize(text))) return text
  }
  return null
}

export function planToolLinks(s: ToolLinkSubject): ToolLinkPlan {
  const path = postPath(s)
  const isBreed = s.subSlug === BREED_SUB && !!s.groupSlug && PET_GROUPS.has(s.groupSlug)

  const dogAge =
    s.groupSlug === 'caini' &&
    s.subSlug === BREED_SUB &&
    path !== DOG_AGE_TOOL_PATH &&
    !bodyLinksTo(s.contentHtml, DOG_AGE_TOOL_PATH)

  let food: FoodLinkPlacement | null = null
  if (path !== FOOD_TOOL_PATH && !bodyLinksTo(s.contentHtml, FOOD_TOOL_PATH)) {
    const feeding = isBreed ? findFeedingHeading(s.contentHtml) : null
    if (feeding) food = { kind: 'section', headingText: feeding }
    else if (s.groupSlug === 'sanatate' && s.subSlug === 'substante-toxice') food = { kind: 'callout' }
    else if ((s.tagSlugs ?? []).some((t) => FOOD_TAG_RE.test(t))) food = { kind: 'callout' }
  }

  return { dogAge, food }
}

/** Alegere stabila intre variante de text, dupa slug (acelasi articol primeste mereu aceeasi formulare). */
export function pickVariant<T>(slug: string, variants: readonly T[]): T {
  let h = 0
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0
  return variants[h % variants.length]
}

export type LinkCopy = { before: string; anchor: string; after: string }

export function dogAgeCopy(slug: string): LinkCopy {
  return pickVariant(slug, [
    { before: '', anchor: 'Calculează vârsta câinelui în ani umani', after: '' },
    { before: '', anchor: 'Vezi câți ani umani are câinele tău', after: '' },
  ] as const)
}

export function foodSectionCopy(slug: string, groupSlug: string | null): LinkCopy {
  const animals = groupSlug === 'pisici' ? 'pisici' : 'câini'
  return pickVariant(slug, [
    {
      before: 'Înainte să-i dai ceva de pe masa ta, ',
      anchor: `verifică dacă alimentul este periculos pentru ${animals}`,
      after: '.',
    },
    {
      before: 'Nu ești sigur dacă un aliment îi face rău? Caută-l în ',
      anchor: `lista alimentelor periculoase pentru ${animals}`,
      after: '.',
    },
  ] as const)
}

export function foodCalloutCopy(slug: string): LinkCopy {
  return pickVariant(slug, [
    {
      before: 'Ai dubii despre alt aliment sau altă plantă? Caută-l în ',
      anchor: 'verificatorul de alimente periculoase pentru câini și pisici',
      after: '.',
    },
    {
      before: 'Pentru alte alimente și substanțe, ',
      anchor: 'verifică rapid dacă sunt periculoase pentru câini sau pisici',
      after: '.',
    },
  ] as const)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function linkParagraphHtml(copy: LinkCopy, href: string): string {
  return (
    `<p data-tool-link="${escapeHtml(href)}">${escapeHtml(copy.before)}` +
    `<a href="${escapeHtml(href)}">${escapeHtml(copy.anchor)}</a>${escapeHtml(copy.after)}</p>`
  )
}

/**
 * Insereaza `snippet` la finalul sectiunii care incepe cu H2-ul `heading` (inainte de urmatorul H2 sau la sfarsitul
 * textului). Daca H2-ul nu e gasit, HTML-ul ramane neschimbat.
 */
export function insertAfterSection(html: string, heading: string, snippet: string): string {
  const target = normalize(heading)
  const all = [...html.matchAll(H2_RE)]
  const idx = all.findIndex((m) => normalize(headingText(m[1])) === target)
  if (idx < 0) return html
  const next = all[idx + 1]
  const at = next ? next.index! : html.length
  return html.slice(0, at) + snippet + html.slice(at)
}
