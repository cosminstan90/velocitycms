// GET /api/scheduler/run
//
// Cron endpoint — publishes all posts whose scheduledAt <= now().
// Protected by X-Cron-Secret header (matches CRON_SECRET env var).
//
// Add to server crontab (every minute):
//   * * * * * curl -s -H "X-Cron-Secret: YOUR_CRON_SECRET" \
//     https://yourdomain.com/api/scheduler/run >> /var/log/velocitycms-scheduler.log 2>&1
//
// Response: { published: number, errors: string[] }

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { revalidatePosts } from '@/lib/revalidate-content'
import { notifyPostPublished } from '@/lib/notifications/email-service'
import { buildPostPath } from '@/lib/seo/canonical-builder'
import { pingIndexNow } from '@/lib/indexnow'

export async function GET(req: NextRequest) {
  // ── Auth ───────────────────────────────────────────────────────────────────
  const secret = req.headers.get('x-cron-secret')
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()
  const errors: string[] = []
  let published = 0
  const pingPaths: Array<{ siteId: string; path: string }> = []

  // ── Query due posts ────────────────────────────────────────────────────────
  const duePosts = await prisma.post.findMany({
    where: {
      status: 'DRAFT',
      scheduledAt: { not: null, lte: now },
    },
    orderBy: { scheduledAt: 'asc' },
    select: {
      id: true,
      siteId: true,
      slug: true,
      title: true,
      categoryId: true,
      scheduledAt: true,
      category: { select: { slug: true, parentId: true, parent: { select: { slug: true } } } },
    },
  })

  for (const post of duePosts) {
    try {
      // ── Publish post ─────────────────────────────────────────────────────
      await prisma.post.update({
        where: { id: post.id },
        data: {
          status: 'PUBLISHED',
          publishedAt: now,
          scheduledAt: null,
        },
      })

      // ── Update SchedulerLog ──────────────────────────────────────────────
      await prisma.schedulerLog.updateMany({
        where: { postId: post.id, status: 'PENDING' },
        data: { status: 'PUBLISHED', publishedAt: now },
      })

      // ── ISR invalidation ─────────────────────────────────────────────────
      // Articolul nou apare fara redeploy: drumul lui, categoria, grupul, home, /index-a-z, /liste, sitemap.
      revalidatePosts([post])

      // ── Email notification (fire-and-forget) ──────────────────────────────
      notifyPostPublished(post.siteId, {
        title: post.title,
        slug: post.slug,
        categorySlug: post.category?.slug ?? null,
      }).catch(() => {})

      published++
      const cat = post.category
      pingPaths.push({
        siteId: post.siteId,
        path: buildPostPath({ slug: post.slug }, cat ? { slug: cat.slug, parent: cat.parent } : null),
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      errors.push(`Post ${post.id} (${post.slug}): ${msg}`)

      // Mark log as FAILED
      await prisma.schedulerLog.updateMany({
        where: { postId: post.id, status: 'PENDING' },
        data: { status: 'FAILED', error: msg },
      }).catch(() => {})
    }
  }

  // IndexNow: un singur ping per site, dupa ce toate articolele scadente sunt publicate (no-op fara INDEXNOW_KEY).
  for (const siteId of new Set(pingPaths.map((p) => p.siteId))) {
    try {
      const seo = await prisma.seoSettings.findFirst({ where: { siteId }, select: { siteUrl: true } })
      if (seo?.siteUrl) {
        await pingIndexNow(seo.siteUrl, pingPaths.filter((p) => p.siteId === siteId).map((p) => p.path))
      }
    } catch {
      // IndexNow e optional: o eroare aici nu trebuie sa afecteze raspunsul schedulerului
    }
  }

  console.log(`[scheduler/run] ${now.toISOString()} — published ${published}, errors ${errors.length}`)

  return NextResponse.json({
    published,
    errors,
    checkedAt: now.toISOString(),
    total: duePosts.length,
  })
}
