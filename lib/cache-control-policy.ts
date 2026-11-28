/**
 * Politica finala pentru antetul Cache-Control al raspunsurilor ISR.
 *
 * Next 16 trimite pentru o pagina ISR `s-maxage=<revalidate>, stale-while-revalidate=<expire - revalidate>`
 * indiferent de status: un notFound() dintr-o ruta ISR pleaca cu `s-maxage=86400`, iar 404-ul static
 * (rescrierea /404 din proxy) cu `s-maxage=31536000`. Un CDN ar tine astfel un 404 o zi sau un an,
 * chiar dupa ce articolul e publicat. Next nu ofera o setare per status, asa ca antetul se ajusteaza
 * la scrierea raspunsului (instrumentation.ts):
 *  - 2xx/3xx cu s-maxage: se adauga `public` (cacheabil explicit de cache-urile partajate);
 *  - 4xx cu s-maxage: cache scurt (NOT_FOUND_CACHE_CONTROL), ca un 404 sa nu stea o zi in CDN;
 *  - 5xx: niciodata in cache.
 * Antetele fara `s-maxage` (route handlers cu antet propriu, fisiere statice, no-store) raman neatinse.
 */
export const NOT_FOUND_CACHE_CONTROL = 'public, max-age=0, s-maxage=300'
export const NO_STORE_CACHE_CONTROL = 'private, no-cache, no-store, max-age=0, must-revalidate'

export function adjustCacheControl(status: number, value: string | undefined | null): string | undefined {
  if (!value) return undefined
  const v = value.trim()
  if (!/(^|[\s,])s-maxage=/i.test(v)) return undefined
  if (status >= 500) return NO_STORE_CACHE_CONTROL
  if (status >= 400) return NOT_FOUND_CACHE_CONTROL
  if (/(^|[\s,])(public|private)([\s,]|$)/i.test(v)) return undefined
  return `public, ${v}`
}
