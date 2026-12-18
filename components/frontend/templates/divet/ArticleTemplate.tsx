/**
 * DiVet — ArticleTemplate (fisa de animal / articol)
 *
 * Server component. Campurile custom sunt impartite pe blocuri (lib/fields.ts):
 * tldr, specificatii, profil comportamental, conservare. Aside-ul (profil + cuprins)
 * apare doar cand are ce arata; altfel textul sta singur, centrat.
 * FAQ-ul e randat de FaqSection, din contentJson.
 */

import Image from 'next/image'
import Link from 'next/link'
import DivetLayout from './DivetLayout'
import DivetProgressBar from './DivetProgressBar'
import DivetToc from './DivetToc'
import Breadcrumbs, { type Crumb } from './Breadcrumbs'
import TldrCard from './TldrCard'
import SpecGrid from './SpecGrid'
import { specHeading } from '@/lib/spec-heading'
import BehaviorProfile from './BehaviorProfile'
import RelatedArticles from './RelatedArticles'
import FaqSection from './FaqSection'
import { DV_PROSE } from './prose'
import ProseHtml from './ProseHtml'
import { pickAlt } from '@/lib/article-images'
import { resolveImageUrl, formatDateLong, getAuthorInitials } from '../fauna/utils'
import { splitFieldValues, ratingToPercent, iucnLabel } from '@/lib/fields'
import { extractToc, addHeadingIds, readingTimeMinutes } from '@/lib/article-html'
import { autolinkGlossary } from '@/lib/glossary-autolink'
import { GLOSSARY } from '@/lib/glossary'
import { buildPostPath } from '@/lib/seo/canonical-builder'
import { extractFaqItems } from '@/lib/faq'
import { HEALTH_GROUP, HEALTH_KEYS } from '@/lib/health'
import type { HealthLinks } from '@/lib/health-data'
import { UrgencyBanner, HealthFacts, MedicalDisclaimer, HealthLinkList, ReviewedBy } from './HealthPanel'
import ToolHint from './ToolHint'
import { ImageCredit, SourcesList } from './SourcesPanel'
import type { ArticleSource } from '@/lib/publisher/sources'
import {
  planToolLinks,
  insertAfterSection,
  linkParagraphHtml,
  dogAgeCopy,
  foodSectionCopy,
  foodCalloutCopy,
  DOG_AGE_TOOL_PATH,
  FOOD_TOOL_PATH,
  LIFE_EXPECTANCY_KEY,
} from '@/lib/tool-links'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface FieldValueItem {
  fieldDefinitionId: string
  value: string
  fieldDefinition: {
    fieldKey: string
    fieldLabel: string
    fieldType: string
    sortOrder: number
  }
}

type CategoryRef = { name: string; slug: string; parent?: { name: string; slug: string } | null }

interface ArticleTemplateProps {
  post: {
    id: string
    title: string
    slug: string
    excerpt: string | null
    contentHtml: string
    contentJson?: unknown
    metaTitle: string | null
    publishedAt: Date | string | null
    updatedAt: Date | string
    author: {
      name: string | null
      email: string
      slug?: string | null
      title?: string | null
      bio?: string | null
      photo?: string | null
      website?: string | null
    } | null
    category: CategoryRef | null
    reviewedBy?: { name: string | null; slug: string | null; title: string | null; credentials: string | null } | null
    reviewedAt?: Date | string | null
    featuredImage: {
      url: string
      width: number | null
      height: number | null
      altText: string | null
      credit?: string | null
      license?: string | null
      sourceUrl?: string | null
    } | null
    /** Surse citate (Post.sources), afisate ca lista „Surse" la finalul articolului. */
    sources?: ArticleSource[] | null
    tags: Array<{ tag: { id: string; name: string; slug: string } }>
  }
  relatedPosts: Array<{
    id: string
    title: string
    slug: string
    excerpt: string | null
    publishedAt: Date | string | null
    featuredImage: { url: string; altText: string | null } | null
    category: CategoryRef | null
  }>
  site: { siteName: string; siteUrl: string }
  // LEGACY: pastrate doar ca dispatcher-ul si paginile sa compileze; ignorate.
  categories?: unknown
  subCategory?: unknown
  breadcrumbExtra?: unknown
  seoSettings?: unknown
  fieldValues?: FieldValueItem[]
  /** Legaturi rasa <-> boala, calculate de pagina (lib/health-data.ts). */
  healthLinks?: HealthLinks
}

