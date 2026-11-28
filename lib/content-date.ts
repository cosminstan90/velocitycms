/**
 * Date de continut pentru sitemap si lastmod: intotdeauna derivate din date reale (articole, pagini),
 * niciodata din momentul cererii.
 */

/** Data reala a ultimei modificari a unei fise: cea mai recenta dintre updatedAt si publishedAt. */
export function contentDate(p: { updatedAt?: Date | null; publishedAt?: Date | null }): Date | null {
  const a = p.updatedAt ?? null
  const b = p.publishedAt ?? null
  if (!a) return b
  if (!b) return a
  return a > b ? a : b
}

/** Cea mai recenta data dintr-o colectie (null daca nu exista niciuna). */
export function latestDate(dates: Iterable<Date | null | undefined>): Date | null {
  let max: Date | null = null
  for (const d of dates) if (d && (!max || d > max)) max = d
  return max
}
