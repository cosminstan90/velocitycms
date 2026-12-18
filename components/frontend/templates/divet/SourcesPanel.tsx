/**
 * Atribuirea imaginii principale si lista „Surse" a articolului (Post.sources, Media.credit/license/sourceUrl).
 * Nu se randeaza nimic cand lipsesc datele, deci articolele vechi raman neschimbate.
 */
import type { ArticleSource } from '@/lib/publisher/sources'

function safeHref(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

export function ImageCredit({
  credit,
  license,
  sourceUrl,
}: {
  credit?: string | null
  license?: string | null
  sourceUrl?: string | null
}) {
  const text = [credit?.trim(), license?.trim()].filter(Boolean).join(' · ')
  if (!text) return null
  const href = safeHref(sourceUrl)
  return (
    <figcaption className="text-[12px] leading-snug text-dv-ink-muted">
      {href ? (
        <a href={href} rel="noopener noreferrer nofollow" target="_blank" className="underline-offset-2 hover:underline">
          {text}
        </a>
      ) : (
        text
      )}
    </figcaption>
  )
}

export function SourcesList({ sources }: { sources: ArticleSource[] | null | undefined }) {
  if (!sources || sources.length === 0) return null
  return (
    <section aria-labelledby="surse-heading" className="flex flex-col gap-3 border-t border-dv-border pt-6">
      <h2 id="surse-heading" className="text-dv-label font-semibold uppercase text-dv-ink-muted">
        Surse
      </h2>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-dv-body">
        {sources.map((s) => {
          const href = safeHref(s.url)
          return (
            <li key={s.url}>
              {href ? (
                <a href={href} rel="noopener noreferrer" target="_blank" className="text-dv-accent underline-offset-2 hover:underline">
                  {s.title}
                </a>
              ) : (
                s.title
              )}
              {s.publisher ? <span className="text-dv-ink-muted"> — {s.publisher}</span> : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
