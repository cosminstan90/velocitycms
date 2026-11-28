import { prepareBodyHtml } from '@/lib/article-images-data'

/**
 * Corpul HTML al unui articol (server component, async): imaginile primesc width/height din Media,
 * alt nevid, loading="lazy"/decoding="async"; prima primeste fetchpriority="high" doar daca
 * pagina nu are alt candidat LCP (prioritizeFirstImage).
 */
export default async function ProseHtml({
  html,
  className,
  fallbackAlt,
  prioritizeFirstImage = false,
}: {
  html: string
  className: string
  fallbackAlt: string
  prioritizeFirstImage?: boolean
}) {
  const prepared = await prepareBodyHtml(html, { fallbackAlt, prioritizeFirst: prioritizeFirstImage })
  return <div className={className} dangerouslySetInnerHTML={{ __html: prepared }} />
}
