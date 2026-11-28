/**
 * Pagina N (N >= 2) pentru /autor/[slug]?page=N. proxy.ts rescrie intern cererea aici (lib/pagination-rewrite.ts),
 * astfel ca URL-ul canonic /autor/[slug] ramane static (ISR) iar URL-ul public ?page=N nu se schimba.
 * Accesul direct la /vcms-paginare/... este blocat in proxy (404).
 */
export { default, generateMetadata } from '@/app/(frontend)/autor/[slug]/page'

export const revalidate = 86400

export async function generateStaticParams() {
  return []
}