const CHIP = 'rounded px-[11px] py-[5px] text-[12px] font-semibold'

function Avatar({
  author,
  siteUrl,
}: {
  author: NonNullable<ArticleTemplateProps['post']['author']>
  siteUrl: string
}) {
  return author.photo ? (
    <span className="relative block size-10 shrink-0 overflow-hidden rounded-full bg-dv-sunken">
      <Image
        src={resolveImageUrl(author.photo, siteUrl)}
        alt={pickAlt(author.name, author.email)}
        fill
        sizes="40px"
        className="object-cover"
      />
    </span>
  ) : (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-dv-accent text-dv-accent-on text-[13px] font-semibold"
    >
      {getAuthorInitials(author.name, author.email)}
    </span>
  )
}

// ─── Template ─────────────────────────────────────────────────────────────────

export default function ArticleTemplate({
  post,
  relatedPosts,
  site,
  fieldValues = [],
  healthLinks,
}: ArticleTemplateProps) {
  const category = post.category
  const parent = category?.parent ?? null
  const group = parent ?? category
  const groupSlug = group?.slug ?? null
  const categoryHref = category ? (parent ? `/${parent.slug}/${category.slug}` : `/${category.slug}`) : null

  const { tldr, specs, behavior, conservation, health } = splitFieldValues(fieldValues)
  const isHealth = groupSlug === HEALTH_GROUP
  const urgency = health.find((h) => h.key === HEALTH_KEYS.urgency)?.value ?? null
  const healthFacts = health.filter((h) => h.key !== HEALTH_KEYS.urgency && h.key !== HEALTH_KEYS.breeds)

  const crumbs: Crumb[] = [{ name: 'Acasă', href: '/' }]
  if (group) crumbs.push({ name: group.name, href: `/${group.slug}` })
  if (category && parent) crumbs.push({ name: category.name, href: `/${parent.slug}/${category.slug}` })
  crumbs.push({ name: post.title, href: '#' })

  const talie = specs.find((s) => s.key === 'talie')
  const goodWithKids = behavior.find((b) => b.key === 'bun_cu_copiii')?.value === 'Da'
  const iucn = conservation.find((c) => c.key === 'statut_conservare')

  const toc = extractToc(post.contentHtml)
  // Termenii marcati din glosar devin link la prima aparitie (lib/glossary-autolink.ts)
  const glossaryHtml = autolinkGlossary(addHeadingIds(post.contentHtml), GLOSSARY)

  // Linkuri contextuale spre instrumente (lib/tool-links.ts): calculatorul de varsta langa speranta de viata,
  // verificatorul de alimente la finalul sectiunii de alimentatie sau intr-o caseta sub text.
  const toolLinks = planToolLinks({
    slug: post.slug,
    groupSlug,
    subSlug: parent && category ? category.slug : null,
    contentHtml: post.contentHtml,
    tagSlugs: post.tags.map((t) => t.tag.slug),
  })
  const html =
    toolLinks.food?.kind === 'section'
      ? insertAfterSection(
          glossaryHtml,
          toolLinks.food.headingText,
          linkParagraphHtml(foodSectionCopy(post.slug, groupSlug), FOOD_TOOL_PATH)
        )
      : glossaryHtml
  const hasLifeSpec = specs.some((s) => s.key === LIFE_EXPECTANCY_KEY)
  const dogAgeLink = toolLinks.dogAge ? (
    <Link href={DOG_AGE_TOOL_PATH} className="font-semibold text-dv-accent hover:underline focus-visible:outline-2 focus-visible:outline-dv-accent">
      {dogAgeCopy(post.slug).anchor}
    </Link>
  ) : null
  const behaviorHasRatings = behavior.some((b) => ratingToPercent(b.value) !== null)
  const hasAside = behaviorHasRatings || toc.length >= 3

  const published = post.publishedAt ? new Date(post.publishedAt) : null
  const updated = new Date(post.updatedAt)
  const showUpdated = published !== null && updated.toISOString().slice(0, 10) !== published.toISOString().slice(0, 10)

  const faqItems = extractFaqItems(post.contentJson)

  const author = post.author
  const hasImage = !!post.featuredImage

  // [&_.faq-block]:hidden: FAQ-ul scris in editor lasa in contentHtml un .faq-block fara text
  // vizibil (textul e in atributul innerhtml); FAQ-ul se randeaza din contentJson de FaqSection.
  // Imaginile din text: width/height din Media, alt, lazy; prima e candidat LCP doar fara imagine reprezentativa.
  const prose = (
    <ProseHtml
      className={`${DV_PROSE} [&_.faq-block]:hidden`}
      html={html}
      fallbackAlt={post.title}
      prioritizeFirstImage={!hasImage}
    />
  )

  const main = (
    <>
      {prose}
      {toolLinks.food?.kind === 'callout' ? (
        <div className="mt-6">
          <ToolHint copy={foodCalloutCopy(post.slug)} href={FOOD_TOOL_PATH} />
        </div>
      ) : null}
      <FaqSection items={faqItems} />
    </>
  )

  return (
    <DivetLayout site={site} activeGroup={groupSlug}>
      <DivetProgressBar />
      <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-10 lg:py-8">
        <article className="flex flex-col gap-6 lg:gap-8">
          <Breadcrumbs items={crumbs} />

          <header
            className={
              hasImage
                ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-9'
                : 'grid gap-6'
            }
          >
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {category && categoryHref ? (
                  <Link
                    href={categoryHref}
                    className={`${CHIP} bg-dv-accent-soft text-dv-accent focus-visible:outline-2 focus-visible:outline-dv-accent`}
                  >
                    {category.name}
                  </Link>
                ) : null}
                {talie ? (
                  <span className={`${CHIP} bg-dv-sunken text-dv-ink-muted`}>
                    Talie {talie.value.toLowerCase()}
                  </span>
                ) : null}
                {goodWithKids ? (
                  <span className={`${CHIP} bg-dv-sunken text-dv-ink-muted`}>Bun cu copiii</span>
                ) : null}
                {iucn ? (
                  <span className={`${CHIP} bg-dv-sunken text-dv-ink-muted`}>
                    Statut IUCN: {iucnLabel(iucn.value) ?? iucn.value}
                  </span>
                ) : null}
              </div>

              <h1 className="font-dv-display text-[34px] font-bold leading-[1.08] tracking-[-0.03em] text-balance sm:text-dv-display-xl">{post.title}</h1>

              {tldr ? (
                <TldrCard text={tldr} />
              ) : post.excerpt ? (
                <p className="text-dv-body text-dv-ink-muted">{post.excerpt}</p>
              ) : null}
            </div>

            {post.featuredImage ? (
              <figure className="m-0 flex flex-col gap-1.5">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[10px] border border-dv-border bg-dv-sunken">
                {/* Candidatul LCP: preload in <head> + fetchpriority="high" (priority e depreciat in Next 16). */}
                <Image
                  src={resolveImageUrl(post.featuredImage.url, site.siteUrl)}
                  alt={pickAlt(post.featuredImage.altText, post.title)}
                  fill
                  preload
                  fetchPriority="high"
                  sizes="(min-width: 1024px) 400px, 100vw"
                  className="object-cover"
                />
              </div>
              <ImageCredit
                credit={post.featuredImage.credit}
                license={post.featuredImage.license}
                sourceUrl={post.featuredImage.sourceUrl}
              />
              </figure>
            ) : null}
          </header>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-dv-border pb-5 text-dv-meta text-dv-ink-muted">
            {author ? (
              <>
                <Avatar author={author} siteUrl={site.siteUrl} />
                <span className="font-semibold text-dv-ink">
                  {author.name ?? author.email}
                  {author.title ? <span className="font-normal text-dv-ink-muted"> · {author.title}</span> : null}
                </span>
              </>
            ) : null}
            {published ? <time dateTime={published.toISOString()}>{formatDateLong(published)}</time> : null}
            <span>{readingTimeMinutes(post.contentHtml)} min citire</span>
            {showUpdated ? (
              <time dateTime={updated.toISOString()}>Actualizat {formatDateLong(updated)}</time>
            ) : null}
          </div>

          {isHealth ? (
            <>
              <ReviewedBy reviewer={post.reviewedBy ?? null} reviewedAt={post.reviewedAt ?? null} />
              <UrgencyBanner value={urgency} />
              <HealthFacts items={healthFacts} />
            </>
          ) : null}

          <SpecGrid
            items={specs}
            heading={specHeading(groupSlug)}
            extras={dogAgeLink && hasLifeSpec ? { [LIFE_EXPECTANCY_KEY]: dogAgeLink } : undefined}
          />
          {toolLinks.dogAge && !hasLifeSpec ? <ToolHint copy={dogAgeCopy(post.slug)} href={DOG_AGE_TOOL_PATH} /> : null}

          {hasAside ? (
            <div className="grid items-start gap-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-9">
              <aside className="flex flex-col gap-5 lg:sticky lg:top-6">
                <BehaviorProfile items={behavior} />
                {toc.length >= 3 ? <DivetToc entries={toc} /> : null}
              </aside>
              <div className="min-w-0">{main}</div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[720px]">{main}</div>
          )}

          {isHealth ? <HealthLinkList heading="Rase predispuse" links={healthLinks?.breeds ?? []} /> : null}
          {!isHealth ? <HealthLinkList heading="Probleme de sănătate frecvente" links={healthLinks?.articles ?? []} /> : null}
          {!isHealth ? <HealthLinkList heading="Compară cu…" links={healthLinks?.comparisons ?? []} /> : null}
          {!isHealth ? <HealthLinkList heading="Apare în" links={healthLinks?.lists ?? []} /> : null}
          <SourcesList sources={post.sources} />
          {isHealth ? <MedicalDisclaimer /> : null}

          {post.tags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-dv-border pt-6">
              <span className="text-dv-label font-semibold uppercase text-dv-ink-muted">Etichete</span>
              {post.tags.map(({ tag }) => (
                <Link
                  key={tag.id}
                  href={`/eticheta/${tag.slug}`}
                  className="rounded-full border border-dv-border bg-dv-surface px-3 py-1 text-[12px] hover:text-dv-accent focus-visible:outline-2 focus-visible:outline-dv-accent"
                >
                  {tag.name}
                </Link>
              ))}
            </div>
          ) : null}

          {author?.bio ? (
            <div className="flex gap-4 rounded-[10px] border border-dv-border bg-dv-surface p-5">
              <Avatar author={author} siteUrl={site.siteUrl} />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-dv-title font-semibold">
                  {author.slug ? (
                    <Link
                      href={`/autor/${author.slug}`}
                      className="hover:text-dv-accent focus-visible:outline-2 focus-visible:outline-dv-accent"
                    >
                      {author.name ?? author.email}
                    </Link>
                  ) : (
                    (author.name ?? author.email)
                  )}
                </p>
                {author.title ? <p className="text-dv-meta text-dv-ink-muted">{author.title}</p> : null}
                <p className="text-dv-body text-dv-ink-muted">{author.bio}</p>
              </div>
            </div>
          ) : null}
        </article>

        {group ? (
          <RelatedArticles
            categoryName={group.name}
            categoryHref={`/${group.slug}`}
            posts={relatedPosts.map((p) => ({
              href: buildPostPath({ slug: p.slug }, p.category),
              title: p.title,
              kicker: p.category?.name ?? null,
              image: p.featuredImage
                ? {
                    url: resolveImageUrl(p.featuredImage.url, site.siteUrl),
                    alt: pickAlt(p.featuredImage.altText, p.title),
                  }
                : null,
            }))}
          />
        ) : null}
      </div>
    </DivetLayout>
  )
}
