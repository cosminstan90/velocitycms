/**
 * Pagina N (N >= 2) pentru /[slug]/[subSlug]?page=N. proxy.ts rescrie intern cererea aici (lib/pagination-rewrite.ts),
 * astfel ca URL-ul canonic /[slug]/[subSlug] ramane static (ISR) iar URL-ul public ?page=N nu se schimba.
 * Accesul direct la /vcms-paginare/... este blocat in proxy (404).
 */
export { default, generateMetadata } from '@/app/(frontend)/[slug]/[subSlug]/page'

export const revalidate = 86400

export async function generateStaticParams() {
  return []
}
