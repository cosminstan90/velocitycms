import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import NotFoundLogger from '@/components/frontend/NotFoundLogger'

/**
 * Pagina 404 nu foloseste headers()/cookies(): este randata si in interiorul rutelor ISR
 * (notFound() dintr-o pagina statica), unde un API dinamic produce 500 in productie.
 * Drumul cerut se jurnalizeaza din browser (NotFoundLogger -> /api/not-found-log/report).
 */
export default async function NotFound() {
  let siteName = 'VelocityCMS'
  try {
    const seo = await prisma.seoSettings.findFirst({ select: { siteName: true } })
    if (seo?.siteName) siteName = seo.siteName
  } catch {
    // DB might not be available at build time
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4">
      <div className="text-center max-w-md">
        <p className="text-8xl font-black text-gray-200 select-none">404</p>
        <h1 className="mt-4 text-2xl font-bold text-gray-900">Pagina nu a fost găsită</h1>
        <p className="mt-3 text-gray-500 text-sm leading-relaxed">
          Ne pare rău, pagina pe care o cauți nu există sau a fost mutată.
        </p>
        <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-gray-900 text-white text-sm font-medium hover:bg-gray-700 transition-colors"
          >
            ← Înapoi acasă
          </Link>
          <Link
            href="/blog"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 transition-colors"
          >
            Toate articolele
          </Link>
        </div>
        <p className="mt-10 text-xs text-gray-400">{siteName}</p>
        <NotFoundLogger />
      </div>
    </div>
  )
}
