/**
 * Echipa (/echipa): cine apare in blocul de membri si entitatile Person din JSON-LD. Logica pura; datele vin din
 * lib/team-data.ts (utilizatori cu profil public legati de site).
 *
 * Nu inventam oameni sau calificari: un membru apare doar daca exista ca utilizator cu nume si slug public, iar
 * fiecare camp gol (rol, calificare, bio, foto, site) pur si simplu nu se afiseaza si nu intra in schema.
 * Importuri relative (fara alias @/), ca modulul sa poata fi folosit si din scripturi ts-node.
 */
import { buildPersonNode } from './seo/author-schema'

export const TEAM_PAGE_SLUG = 'echipa'

/**
 * Conturi colective (semnatura „Redacția DiVet"), nu persoane: nu primesc card de membru si nici entitate Person.
 * Pagina /echipa le descrie deja in text.
 */
export const COLLECTIVE_AUTHOR_SLUGS: ReadonlySet<string> = new Set(['redactia'])

export type TeamUserRow = {
  name: string | null
  slug: string | null
  title: string | null
  bio: string | null
  photo: string | null
  website: string | null
  credentials: string | null
}

export type TeamMember = {
  name: string
  slug: string
  role: string | null
  credentials: string | null
  bio: string | null
  photo: string | null
  /** Doar http(s); orice alta valoare e ignorata. */
  website: string | null
}

function clean(v: string | null | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim()
  return t ? t : null
}

function safeWebsite(raw: string | null): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

/** Randurile din baza de date -> membri afisabili: cu nume si slug, fara conturi colective, fara duplicate. */
export function toTeamMembers(rows: TeamUserRow[]): TeamMember[] {
  const seen = new Set<string>()
  const out: TeamMember[] = []
  for (const r of rows) {
    const name = clean(r.name)
    const slug = clean(r.slug)
    if (!name || !slug || COLLECTIVE_AUTHOR_SLUGS.has(slug) || seen.has(slug)) continue
    seen.add(slug)
    out.push({
      name,
      slug,
      role: clean(r.title),
      credentials: clean(r.credentials),
      bio: clean(r.bio),
      photo: clean(r.photo),
      website: safeWebsite(clean(r.website)),
    })
  }
  // Intai cei cu calificare declarata (medicii veterinari recenzenti), apoi alfabetic.
  return out.sort(
    (a, b) => Number(!!b.credentials) - Number(!!a.credentials) || a.name.localeCompare(b.name, 'ro')
  )
}

/** Entitatile Person ale membrilor (acelasi @id ca pe /autor/[slug]). Lista goala -> nimic. */
export function buildTeamPersonNodes(members: TeamMember[], siteUrl: string, siteName: string): Record<string, unknown>[] {
  return members.map((m) =>
    buildPersonNode(
      { name: m.name, slug: m.slug, title: m.role, bio: m.bio, photo: m.photo, website: m.website, credentials: m.credentials },
      siteUrl,
      siteName
    )
  )
}

/** Adauga nodurile in `@graph`-ul unei scheme existente; fara noduri, schema ramane neschimbata. */
export function appendToGraph(schema: Record<string, unknown>, nodes: Record<string, unknown>[]): Record<string, unknown> {
  if (nodes.length === 0) return schema
  const graph = Array.isArray(schema['@graph']) ? (schema['@graph'] as unknown[]) : []
  return { ...schema, '@graph': [...graph, ...nodes] }
}
