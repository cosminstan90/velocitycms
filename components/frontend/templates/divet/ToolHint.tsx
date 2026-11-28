import Link from 'next/link'
import type { LinkCopy } from '@/lib/tool-links'

/** Rand scurt cu link contextual spre un instrument (lib/tool-links.ts). */
export default function ToolHint({ copy, href }: { copy: LinkCopy; href: string }) {
  return (
    <p
      data-tool-link={href}
      className="m-0 rounded-[10px] border border-dv-border bg-dv-surface px-[22px] py-4 text-dv-body text-dv-ink-muted"
    >
      {copy.before}
      <Link href={href} className="font-semibold text-dv-accent hover:underline focus-visible:outline-2 focus-visible:outline-dv-accent">
        {copy.anchor}
      </Link>
      {copy.after}
    </p>
  )
}
