import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { hasSiteAccess } from '@/lib/site-access'
import { notifyPostPublished } from '@/lib/notifications/email-service'
import { revalidatePosts } from '@/lib/revalidate-content'

type Params = { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: Params) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const post = await prisma.post.findUnique({
    where: { id },
    include: { category: { select: { slug: true, parent: { select: { slug: true } } } } },
  })
  if (!post || !(await hasSiteAccess(session.user.id, post.siteId))) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const updated = await prisma.post.update({
    where: { id },
    data: { status: 'PUBLISHED', publishedAt: new Date() },
    select: { id: true, slug: true, status: true, publishedAt: true },
  })

  revalidatePosts([post])

  // Fire-and-forget publish notification
  notifyPostPublished(post.siteId, {
    title: post.title,
    slug: post.slug,
    categorySlug: null,
  }).catch(() => {})

  return NextResponse.json({ post: updated })
}
