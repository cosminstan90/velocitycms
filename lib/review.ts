/**
 * Revizuirea medicala a articolelor de sanatate (Post.reviewedBy + Post.reviewedAt). Logica pura, folosita de
 * caseta „Revizuit de" (HealthPanel) si de schema JSON-LD (lib/seo/schema-generator.ts), ca ambele sa apara sau sa
 * lipseasca impreuna. Fara recenzent si data reale nu se afiseaza nimic si nu se emite nicio cheie in schema.
 */

export type Reviewer = { name: string | null; slug: string | null; title: string | null; credentials: string | null }

/** Rolul afisat cand profilul recenzentului nu are titlu: recenzentul se seteaza doar pentru medici veterinari. */
export const DEFAULT_REVIEWER_ROLE = 'medic veterinar'

export type ReviewInfo = {
  name: string
  /** Rolul, ex. „medic veterinar" (titlul din profil sau implicit). */
  role: string
  credentials: string | null
  /** Pagina de profil, doar daca recenzentul are slug public. */
  profilePath: string | null
  reviewedAt: Date
}

function clean(v: string | null | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim()
  return t ? t : null
}

/** Datele revizuirii, sau null daca lipseste recenzentul, numele lui sau o data valida. */
export function reviewInfo(reviewer: Reviewer | null | undefined, reviewedAt: Date | string | null | undefined): ReviewInfo | null {
  if (!reviewer || !reviewedAt) return null
  const name = clean(reviewer.name)
  const date = new Date(reviewedAt)
  if (!name || Number.isNaN(date.getTime())) return null
  const slug = clean(reviewer.slug)
  return {
    name,
    role: clean(reviewer.title) ?? DEFAULT_REVIEWER_ROLE,
    credentials: clean(reviewer.credentials),
    profilePath: slug ? `/autor/${slug}` : null,
    reviewedAt: date,
  }
}

/** Nodul Person pentru `reviewedBy` (null cand revizuirea nu e completa). `resolve` transforma calea in URL absolut. */
export function reviewerSchemaNode(info: ReviewInfo | null, resolve: (path: string) => string): Record<string, unknown> | null {
  if (!info) return null
  const url = info.profilePath ? resolve(info.profilePath) : null
  const role = info.role.charAt(0).toUpperCase() + info.role.slice(1)
  return {
    '@type': 'Person',
    ...(url && { '@id': `${url}/#person` }),
    name: info.name,
    ...(url && { url }),
    jobTitle: role,
    ...(info.credentials && {
      hasCredential: { '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: info.credentials },
    }),
  }
}
