/**
 * DiVet — blocul „Membrii echipei" de pe /echipa (lib/team.ts). Fiecare camp apare doar daca e completat;
 * fara membri, blocul nu se randeaza deloc.
 */
import Image from 'next/image'
import Link from 'next/link'
import type { TeamMember } from '@/lib/team'
import { resolveImageUrl } from '../fauna/utils'

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => Array.from(w)[0] ?? '')
      .join('')
      .toUpperCase() || '?'
  )
}

function hostOf(href: string): string {
  try {
    return new URL(href).hostname
  } catch {
    return href
  }
}

export default function TeamSection({ members, siteUrl }: { members: TeamMember[]; siteUrl: string }) {
  if (members.length === 0) return null

  return (
    <section aria-labelledby="membrii-echipei" className="mx-auto mt-2 max-w-[720px] pb-10">
      <h2 id="membrii-echipei" className="mb-4 font-dv-display text-[22px] font-bold tracking-[-0.02em] text-dv-ink">
        Membrii echipei
      </h2>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {members.map((m) => (
          <li key={m.slug} className="flex gap-4 rounded-[10px] border border-dv-border bg-dv-surface p-5">
            {m.photo ? (
              <Image
                src={resolveImageUrl(m.photo, siteUrl)}
                alt={m.name}
                width={64}
                height={64}
                className="h-16 w-16 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-dv-accent font-dv-display text-[22px] font-bold text-dv-accent-on"
              >
                {initials(m.name)}
              </span>
            )}
            <div className="flex min-w-0 flex-col gap-1">
              <p className="m-0 text-dv-title font-semibold text-dv-ink">
                <Link
                  href={`/autor/${m.slug}`}
                  className="hover:text-dv-accent focus-visible:outline-2 focus-visible:outline-dv-accent"
                >
                  {m.name}
                </Link>
              </p>
              {m.role ? <p className="m-0 text-dv-meta text-dv-ink-muted">{m.role}</p> : null}
              {m.credentials ? <p className="m-0 text-dv-meta text-dv-ink-subtle">{m.credentials}</p> : null}
              {m.bio ? <p className="mt-1 mb-0 text-dv-body text-dv-ink-muted">{m.bio}</p> : null}
              <p className="mt-1 mb-0 flex flex-wrap gap-x-4 gap-y-1 text-dv-meta">
                <Link
                  href={`/autor/${m.slug}`}
                  className="text-dv-accent hover:underline focus-visible:outline-2 focus-visible:outline-dv-accent"
                >
                  Profil și articole
                </Link>
                {m.website ? (
                  <a
                    href={m.website}
                    rel="noopener noreferrer nofollow"
                    target="_blank"
                    className="text-dv-accent hover:underline focus-visible:outline-2 focus-visible:outline-dv-accent"
                  >
                    {hostOf(m.website)}
                  </a>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
