/**
 * /previzualizare/[id]?exp=&sig= — previzualizarea unui draft (sau a oricarui articol din subcategorie).
 * Acces doar cu link semnat (lib/preview-token.ts, valabil 7 zile, emis de publisher/receive). Pagina e dinamica
 * (fara cache ISR), noindex, si exclusa din robots.txt si din sitemap. Un link invalid sau expirat da 404, ca sa nu
 * dezvaluie ce ID-uri exista.
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { verifyPreview } from '@/lib/preview-token'
import { ArticleView, ARTICLE_INCLUDE } from '@/components/frontend/ArticleView'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Previzualizare',
  robots: { index: false, follow: false, nocache: true },
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'DRAFT',
  REVIEW: 'ÎN REVIZUIRE',
  PUBLISHED: 'PUBLICAT',
  ARCHIVED: 'ARHIVAT',
}

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ exp?: string; sig?: string }>
}

export default async function PreviewPage({ params, searchParams }: Props) {
  const { id } = await params
  const { exp, sig } = await searchParams
  if (!verifyPreview(id, exp, sig)) notFound()

  const post = await prisma.post.findUnique({ where: { id }, include: ARTICLE_INCLUDE })
  const parent = post?.category?.parent
  // Doar articolele din subcategorie (/grup/sub/articol); celelalte nu au ruta de previzualizare.
  if (!post || !post.category || !parent) notFound()

  return (
    <>
      <div
        role="status"
        className="sticky top-0 z-50 border-b border-amber-300 bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-900"
      >
        Previzualizare — {STATUS_LABEL[post.status] ?? post.status}. Pagina nu este publică și nu este indexată.
      </div>
      <ArticleView post={post} categorySlug={parent.slug} subCategorySlug={post.category.slug} />
    </>
  )
}
